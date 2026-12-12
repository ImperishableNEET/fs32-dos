'use strict';

// Host implementation of the software transform and triangle unit. Native and
// JS submissions share a framebuffer so transparent draw ordering stays intact.
class FieldGeometryUnit {
 constructor(instance){
  this.device=instance.exports;
  const buffer=this.device.memory.buffer,plane=this.device.plane;
  this.pixels=new Uint16Array(buffer,plane(0),320*240);
  this.depth=new Float32Array(buffer,plane(1),320*240);
  this.tags=new Uint8Array(buffer,plane(2),320*240/4);
  this.water=new Uint16Array(buffer,plane(3),320*240);
  this.inks=new Float32Array(buffer,plane(4),4097);
  this.u=new Float64Array(buffer,plane(5),320);
  this.geometry=new WeakMap();this.textures=new WeakMap();this.shoreStart=20*1024*1024;this.textureStart=24*1024*1024;this.textureNext=this.textureStart;
  this.next=this.device.__heap_base.value;
 }

 begin(raster){
  this.bank=raster.pixels;this.tagBank=raster.surfaceTags;this.zBank=raster.depth;this.waterBank=raster.waterDepth;
  raster.pixels=this.pixels;raster.depth=this.depth;raster.surfaceTags=this.tags;
  if(this.waterBank)raster.waterDepth=this.water;
 }

 end(raster){
  this.bank.set(this.pixels);this.tagBank.set(this.tags);this.zBank.set(this.depth);
  if(this.waterBank)this.waterBank.set(this.water);
  raster.pixels=this.bank;raster.surfaceTags=this.tagBank;raster.depth=this.zBank;raster.waterDepth=this.waterBank;
 }

 shore(overlay,wood,inlet,tint,bearing,strength,m,p){
  const buffer=this.device.memory.buffer;
  let cache=this.shoreCache;
  if(!cache||cache.wood!==wood||cache.inlet!==inlet){
   const woodBytes=wood?.data.byteLength??0,inletBytes=inlet?.data.byteLength??0;
   if(this.shoreStart+woodBytes+inletBytes>this.textureStart)return false;
   const w=wood?this.shoreStart:0,i=inlet?this.shoreStart+woodBytes:0;
   if(wood)new Uint8Array(buffer,w,woodBytes).set(wood.data);
   if(inlet)new Uint8Array(buffer,i,inletBytes).set(inlet.data);
   new Float32Array(buffer,this.device.shoreTable(0),256).set(overlay.linear);
   new Uint8Array(buffer,this.device.shoreTable(1),4097).set(overlay.channel);
   cache=this.shoreCache={wood,inlet,w,i,key:null};
  }
  const key=[m[0],m[1],m[2],m[4],m[5],m[6],m[8],m[9],m[10],p[0],p[5],p[8],p[9],bearing.x,bearing.y].join('|');
  this.u.set(m,0);this.u.set(p,16);this.u[32]=bearing.x;this.u[33]=bearing.y;this.u[34]=strength;tint.toArray(this.u,35);
  this.pixels.set(overlay.back);
  this.device.shore(key!==cache.key,cache.w,wood?.width??0,wood?.height??0,cache.i,inlet?.width??0,inlet?.height??0);
  cache.key=key;overlay.back.set(this.pixels);return true;
 }

 attributes(g,colors){
  const pos=g.attributes.position,norm=g.attributes.normal,uv=g.attributes.uv,ix=g.index;
  let pair=this.geometry.get(g),cached=pair?.[colors?1:0];
  if(cached&&cached.pos===pos&&cached.pv===(pos.version??pos.data?.version)&&cached.norm===norm&&cached.nv===(norm?.version??norm?.data?.version)&&
     cached.uv===uv&&cached.uvv===(uv?.version??uv?.data?.version)&&cached.color===colors&&cached.cv===(colors?.version??colors?.data?.version)&&cached.ix===ix&&cached.iv===(ix?.version??ix?.data?.version))return cached;
  const buffer=this.device.memory.buffer,bytes=pos.count*96+(ix?.count??0)*4;
  if(bytes+this.device.__heap_base.value>this.shoreStart)return null;
  if(this.next+bytes>this.shoreStart){this.geometry=new WeakMap();this.next=this.device.__heap_base.value;pair=null;}
  const address=this.next,index=ix?address+pos.count*96:0;this.next+=8*Math.ceil(bytes/8);
  const attr=new Float64Array(buffer,address,pos.count*12);
  for(let i=0,j=0;i<pos.count;i++,j+=12){
   attr[j]=pos.getX(i);attr[j+1]=pos.getY(i);attr[j+2]=pos.getZ(i);
   attr[j+3]=norm?.getX(i)??0;attr[j+4]=norm?.getY(i)??1;attr[j+5]=norm?.getZ(i)??0;
   attr[j+6]=colors?.getX(i)??1;attr[j+7]=colors?.getY(i)??1;attr[j+8]=colors?.getZ(i)??1;attr[j+9]=colors?.itemSize===4?colors.getW(i):1;
   attr[j+10]=uv?.getX(i)??0;attr[j+11]=uv?.getY(i)??0;
  }
  if(ix){const dest=new Uint32Array(buffer,index,ix.count);for(let i=0;i<ix.count;i++)dest[i]=ix.getX(i);}
  cached={address,index,uv,uvv:(uv?.version??uv?.data?.version),pos,pv:(pos.version??pos.data?.version),norm,nv:(norm?.version??norm?.data?.version),color:colors,cv:(colors?.version??colors?.data?.version),ix,iv:(ix?.version??ix?.data?.version)};
  if(!pair){pair=[];this.geometry.set(g,pair);}
  pair[colors?1:0]=cached;return cached;
 }

 texture(tex){
  const levels=tex.levels??[tex],buffer=this.device.memory.buffer;
  if(levels.length>4)return false;
  let cached=this.textures.get(tex);
  if(!cached){
   const bytes=levels.reduce((total,level)=>total+level.pixels.byteLength,0);
   if(this.textureStart+bytes>buffer.byteLength)return false;
   if(this.textureNext+bytes>buffer.byteLength){this.textures=new WeakMap();this.textureNext=this.textureStart;}
   cached={addresses:[],version:null};
   for(const level of levels){cached.addresses.push(this.textureNext);this.textureNext+=level.pixels.byteLength;}
   this.textures.set(tex,cached);
  }
  for(let i=0;i<levels.length;i++){
   const level=levels[i],address=cached.addresses[i],j=258+i*3;
   if(cached.version!==tex.version)new Uint8Array(buffer,address,level.pixels.byteLength).set(level.pixels);
   this.u[j]=level.width;this.u[j+1]=level.height;this.u[j+2]=address;
  }
  cached.version=tex.version;this.u[256]=levels.length;this.u[257]=!!tex.repeat;return true;
 }

 surface(g,colors,frame,mat,t,m,mv,normal,tintR,tintG,tintB,alpha,flip,coverage,tag,wet,fog,start,end,low,high,tex,warp,uvMat,flipY,perspective){
  if(high>8192||frame.lights.points.length>19)return false;
  this.u[256]=0;
  if(tex&&!this.texture(tex))return false;
  this.u[272]=perspective;
  this.u[273]=frame.fogInk?.r??0;this.u[274]=frame.fogInk?.g??0;this.u[275]=frame.fogInk?.b??0;
  this.u[276]=!!warp;if(warp)warp.toArray(this.u,277);
  this.u[281]=!!(uvMat&&g.attributes.uv);if(uvMat)this.u.set(uvMat,282);this.u[291]=!!flipY;
  const data=this.attributes(g,colors);if(!data)return false;
  const u=this.u,camera=frame.camera,{sky,sun,points}=frame.lights;
  u.set(m,0);u.set(mv,16);if(normal)u.set(normal.elements,32);u.set(camera.projectionMatrix.elements,41);
  u[57]=camera.near;u[58]=camera.far;u[59]=tintR;u[60]=tintG;u[61]=tintB;u[62]=alpha;u[63]=mat.side;u[64]=flip;
  u[65]=mat.depthWrite!==false;u[66]=tag;u[67]=coverage;u[68]=wet;u[69]=!!normal;u[70]=!!g.attributes.normal;
  u[71]=t.dir.x;u[72]=t.dir.y;u[73]=t.dir.z;u[74]=!!sky;
  if(sky){sky.groundColor.toArray(u,75);sky.color.toArray(u,78);u[81]=sky.intensity*(1/Math.PI);}
  u[82]=!!sun;if(sun){sun.color.toArray(u,83);u[86]=sun.intensity;}
  u[87]=mat.emissive?.r??0;u[88]=mat.emissive?.g??0;u[89]=mat.emissive?.b??0;
  u[90]=fog?(fog.isFogExp2?2:1):0;
  if(fog){u[91]=fog.density;u[92]=fog.near;u[93]=fog.far;fog.color.toArray(u,94);}
  u[99]=points.length;
  for(let i=0;i<points.length;i++){
   const p=points[i],e=p.matrixWorld.elements,j=100+8*i;
   u[j]=e[12];u[j+1]=e[13];u[j+2]=e[14];u[j+3]=p.distance;u[j+4]=p.intensity;p.color.toArray(u,j+5);
  }
  frame.stats.triangles+=this.device.draw(data.address,data.index,start,end,low,high);
  return true;
 }
}

if(typeof module!=='undefined'&&module.exports)module.exports={FieldGeometryUnit};
