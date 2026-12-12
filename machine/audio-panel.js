'use strict';

class FieldAudioMixerPanel {
 constructor(doc,mixer,{key,profile,profileLabel,stereoReply}){
  this.doc=doc;
  this.mixer=mixer;
  this.settings={music:100,effects:100,tone:profile};
  this.options={key,profile,profileLabel,stereoReply};
  if(stereoReply)this.settings.reply=true;
  this.available=null;
  try{
   const saved=JSON.parse(doc.defaultView.localStorage.getItem(key));
   if(saved){
    for(const stem of ['music','effects']){
     if(Number.isFinite(saved[stem]))this.settings[stem]=Math.max(0,Math.min(200,saved[stem]));
    }
    if(saved.tone==='flat')this.settings.tone='flat';
    if(stereoReply&&typeof saved.reply==='boolean')this.settings.reply=saved.reply;
   }
  }catch{}
  this.apply();
  mixer.ready.then(available=>{
   this.available=available;
   if(this.status)this.status.hidden=available;
  });
 }

 apply(save=false){
  const {music,effects,tone}=this.settings;
  this.mixer.setTrims(music/100,effects/100);
  this.mixer.setMusicProfile(tone);
  this.options.stereoReply?.(this.settings.reply);
  if(save)try{this.doc.defaultView.localStorage.setItem(this.options.key,JSON.stringify(this.settings))}catch{}
 }

 get open(){return Boolean(this.dialog?.open)}

 toggle(){
  if(!this.dialog)this.build();
  if(this.open){this.dialog.close();return;}
  this.mixer.readPeaks();
  this.dialog.showModal();
  this.update();
 }

 build(){
  const doc=this.doc,dialog=this.dialog=doc.createElement('dialog');
  dialog.id='fs32-audio-panel';
  dialog.setAttribute('aria-labelledby','fs32-audio-title');
  dialog.innerHTML=`
<style>
#fs32-audio-panel{box-sizing:border-box;width:min(90vw,24rem);max-height:90vh;margin:auto;padding:1rem;border:1px solid #9b8e68;background:#1e261f;color:#f2dfb2;color-scheme:dark;font:14px monospace}
#fs32-audio-panel::backdrop{background:#0b100b99}
#fs32-audio-panel h2{font:600 18px Georgia;margin:0 0 .8rem}
#fs32-audio-panel fieldset{margin:.65rem 0;padding:.45rem .65rem;border:1px solid #657261}
#fs32-audio-panel label{display:grid;grid-template-columns:auto minmax(5rem,1fr) 3.7rem;align-items:center;gap:.5rem;margin:.2rem 0}
#fs32-audio-panel label.tone{display:flex;justify-content:space-between;gap:.65rem}
#fs32-audio-panel input{min-width:0;width:100%;accent-color:#c4ba83}
#fs32-audio-panel output{font-variant-numeric:tabular-nums;text-align:right}
#fs32-audio-panel meter{width:100%;height:.85em}
#fs32-audio-panel footer{display:flex;justify-content:flex-end;margin-top:.8rem}
#fs32-audio-panel button{width:auto;font:inherit;color:inherit;background:#354338;border:1px solid #9b8e68;padding:.35rem .65rem}
#fs32-audio-panel p{margin:.5rem 0;color:#f0cea0}
</style>
<h2 id="fs32-audio-title">Audio mixer</h2>
<label class="tone">Music tone <select></select></label>
<p hidden data-unavailable>Peak meters require the FS32 audio processor.</p>
<form method="dialog"><footer><button>Close</button></footer></form>`;
  const tone=dialog.querySelector('select');
  for(const [value,label] of [[this.options.profile,this.options.profileLabel],['flat','Flat']]){
   const option=doc.createElement('option');option.value=value;option.textContent=label;tone.append(option);
  }
  tone.value=this.settings.tone;
  tone.addEventListener('change',()=>{this.settings.tone=tone.value;this.apply(true)});
  this.status=dialog.querySelector('[data-unavailable]');
  if(this.options.stereoReply){
   const label=doc.createElement('label'),check=doc.createElement('input');
   label.className='tone';label.textContent='Stereo reply';
   check.type='checkbox';check.checked=this.settings.reply;
   check.addEventListener('change',()=>{this.settings.reply=check.checked;this.apply(true)});
   label.append(check);dialog.insertBefore(label,this.status);
  }
  this.status.hidden=this.available!==false;
  this.meters={};
  this.displayPeaks={music:[0,0],effects:[0,0]};
  for(const [stem,name] of [['music','Music'],['effects','Effects']]){
   const group=doc.createElement('fieldset');
   group.innerHTML='<legend>'+name+'</legend><label>Trim <input type="range" min="0" max="200" step="1"><output></output></label>'+
    ['L','R'].map(channel=>'<label>'+channel+' <meter min="-60" max="0" low="-36" high="-3" optimum="-10" value="-60"></meter><output>−∞</output></label>').join('');
   const trim=group.querySelector('input'),trimValue=group.querySelector('output');
   trim.value=this.settings[stem];trimValue.value=trim.value+'%';
   trim.addEventListener('input',()=>{
    this.settings[stem]=trim.valueAsNumber;trimValue.value=trim.value+'%';this.apply(true);
   });
   this.meters[stem]=[...group.querySelectorAll('meter')];
   dialog.insertBefore(group,this.status);
  }
  dialog.addEventListener('close',()=>{clearTimeout(this.timer);this.timer=null});
  doc.body.append(dialog);
 }

 update(){
  const peaks=this.mixer.readPeaks();
  for(const stem of ['music','effects'])this.meters[stem].forEach((meter,index)=>{
   const peak=this.displayPeaks[stem][index]=Math.max(peaks[stem][index],this.displayPeaks[stem][index]*.84);
   const db=20*Math.log10(peak);
   meter.value=peak>0?Math.max(-60,Math.min(0,db)):-60;
   const label=peak>.001?db.toFixed(1)+' dB':'−∞';
   if(meter.nextElementSibling.value!==label)meter.nextElementSibling.value=label;
  });
  if(this.open)this.timer=setTimeout(()=>this.update(),50);
 }
}
