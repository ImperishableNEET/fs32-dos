'use strict';

// Survey map video unit. The SDK supplies camera coefficients and a fog pen.
// Map cells are interleaved quarter-pace height and color ink in guest RAM.
class FieldReliefPlane {
 constructor(ram){
  this.ram=ram;
  this.registers=new Int32Array(6);
  this.skyline=new Int16Array(160);
  this.comb=new Uint16Array(3);
  this.previous=new Int16Array(160);
  this.crossings=0;
  this.samples=0;this.covered=0;
 }
 read(port){
  if(port===0x28c)return this.crossings;
  if(port>=0x280)return this.comb[(port-0x280)>>2]>>>0;
  if(port===0x278)return this.covered;
  if(port===0x27c)return this.samples;
  return this.registers[(port-0x260)>>2]>>>0;
 }
 write(port,value){
  if(port>=0x280&&port<0x28c)this.comb[(port-0x280)>>2]=value;
  if(port<0x278)this.registers[(port-0x260)>>2]=value;
 }
 draw(raster,camera,fog,light,fogDensity){
  this.crossings=0;
  const [control,wet,salt]=this.comb,step=control&255,datum=control>>>8;
  if(step)this.previous.fill(-1);
  const [base,enabled,originX,originZ,cellFormat,range]=this.registers;
  const pitch=cellFormat&255,highColor=Boolean(cellFormat&0x100),cellSize=highColor?3:2;
  this.samples=0;this.covered=0;
  if(!enabled||base<0||base+cellSize*65536>this.ram.length||pitch<1)return false;
  const cam=camera.matrixWorld.elements,lens=camera.projectionMatrix.elements;
  const length=Math.hypot(cam[8],cam[10]);
  if(length<.65||Math.abs(cam[1])>.11)return false;
  const forwardX=-cam[8]/length,forwardZ=-cam[10]/length,rightX=forwardZ*-1,rightZ=forwardX;
  const upAlong=cam[4]*forwardX+cam[6]*forwardZ,columns=raster.width>>1;
  if(columns>this.skyline.length)return false;
  const {width,height,pixels,depth}=raster;
  this.skyline.fill(height);
  const mist=[fog.r,fog.g,fog.b].map(c=>Math.sqrt(Math.max(0,c))*31);
  const eyeX=cam[12],eyeY=cam[13],eyeZ=cam[14],ferry=enabled===2;
  // The ferry deliberately gathers low mist. Overland hollows need a foggy
  // atmosphere before they get an extra layer over the shared distance haze.
  const pooling=ferry?.43:.11*Math.max(0,Math.min(1,((fogDensity??.006)-.006)*125));
  for(let band=0;band<64;band++){
   const d=range+band*(ferry?3.35:4.15),wide=d*length/lens[0];
   const mistAtDistance=Number.isFinite(fogDensity)?1-Math.exp(-((d*length*fogDensity)**2)):
    Math.min(.92,.16+band*.008);
   const rowX=Math.round(256*(eyeX+d*forwardX+rightX*wide*(-1+lens[8]+1/columns)-originX)/pitch);
   const rowZ=Math.round(256*(eyeZ+d*forwardZ+rightZ*wide*(-1+lens[8]+1/columns)-originZ)/pitch);
   const dx=Math.round(256*rightX*wide*2/(pitch*columns)),dz=Math.round(256*rightZ*wide*2/(pitch*columns));
   for(let col=0,fx=rowX,fz=rowZ;col<columns;col++,fx+=dx,fz+=dz){
    const x=fx>>8,z=fz>>8;
    if(x<0||x>255||z<0||z>255){if(step)this.previous[col]=-1;continue}
    const k=base+cellSize*(x+(z<<8)),ink=this.ram[k+1]|(highColor?this.ram[k+2]<<8:0);this.samples++;
    if(!ink){if(step)this.previous[col]=-1;continue}
    const elevation=this.ram[k],h=(elevation-24)*.25,relative=h-eyeY;
    let seam=false;
    if(step){
     const prior=this.previous[col],bandCode=elevation<datum?0:1+Math.floor((elevation-datum)/step);
     seam=prior>=0&&prior!==bandCode;
     this.previous[col]=bandCode;
    }
    const viewZ=d*length-relative*cam[9];
    const line=Math.max(0,Math.floor(height*.5*(1+lens[9]-lens[5]*(upAlong*d+cam[5]*relative)/viewZ)));
    const bottom=this.skyline[col];
    if(line>=bottom)continue;
    this.skyline[col]=line;
    const low=1-Math.max(0,Math.min(1,(h-(ferry?.42:1.20))/(ferry?6:4)));
    // Use the foreground's distance haze and add extra mist in hollows.
    const haze=Math.min(.97,mistAtDistance+(1-mistAtDistance)*pooling*low);
    let r=highColor?(ink>>10)&31:(ink>>5)*4+2;
    let g=highColor?(ink>>5)&31:((ink>>2)&7)*4+2;
    let b=highColor?ink&31:(ink&3)*9+2;
    if(light){
     r=Math.min(31,Math.sqrt(r*r*light.r*(1-haze)+mist[0]*mist[0]*haze));
     g=Math.min(31,Math.sqrt(g*g*light.g*(1-haze)+mist[1]*mist[1]*haze));
     b=Math.min(31,Math.sqrt(b*b*light.b*(1-haze)+mist[2]*mist[2]*haze));
    }else{
     r=r*(1-haze)+mist[0]*haze;
     g=g*(1-haze)+mist[1]*haze;
     b=b*(1-haze)+mist[2]*haze;
    }
    let color=((r+.5)<<10)|((g+.5)<<5)|(b+.5);
    const q=1/viewZ;
    if(step&&elevation<datum)color=quarterPen(color,wet);
    for(let y=line;y<bottom;y++){
     const at=y*width+2*col;
     pixels[at]=pixels[at+1]=color;
     depth[at]=depth[at+1]=q;
    }
    if(seam){
     const at=(bottom-1)*width+2*col;
     pixels[at]=pixels[at+1]=quarterPen(color,salt);
     this.crossings++;
    }
    this.covered+=2*(bottom-line);
   }
  }
  return this.covered>0;
 }
}

// Blend in packed lanes, discarding the fractional bits after addition.
function quarterPen(color,pen){
 const rb=(((color&0x7c1f)*3+(pen&0x7c1f))>>2)&0x7c1f;
 const g=(((color&0x3e0)*3+(pen&0x3e0))>>2)&0x3e0;
 return rb|g;
}

if(typeof module!=='undefined'&&module.exports)module.exports={FieldReliefPlane};
