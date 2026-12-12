'use strict';
// Raw physical switches can share a binding (notably the two Shift keys).
// Forward the logical release only after its last physical switch lifts.
window.FieldKeyboard=class {
 constructor(){this.held=new Map();this.stickX=0;this.stickZ=0;this.padX=0;this.padZ=0;this.padActive=false;this.padConnected=false}
 edge(e,down){
  const code=e.code||e.key,letter=/^Key([A-Z])$/.exec(code);
  const key=letter?letter[1].toLowerCase():/^Shift(Left|Right)$/.test(code)?'Shift':
   code==='Space'?' ':e.key.length===1?e.key.toLowerCase():e.key;
  if(down){
   if(e.repeat||this.held.has(code))return null;
   const first=![...this.held.values()].includes(key);
   this.held.set(code,key);return first?key:null;
  }
  const previous=this.held.get(code);
  this.held.delete(code);
  return previous&&![...this.held.values()].includes(previous)?previous:null;
 }
 movement(keys){
  const x=Number(keys.has('d')||keys.has('arrowright'))-Number(keys.has('a')||keys.has('arrowleft'));
  const z=Number(keys.has('s')||keys.has('arrowdown'))-Number(keys.has('w')||keys.has('arrowup'));
  const digital=['w','s','a','d','arrowup','arrowdown','arrowleft','arrowright'].some(key=>keys.has(key));
  this.padActive=!digital&&Boolean(this.padX||this.padZ);
  if(this.padActive)return {x:this.padX,z:this.padZ};
  const scale=x&&z?Math.SQRT1_2:1;
  return {x:x*scale,z:z*scale};
 }
 controllerMotion(direction){
  if(!this.padConnected)return null;
  for(const [code,key] of this.held){
   if(!code.startsWith('FieldPad-')&&/^(w|a|s|d|arrow(up|down|left|right))$/i.test(key))return null;
  }
  return direction;
 }
 travel(x,z,dt,sideRate=8){
  if(this.padActive){this.stickX=x;this.stickZ=z;return {x,z}}
  // Physical buttons give directions. Time held determines virtual stick deflection.
  const axis=(value,goal,rate)=>{
   const step=dt*(goal===0?13:rate);
   return value+Math.max(-step,Math.min(step,Math.sign(goal)-value));
  };
  this.stickX=axis(this.stickX,x,sideRate);this.stickZ=axis(this.stickZ,z,8);
  const length=Math.max(1,Math.hypot(this.stickX,this.stickZ));
  return {x:this.stickX/length,z:this.stickZ/length};
 }
 resetStick(){this.stickX=0;this.stickZ=0}
 clear(){this.held.clear();this.resetStick()}
};
