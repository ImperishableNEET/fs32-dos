/* Field Station's software transform and triangle unit. The SDK handles custom
   shaders in submission order on the same RGB555, depth and tag planes. */
#include <stdint.h>
#define fmin __builtin_fmin
#define fmax __builtin_fmax
#define ceil __builtin_ceil
#define floor __builtin_floor
#define sqrt __builtin_sqrt
#define W 320
#define H 240
#define VERTICES 8192
typedef struct { double x,y,z, sx,sy, r,g,b,a,u,v,haze; } Vertex;
typedef struct { double x,y,z,nx,ny,nz,r,g,b,a,u,v; } Attribute;
static uint16_t pixels[W*H], water[W*H];
static float depth[W*H], srgb[4097];
static uint8_t tags[W*H/4];
static Vertex verts[VERTICES];
/* Host register layout (double precision to match the SDK).
   0..56 model, model-view, normal and projection matrices; 57..70 clipping,
   tint, blend, culling, tags and lighting enables; 71..89 light and emissive
   registers; 90..96 fog; 99..251 point lights; 256..275 texture levels,
   perspective and fog ink; 276..291 water warp and UV matrix.
   The panorama call reuses 0..37 for camera matrices, bearing, strength and tint. */
static double u[320];
static unsigned rasterized,submitted;
__attribute__((import_module("env"),import_name("exp"))) double js_exp(double x);
#define OUT __attribute__((visibility("default")))
OUT void *plane(int which){
 switch(which){case 0:return pixels;case 1:return depth;case 2:return tags;case 3:return water;case 4:return srgb;default:return u;}
}
static double encode(double v){return srgb[(int)fmin(4096,fmax(0,floor(v*4096+.5)))];}
static void project(Vertex *v){
 double *p=u+41, q=1/(p[3]*v->x+p[7]*v->y-p[11]*v->z+p[15]);
 v->sx=(W*.5)*(1+(p[0]*v->x+p[4]*v->y-p[8]*v->z+p[12])*q);
 v->sy=(H*.5)*(1-(p[1]*v->x+p[5]*v->y-p[9]*v->z+p[13])*q);
}
static void triangle(const Vertex *a,const Vertex *b,const Vertex *c){
 double area=(b->sx-a->sx)*(c->sy-a->sy)-(b->sy-a->sy)*(c->sx-a->sx);
 if((u[63]==0&&area*u[64]>=0)||(u[63]==1&&area*u[64]<=0))return;
 if((a->sx<0&&b->sx<0&&c->sx<0)||(a->sx>W&&b->sx>W&&c->sx>W)||
    (a->sy<0&&b->sy<0&&c->sy<0)||(a->sy>H&&b->sy>H&&c->sy>H))return;
 double opacity=(a->a+b->a+c->a)*u[62]/3;
 if(opacity<=0)return;
 submitted++;
 if(!area)return;
 if(area<0){const Vertex *tmp=b;b=c;c=tmp;area=-area;}
 int x0=fmax(0,ceil(fmin(a->sx,fmin(b->sx,c->sx))-.5));
 int x1=fmin(W-1,floor(fmax(a->sx,fmax(b->sx,c->sx))-.5));
 int y0=fmax(0,ceil(fmin(a->sy,fmin(b->sy,c->sy))-.5));
 int y1=fmin(H-1,floor(fmax(a->sy,fmax(b->sy,c->sy))-.5));
 if(x1<x0||y1<y0)return;
 rasterized++;
 double dxB=c->sy-a->sy,dyB=a->sx-c->sx,dxC=a->sy-b->sy,dyC=b->sx-a->sx,dxA=b->sy-c->sy,dyA=c->sx-b->sx;
 int ia=dxA>0||(dxA==0&&dyA>0),ib=dxB>0||(dxB==0&&dyB>0),ic=dxC>0||(dxC==0&&dyC>0);
 double rowA=dxA*(x0+.5-b->sx)+dyA*(y0+.5-b->sy),rowB=dxB*(x0+.5-c->sx)+dyB*(y0+.5-c->sy),rowC=dxC*(x0+.5-a->sx)+dyC*(y0+.5-a->sy);
 double inv=1/area,za=1/a->z,zb=(1/b->z-za)*inv,zc=(1/c->z-za)*inv;
 double ra=31*a->r,ga=31*a->g,ba=31*a->b;
 double rb=31*(b->r-a->r)*inv,gb=31*(b->g-a->g)*inv,bb=31*(b->b-a->b)*inv;
 double rc=31*(c->r-a->r)*inv,gc=31*(c->g-a->g)*inv,bc=31*(c->b-a->b)*inv;
 int texture=u[256],tw=0,th=0,perspective=0;const uint8_t *texels=0;
 double u0=0,v0=0,uB=0,vB=0,uC=0,vC=0,uq=0,vq=0,uqB=0,vqB=0,uqC=0,vqC=0;
 double hazeB=0,hazeC=0,dqdx=0,dudx=0,dvdx=0;
 if(texture){
  int level=0;
  if(texture>1){
   double dx=b->sx-a->sx,dy=b->sy-a->sy,ex=c->sx-a->sx,ey=c->sy-a->sy;
   double du=b->u-a->u,dv=b->v-a->v,eu=c->u-a->u,ev=c->v-a->v;
   double span=fmax(fmax(__builtin_fabs(du*ey-eu*dy)*u[258],__builtin_fabs(eu*dx-du*ex)*u[258]),fmax(__builtin_fabs(dv*ey-ev*dy)*u[259],__builtin_fabs(ev*dx-dv*ex)*u[259]));
   level=span>area*8?3:span>area*4?2:span>area*2?1:0;if(level>=texture)level=texture-1;
  }
  tw=u[258+level*3];th=u[259+level*3];texels=(const uint8_t *)(uintptr_t)u[260+level*3];
  u0=a->u*tw;v0=a->v*th;uB=(b->u-a->u)*tw*inv;uC=(c->u-a->u)*tw*inv;
  vB=(b->v-a->v)*th*inv;vC=(c->v-a->v)*th*inv;
  perspective=u[272]&&(zb!=0||zc!=0);
  if(perspective){
   uq=u0*za;vq=v0*za;uqB=(b->u*tw/b->z-uq)*inv;uqC=(c->u*tw/c->z-uq)*inv;
   vqB=(b->v*th/b->z-vq)*inv;vqC=(c->v*th/c->z-vq)*inv;
   dqdx=dxB*zb+dxC*zc;dudx=dxB*uqB+dxC*uqC;dvdx=dxB*vqB+dxC*vqC;
  }
  if(u[90]){hazeB=(b->haze-a->haze)*inv;hazeC=(c->haze-a->haze)*inv;}
 }
 int write=u[65],tag=u[66],fade=u[67],wet=u[68]&&opacity>.48;
 static const uint8_t ranks[16]={0,8,2,10,12,4,14,6,3,11,1,9,15,7,13,5};
 opacity=fmin(1,opacity);
 for(int y=y0;y<=y1;y++,rowA+=dyA,rowB+=dyB,rowC+=dyC){
  double ea=rowA,eb=rowB,ec=rowC,uStart=0,vStart=0,uStep=0,vStep=0;int blockStart=0,blockEnd=-1;
  for(int x=x0,i=y*W+x0;x<=x1;x++,i++,ea+=dxA,eb+=dxB,ec+=dxC){
   if(ea<0||eb<0||ec<0||(ea==0&&!ia)||(eb==0&&!ib)||(ec==0&&!ic))continue;
   float z=(float)(za+eb*zb+ec*zc);
   if(z<depth[i]||(fade<16&&ranks[(y&3)*4+(x&3)]>=fade))continue;
   double red=ra+eb*rb+ec*rc,green=ga+eb*gb+ec*gc,blue=ba+eb*bb+ec*bc;
   double alpha=opacity;
   if(texture){
    int tx,ty;
    if(perspective){
     if(x>blockEnd){
      double q=za+eb*zb+ec*zc,up=uq+eb*uqB+ec*uqC,vp=vq+eb*vqB+ec*vqC;
      int n=x1-x<7?x1-x:7;
      while(n&&(ea+n*dxA<0||eb+n*dxB<0||ec+n*dxC<0))n--;
      blockStart=x;uStart=up/q;vStart=vp/q;
      while(n){
       double endQ=q+n*dqdx,du=(up+n*dudx)/endQ-uStart,dv=(vp+n*dvdx)/endQ-vStart;
       if(n==1||fmax(__builtin_fabs(du),__builtin_fabs(dv))*__builtin_fabs(n*dqdx)<=2*fmin(q,endQ)){uStep=du/n;vStep=dv/n;break;}
       n>>=1;
      }
      blockEnd=x+n;
     }
     tx=(int)floor(uStart+(x-blockStart)*uStep);ty=(int)floor(vStart+(x-blockStart)*vStep);
    }else{tx=(int)floor(u0+eb*uB+ec*uC);ty=(int)floor(v0+eb*vB+ec*vC);}
    if(u[257]){tx%=tw;if(tx<0)tx+=tw;ty%=th;if(ty<0)ty+=th;}
    else{tx=tx<0?0:tx>=tw?tw-1:tx;ty=ty<0?0:ty>=th?th-1:ty;}
    const uint8_t *t=texels+((th-1-ty)*tw+tx)*4;
    if(!t[3])continue;
    red*=t[0]/255.;green*=t[1]/255.;blue*=t[2]/255.;alpha*=t[3]/255.;
    if(u[90]){double f=a->haze+eb*hazeB+ec*hazeC;red+=(u[273]-red)*f;green+=(u[274]-green)*f;blue+=(u[275]-blue)*f;}
   }
   if(alpha<1){int dst=pixels[i];double under=1-alpha;
    red=red*alpha+((dst>>10)&31)*under;green=green*alpha+((dst>>5)&31)*under;blue=blue*alpha+(dst&31)*under;}
   pixels[i]=((int)(red+.5)<<10)|((int)(green+.5)<<5)|(int)(blue+.5);
   if(write){depth[i]=z;unsigned shift=(i&3)*2;tags[i>>2]=(tags[i>>2]&~(3<<shift))|(tag<<shift);}
   if(wet)water[i]=fmax(water[i],fmin(65535,floor(z*65535+.5)));
  }
 }
}
static int clip(const Vertex *src,int count,Vertex *dst,double plane,int near){
 int n=0;const Vertex *a=src+count-1;
 for(int i=0;i<count;i++){
  const Vertex *b=src+i;int insideA=near?a->z>=plane:a->z<=plane,insideB=near?b->z>=plane:b->z<=plane;
  if(insideA!=insideB){
   double t=(plane-a->z)/(b->z-a->z);Vertex *p=dst+n++;
   p->z=plane;p->x=a->x+(b->x-a->x)*t;p->y=a->y+(b->y-a->y)*t;
   p->r=a->r+(b->r-a->r)*t;p->g=a->g+(b->g-a->g)*t;p->b=a->b+(b->b-a->b)*t;p->a=a->a+(b->a-a->a)*t;
   p->u=a->u+(b->u-a->u)*t;p->v=a->v+(b->v-a->v)*t;p->haze=a->haze+(b->haze-a->haze)*t;
  }
  if(insideB)dst[n++]=*b;
  a=b;
 }
 return n;
}
OUT unsigned draw(const Attribute *attr,const uint32_t *ix,int first,int end,int low,int high){
 double *m=u,*mv=u+16,*normal=u+32,near=u[57],far=u[58];
 if(high>VERTICES)return 0;
 for(int i=low;i<high;i++){
  const Attribute *a=attr+i;Vertex *v=verts+i;double x=a->x,y=a->y,z=a->z;
  v->x=mv[0]*x+mv[4]*y+mv[8]*z+mv[12];v->y=mv[1]*x+mv[5]*y+mv[9]*z+mv[13];v->z=-(mv[2]*x+mv[6]*y+mv[10]*z+mv[14]);
  double red=u[59]*a->r,green=u[60]*a->g,blue=u[61]*a->b;v->a=a->a;
  if(u[69]){
   double nx=0,ny=1,nz=0;
   if(u[70]){
    nx=normal[0]*a->nx+normal[3]*a->ny+normal[6]*a->nz;
    ny=normal[1]*a->nx+normal[4]*a->ny+normal[7]*a->nz;
    nz=normal[2]*a->nx+normal[5]*a->ny+normal[8]*a->nz;
    double len=sqrt(nx*nx+ny*ny+nz*nz);if(len){double inv=1/len;nx*=inv;ny*=inv;nz*=inv;}
   }
   double dot=fmax(0,nx*u[71]+ny*u[72]+nz*u[73]),hem=.5+.5*ny,lr=.26,lg=.26,lb=.26;
   if(u[74]){
    lr=(u[75]+(u[78]-u[75])*hem)*u[81];lg=(u[76]+(u[79]-u[76])*hem)*u[81];lb=(u[77]+(u[80]-u[77])*hem)*u[81];
   }
   if(u[82]){double k=u[86]*dot*(1/3.141592653589793);lr+=u[83]*k;lg+=u[84]*k;lb+=u[85]*k;}
   else if(!u[74]){lr+=.66*dot;lg+=.66*dot;lb+=.66*dot;}
   if(u[99]){
    double wx=m[0]*x+m[4]*y+m[8]*z+m[12],wy=m[1]*x+m[5]*y+m[9]*z+m[13],wz=m[2]*x+m[6]*y+m[10]*z+m[14];
    for(int l=0;l<(int)u[99];l++){
     double *p=u+100+8*l,dx=p[0]-wx,dy=p[1]-wy,dz=p[2]-wz,d2=dx*dx+dy*dy+dz*dz;
     if(p[3]&&d2>=p[3]*p[3])continue;
     double length=sqrt(d2),k=p[4]*(1/3.141592653589793)*fmax(0,nx*dx+ny*dy+nz*dz)/(length?length:1)/fmax(.1,d2);
     lr+=p[5]*k;lg+=p[6]*k;lb+=p[7]*k;
    }
   }
   red=red*lr+u[87];green=green*lg+u[88];blue=blue*lb+u[89];
  }
  v->haze=0;
  if(u[90]){
   double d=v->z*u[91],f=u[90]==2?1-js_exp(-(d*d)):fmax(0,fmin(1,(v->z-u[92])/(u[93]-u[92])));
   if(u[256])v->haze=f;else{red+=(u[94]-red)*f;green+=(u[95]-green)*f;blue+=(u[96]-blue)*f;}
  }
  double boost=u[276]?255./222.:1;
  v->r=fmin(1,encode(red)*boost);v->g=fmin(1,encode(green)*boost);v->b=fmin(1,encode(blue)*boost);
  if(u[276]){
   double wx=m[0]*x+m[4]*y+m[8]*z+m[12],wz=m[2]*x+m[6]*y+m[10]*z+m[14];
   v->u=(wx-u[277])*u[279];v->v=(wz-u[278])*u[280];
  }else if(u[281]){
   v->u=u[282]*a->u+u[285]*a->v+u[288];v->v=u[283]*a->u+u[286]*a->v+u[289];if(!u[291])v->v=1-v->v;
  }else{v->u=0;v->v=0;}
  if(v->z>=near&&v->z<=far)project(v);
 }
 submitted=rasterized=0;
 for(int i=first;i+2<end;i+=3){
  const Vertex *a=verts+(ix?ix[i]:i),*b=verts+(ix?ix[i+1]:i+1),*c=verts+(ix?ix[i+2]:i+2);
  double lo=fmin(a->z,fmin(b->z,c->z)),hi=fmax(a->z,fmax(b->z,c->z));
  if(hi<near||lo>far)continue;
  if(lo>=near&&hi<=far){triangle(a,b,c);continue;}
  Vertex p[8]={*a,*b,*c},q[8];int n=3;
  if(lo<near){n=clip(p,n,q,near,1);for(int j=0;j<n;j++)p[j]=q[j];}
  if(n&&hi>far){n=clip(p,n,q,far,0);for(int j=0;j<n;j++)p[j]=q[j];}
  for(int j=0;j<n;j++)project(p+j);
  for(int j=1;j+1<n;j++)triangle(p,p+j,p+j+1);
 }
 return submitted;
}
OUT unsigned rasterCount(void){return rasterized;}

__attribute__((import_module("env"),import_name("atan2"))) double js_atan2(double y,double x);
static float shoreLinear[256];
static uint8_t shoreChannel[4097];
static struct ShoreTap {int index,wood,inlet;double bank,trees;} taps[W*H];
static int tapCount;
OUT void *shoreTable(int which){return which?(void*)shoreChannel:(void*)shoreLinear;}
static double smooth(double a,double b,double x){double t=fmin(1,fmax(0,(x-a)/(b-a)));return t*t*(3-2*t);}
OUT void shore(int changed,const uint8_t *wood,int ww,int wh,const uint8_t *inlet,int iw,int ih){
 double *m=u,*p=u+16,bx=u[32],by=u[33],strength=u[34];
 if(changed){
  tapCount=0;
  double first=(-1+1./W+p[8])/p[0],step=2./(W*p[0]),dx=step*m[0],dy=step*m[1],dz=step*m[2];
  for(int y=0;y<H;y++){
   double up=(1-2*(y+.5)/H+p[9])/p[5];
   double rx=m[0]*first+m[4]*up-m[8],ry=m[1]*first+m[5]*up-m[9],rz=m[2]*first+m[6]*up-m[10];
   double horizontal=fmax(__builtin_fabs(rx),__builtin_fabs(rx+dx*W))+fmax(__builtin_fabs(rz),__builtin_fabs(rz+dz*W));
   if(fmax(ry,ry+dy*W)<-.03*horizontal||fmin(ry,ry+dy*W)>.30*horizontal)continue;
   for(int x=0;x<W;x++,rx+=dx,ry+=dy,rz+=dz){
    double elevation=ry/sqrt(rx*rx+rz*rz);
    if(!(elevation>-.03&&elevation<.30))continue;
    struct ShoreTap *tap=taps+tapCount++;tap->index=y*W+x;tap->bank=0;tap->trees=0;tap->wood=0;tap->inlet=0;
    if(wood){
     double s=__builtin_fabs(2*js_atan2(rx,rz)/3.141592653589793);if(s>=2)s-=2;if(s>1)s=2-s;
     tap->wood=4*((int)fmin(ww-1,(int)(s*ww))+ww*(int)fmax(0,fmin(wh-1,(int)((.60-2.6*elevation)*wh))));
     tap->trees=.74*smooth(-.03,.09,elevation)*(1-smooth(.17,.28,elevation));
    }
    double forward=rx*bx+rz*by;
    if(inlet&&forward>.01){
     double s=.5+(-rx*by+rz*bx)/(1.8*forward),t=(elevation+.025)/.32;
     if(s>0&&s<1&&t<1){
      tap->inlet=4*((int)(s*iw)+iw*(int)fmax(0,fmin(ih-1,(int)((1-t)*ih))));
      tap->bank=(inlet[tap->inlet+3]/255.)*smooth(0,.065,s)*(1-smooth(.935,1,s))*smooth(-.008,.036,elevation)*(1-smooth(.96,1,t));
     }
    }
   }
  }
 }
 for(int i=0;i<tapCount;i++){
  const struct ShoreTap *tap=taps+i;
  double a=tap->bank*strength,b=tap->trees*(1-tap->bank)*strength,c=1-a-b;
  int base=pixels[tap->index],pixel=0;
  for(int k=0;k<3;k++){
   int shift=10-k*5,background=(base>>shift)&31;
   double val=c*shoreLinear[(background<<3)|(background>>2)]+u[35+k]*((inlet?a*shoreLinear[inlet[tap->inlet+k]]:0)+(wood?b*shoreLinear[wood[tap->wood+k]]:0));
   pixel|=shoreChannel[(int)fmin(4096,fmax(0,floor(val*4096+.5)))]<<shift;
  }
  pixels[tap->index]=pixel;
 }
}
