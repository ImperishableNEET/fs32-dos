const fs = require('fs');
const path = require('path');
const {FieldCPU} = require('../machine/cpu');
const {DosDevices} = require('./devices');
const dir = __dirname, read = name => fs.readFileSync(path.join(dir,name));
const cpu = new FieldCPU(read('dos.rom')), media = new DosDevices(cpu,read('field.img'),new Date(1996,11,7,12,0).getTime());
cpu.ram.set(read('boot.ram'));
cpu.bus.service = id => {if(id===1)media.service();};
let frames=0;
function advance(until,limit=100000) {
  const start=frames;
  do {
    media.frame=frames;
    if(cpu.run(100000)==='halt') throw Error('CPU halted');
    frames++;
    if(until()) return frames-start;
  } while(frames-start<limit);
  throw Error('Timed out: '+JSON.stringify(media.output.slice(-550)));
}
const ready=()=>media.output.includes('Field Station 32 DOS disk ready.') && media.output.includes('A:\\>\x1b[?25h');
const boot=advance(ready);
const snap={frames:boot,pc:cpu.pc,r:Array.from(cpu.r),tty:media.output,reads:media.reads,pages:[]};
for(let p=0;p<cpu.ram.length;p+=4096) {
  const page=cpu.ram.subarray(p,p+4096);
  if(page.some(b=>b))snap.pages.push([p,Buffer.from(page).toString('base64')]);
}
fs.writeFileSync(path.join(dir,'prompt.json'),JSON.stringify(snap));
console.log('Boot',boot,'frames',media.reads,'disk reads');
const measured={boot};
for(const cmd of ['fsfetch','ver','dir','echo VERIFIED>PROBE.TXT','type PROBE.TXT']){
  media.output='';
  let sent=media.input(cmd+'\r');
  if(sent!==cmd.length+1)throw Error('Keyboard capacity');
  measured[cmd]=advance(()=>media.output.includes('A:\\>\x1b[?25h'),30000);
  console.log(cmd,measured[cmd],JSON.stringify(media.output.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g,'').slice(-850)));
  if(cmd==='type PROBE.TXT'&&!media.output.includes('VERIFIED'))throw Error('TYPE did not read the expected text');
  if(cmd==='fsfetch'&&(!media.output.includes('N32 development kit')||!media.output.includes('1.44 MB FAT12 floppy')))throw Error('Missing FSFETCH banner');
  if(cmd==='ver'&&!media.output.toLowerCase().includes('freecom version'))throw Error('Missing version');
}
if(!media.writes || media.disk.indexOf(Buffer.from('VERIFIED\r\n'))<0)throw Error('Missing write to disk');
fs.writeFileSync(path.join(dir,'measurements.json'),JSON.stringify({...measured,reads:media.reads,writes:media.writes},null,2));

