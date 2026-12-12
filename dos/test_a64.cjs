const fs=require('fs'),{FieldCPU}=require('../machine/cpu'),{DosDevices}=require('./devices');
const snap=require('./prompt.json'),map=require('./map.json'),cpu=new FieldCPU(fs.readFileSync('dos.rom')),dev=new DosDevices(cpu,fs.readFileSync('field.img'),new Date(1996,11,7,12,0).getTime());
for(const [p,b] of snap.pages)cpu.ram.set(Buffer.from(b,'base64'),p);
cpu.r.set(snap.r);cpu.pc=snap.pc;cpu.bus.service=id=>{if(id===1)dev.service()};
let frame=snap.frames;
function go(){dev.frame=frame++;if(cpu.run(100000)==='halt')throw Error('halt');}
function screen(){let text='';for(let y=0;y<25;y++){for(let x=0;x<80;x++)text+=String.fromCharCode(cpu.ram[map.mem+0xb8000+160*y+2*x]||32);text+='\n';}return text;}
function board(){const rows=screen().split('\n');return rows.slice(6,14).map(s=>s.slice(32,48)).join('\n');}
function until(fn){for(let n=0;n<12000;n++){go();if(n%3===0&&fn())return n;}throw Error(screen()+'\n'+dev.output);}
function settle(n){for(let i=0;i<n;i++)go();}
dev.input('everybit\r');console.log('launch frames',until(()=>screen().includes('R-pentomino')));settle(120);
const seed=board();dev.input('\r');settle(240);const next=board();if(seed===next)throw Error('No Life transition');console.log('Life:',next);
dev.input('h');until(()=>screen().includes('Press any key'));console.log('Help OK');
dev.input('x');until(()=>screen().includes('R-pentomino'));dev.input('t');until(()=>screen().includes('Restart Tennis'));settle(120);console.log('Tennis:\n'+screen().trim());
dev.input(' ');let boards=new Set();for(let i=0;i<360;i++){go();if(i%4===0)boards.add(board());}
console.log('distinct Tennis board observations in 6 seconds',boards.size);
if(boards.size<2)throw Error('Tennis did not move');dev.input('q');until(()=>dev.output.includes('A:\\>\x1b[?25h'));console.log('Returned to DOS');

dev.output='';dev.input('a64\r');until(()=>screen().includes('EVERYBIT   /   LIFE')&&screen().includes('R-pentomino'));dev.input('q');until(()=>dev.output.includes('A:\\>\x1b[?25h'));console.log('A64.BAT successfully launched EVERYBIT and returned to DOS');
