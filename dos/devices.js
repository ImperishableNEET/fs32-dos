'use strict';
class DosDevices {
  constructor(cpu,disk,epoch=Date.now()) { this.cpu=cpu;this.disk=disk;this.reads=0;this.writes=0;this.output='';this.frame=0;this.epoch=epoch; }
  input(text) {
    const v=this.cpu.data,base=0x1e0000;
    let tail=v.getUint32(base+4,true),head=v.getUint32(base,true),count=0;
    for(const c of text){ if(((tail-head)>>>0)>=256) break;
      v.setUint32(base+8+4*(tail&255),c.charCodeAt(0),true);tail++;count++; }
    v.setUint32(base+4,tail,true);return count;
  }
  service() {
    const {data,ram}=this.cpu, reg=n=>data.getUint32(4*n,true);
    const op=reg(10),addr=reg(11),offset=reg(12),count=reg(13);
    let result=0;
    if(op===1){ this.output+=String.fromCharCode(addr&255); if(this.output.length>16000)this.output=this.output.slice(-8000); }
    else if(op===2) {
      const d=new Date(this.epoch+Math.floor(this.frame*1000/60));
      const fields=[d.getSeconds(),d.getMinutes(),d.getHours(),d.getDate(),d.getMonth(),d.getFullYear()-1900,d.getDay(),0,-1];
      fields.forEach((v,i)=>data.setInt32(addr+4*i,v,true));data.setUint16(addr+36,d.getMilliseconds(),true);
    } else if(op===5){ result=Math.floor(this.frame*1193182/(65536*60));
    } else if((op===3||op===4)&&count>0&&offset+count<=this.disk.length&&addr+count<=ram.length) {
      if(op===3){ram.set(this.disk.subarray(offset,offset+count),addr);this.reads++;}
      else{this.disk.set(ram.subarray(addr,addr+count),offset);this.writes++;}
      result=count;
    }
    data.setUint32(40,result,true);
  }
}
if(typeof module!=='undefined')module.exports={DosDevices};
