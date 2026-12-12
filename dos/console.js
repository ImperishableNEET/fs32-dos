'use strict';
(() => {
  const station=parent.fieldStation, cpu=station.cpu, resource=name=>fieldResource(name);
  const text=name=>new TextDecoder().decode(resource(name));
  const win=document.querySelector('#console').contentWindow, doc=win.document;
  doc.open();doc.write(text('terminal.html').replace('/*XTERM*/',text('xterm.css')));doc.close();
  const lib=doc.createElement('script');lib.textContent=text('xterm.js');doc.head.append(lib);
  const term=new win.Terminal({cols:80,rows:25,fontFamily:'Consolas, monospace',fontSize:18,
    theme:{background:'#090c11',foreground:'#d5dad9',cursor:'#d5dad9'},allowProposedApi:false,scrollback:800});
  const tty=doc.querySelector('#tty'), screen=doc.querySelector('.screen'), canvas=doc.querySelector('#crt');
  term.open(tty);
  function resize(){term.options.fontSize=Math.max(5,Math.min(36,Math.floor(Math.min(screen.clientWidth/49,screen.clientHeight/30))));}
  new win.ResizeObserver(resize).observe(screen);resize();
  const snapshot=JSON.parse(text('prompt.json')), map=JSON.parse(text('map.json'));
  const media=new DosDevices(cpu,new Uint8Array(resource('field.img')));
  const coldImage=cpu.ram.slice();
  let fieldStart=station.stats.blanks;
  let origin=0,dirty='',pending='',lastStats='',lastFrame=-99;
  // Every service is synchronous within a SYS 1 callback on the stock station.
  function service(){
    media.frame=origin+station.stats.blanks-fieldStart;
    media.service();
    if(cpu.data.getUint32(40,true)===0 && media.output){dirty+=media.output;media.output='';}
    requestAnimationFrame(service);
  }
  requestAnimationFrame(service);
  function key(text){pending+=text.replace(/\r\n|\n/g,'\r');}
  term.onData(key);
  const palette=['#000','#00a','#0a0','#0aa','#a00','#a0a','#a50','#aaa','#555','#55f','#5f5','#5ff','#f55','#f5f','#ff5','#fff'];
  const context=canvas.getContext('2d'),cache=new Uint16Array(2000);
  function present(){
    if(!win.frameElement.isConnected)return;
    if(pending){const used=media.input(pending);pending=pending.slice(used);}
    if(dirty){term.write(dirty);dirty='';}
    if(lastFrame!==station.stats.blanks){
      const start=map.mem+0xb8000;
      let occupied=false;
      for(let i=0;i<2000;i++)if(cpu.ram[start+i*2]>32){occupied=true;break;}
      if(occupied){
        const wasHidden=canvas.hidden;canvas.hidden=false;
        context.font='16px Consolas, monospace';context.textBaseline='top';
        for(let i=0;i<2000;i++){
          const cell=cpu.data.getUint16(start+2*i,true);
          if(!wasHidden&&cell===cache[i])continue;cache[i]=cell;
          const x=(i%80)*9,y=Math.floor(i/80)*16,ch=cell&255,attr=cell>>8;
          context.fillStyle=palette[(attr>>4)&7];context.fillRect(x,y,9,16);
          context.fillStyle=palette[attr&15];
          if(ch===219)context.fillRect(x,y,9,16);
          else if(ch>32)context.fillText(String.fromCharCode(ch),x,y);
        }
      }else canvas.hidden=true;
      const stats='A:  '+media.reads+' reads · '+media.writes+' writes';
      if(stats!==lastStats){doc.querySelector('#reads').textContent=stats;lastStats=stats;}
      lastFrame=station.stats.blanks;
    }
    win.requestAnimationFrame(present);
  }
  function download(name,bytes){
    const url=URL.createObjectURL(new Blob([bytes],{type:'application/octet-stream'}));
    const a=doc.createElement('a');a.href=url;a.download=name;a.click();win.setTimeout(()=>URL.revokeObjectURL(url),30000);
    term.focus();
  }
  doc.querySelector('#save').onclick=()=>download('FS32-FreeDOS.img',media.disk);
  doc.querySelector('#source').onclick=()=>download('FS32-FreeDOS-source.zip',resource('source.zip'));
  doc.querySelector('#cold').onclick=()=>{
    cpu.ram.set(coldImage);cpu.r.fill(0);cpu.pc=1;cpu.halted=false;
    origin=0;fieldStart=station.stats.blanks;media.epoch=Date.now();
    media.output='';pending='';dirty='';term.reset();term.clear();canvas.hidden=true;
    doc.querySelector('#status').textContent='Cold boot · drive A:';term.focus();
  };
  if(!new URL(parent.location.href).searchParams.has('cold')){
    cpu.ram.fill(0);
    for(const [address,encoded] of snapshot.pages)cpu.ram.set(Uint8Array.from(atob(encoded),ch=>ch.charCodeAt(0)),address);
    cpu.r.set(snapshot.r);cpu.pc=snapshot.pc;origin=snapshot.frames;media.epoch-= Math.floor(origin*1000/60);
    term.write(snapshot.tty);doc.querySelector('#status').textContent='FreeCOM · restored at A:\\>';
  }else doc.querySelector('#status').textContent='Cold boot · drive A:';
  win.addEventListener('pointerdown',e=>{if(e.target===canvas||screen.contains(e.target))term.focus();});
  win.requestAnimationFrame(present);term.focus();
})();
