'use strict';

// Sample voice unit shared by the cartridge SDK and the audio worklet.
class FieldPcmVoices {
 constructor(outputRate){
  this.outputRate=outputRate;
  this.voices=[];
 }

 start(sample,{rate=1,gain=1,pan=0}={}){
  if(!sample?.pcm?.length||!(sample.sampleRate>0))return null;
  const {pcm,loopStart,loopEnd}=sample;
  const loop=Number.isInteger(loopStart)&&Number.isInteger(loopEnd)&&
   loopStart>=0&&loopEnd<=pcm.length&&loopEnd-loopStart>=2;
  const voice={sample,loop,phase:0,rate,gain,pan,releaseFrames:0,releaseLeft:0};
  if(this.voices.length===24){
   const released=this.voices.findIndex(voice=>voice.releaseFrames>0);
   this.voices.splice(Math.max(0,released),1);
  }
  this.voices.push(voice);
  return voice;
 }

 stop(voice,seconds=.035){
  if(!voice)return;
  if(seconds<=0){
   const index=this.voices.indexOf(voice);
   if(index>=0)this.voices.splice(index,1);
  }else if(!voice.releaseFrames){
   voice.releaseFrames=voice.releaseLeft=Math.max(1,Math.round(this.outputRate*seconds));
  }
 }

 // Latch up to sixteen relative pitch/level pairs. One divider clocks both.
 setSequence(voice,steps,framesPerStep,panSlewFrames=0){
  if(!this.voices.includes(voice))return false;
  if(steps===null){voice.sequence=null;return true}
  if(!Array.isArray(steps)||steps.length<1||steps.length>16||
     !Number.isInteger(framesPerStep)||framesPerStep<1||framesPerStep>65535||
     !Number.isInteger(panSlewFrames)||panSlewFrames<0||panSlewFrames>framesPerStep)return false;
  const table=[];
  for(const entry of steps){
   if(!Array.isArray(entry))return false;
   const [pitch,level,panOffset=0]=entry;
   if(!Number.isInteger(pitch)||pitch< -24||pitch>24||
      !Number.isInteger(level)||level<0||level>64||
      !Number.isInteger(panOffset)||Math.abs(panOffset)>64)return false;
   table.push({ratio:2**(pitch/12),level:level/64,panOffset:panOffset/64});
  }
  voice.sequence={table,framesPerStep,panSlewFrames,index:0,previous:0,remaining:framesPerStep};
  return true;
 }

 clear(){this.voices.length=0}

 render(left,right,volume=1){
  let active=0;
  for(const voice of this.voices){
   const {pcm,sampleRate,loopStart,loopEnd}=voice.sample;
   const baseStep=voice.rate*sampleRate/this.outputRate;
   const step=Math.min(16,Math.max(1/256,baseStep));
   const sequence=voice.sequence;
   const end=voice.loop?loopEnd:pcm.length;
   const angle=(Math.max(-1,Math.min(1,voice.pan))+1)*Math.PI/4;
   const gain=voice.gain*volume;
   const gainL=Math.cos(angle)*gain,gainR=Math.sin(angle)*gain;
   // Cache relative step pans until the cartridge moves the voice.
   if(sequence&&sequence.basePan!==voice.pan){
    for(const entry of sequence.table){
     const pan=Math.max(-1,Math.min(1,voice.pan+entry.panOffset));
     const angle=(pan+1)*Math.PI/4;
     entry.left=Math.cos(angle);
     entry.right=Math.sin(angle);
    }
    sequence.basePan=voice.pan;
   }
   let phase=voice.phase,remaining=voice.releaseLeft;
   for(let i=0;i<left.length&&phase<end&&(!voice.releaseFrames||remaining>0);i++){
    const index=Math.floor(phase),next=index+1;
    const adjacent=next<end?pcm[next]:voice.loop?pcm[loopStart]:0;
    let value=pcm[index]+(adjacent-pcm[index])*(phase-index);
    if(voice.releaseFrames)value*=remaining--/voice.releaseFrames;
    let advance=step;
    if(sequence){
     const entry=sequence.table[sequence.index];
     value*=entry.level*gain;
     let stepL=entry.left,stepR=entry.right;
     const sinceStep=sequence.framesPerStep-sequence.remaining;
     if(sinceStep<sequence.panSlewFrames){
      const previous=sequence.table[sequence.previous];
      const fraction=sinceStep/sequence.panSlewFrames;
      stepL=previous.left+(stepL-previous.left)*fraction;
      stepR=previous.right+(stepR-previous.right)*fraction;
     }
     left[i]+=value*stepL;
     right[i]+=value*stepR;
     advance=Math.min(16,Math.max(1/256,baseStep*entry.ratio));
     if(--sequence.remaining===0){
      sequence.previous=sequence.index;
      sequence.index=(sequence.index+1)%sequence.table.length;
      sequence.remaining=sequence.framesPerStep;
     }
    }else{
     left[i]+=value*gainL;right[i]+=value*gainR;
    }
    phase+=advance;
    if(voice.loop&&phase>=end)phase=loopStart+(phase-end)%(end-loopStart);
   }
   voice.phase=phase;voice.releaseLeft=remaining;
   if(phase<end&&(!voice.releaseFrames||remaining>0))this.voices[active++]=voice;
  }
  this.voices.length=active;
 }
}

function fieldDecodePcm(bytes,format){
 const pcm=new Float32Array(bytes.length);
 if(format==='log8'){
  const amplitudes=Float32Array.from({length:256},(_,i)=>{
   const signed=(i<<24)>>24;
   return Math.sign(signed)*Math.expm1(Math.abs(signed)/127*Math.log(256))/255;
  });
  for(let i=0;i<bytes.length;i++)pcm[i]=amplitudes[bytes[i]];
  return pcm;
 }
 for(let i=0;i<bytes.length;i++){
  pcm[i]=((bytes[i]<<24)>>24)/128;
 }
 return pcm;
}

if(typeof module!=='undefined')module.exports={FieldPcmVoices,fieldDecodePcm};
