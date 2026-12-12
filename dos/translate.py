"""Ahead-of-time lowering from linked RV32IM .text into unmodified FieldCPU instructions."""
from pathlib import Path
from struct import unpack_from, iter_unpack
import json
from collections import Counter
P=Path(__file__).resolve().parent
d=(P/'pc.elf').read_bytes()
entry,_,sh=unpack_from('<III',d,24)
size,count,names=unpack_from('<HHH',d,46)
sections=[unpack_from('<10I',d,sh+i*size) for i in range(count)]
def contents(s):return d[s[4]:s[4]+s[5]]
def string(b,i):return b[i:b.index(0,i)].decode()
sections={string(contents(sections[names]),s[0]):s for s in sections}
syms={string(contents(sections['.strtab']),name):value for name,value,*_ in iter_unpack('<IIIBBH',contents(sections['.symtab']))}
text=sections['.text']
words=[w for w, in iter_unpack('<I',contents(text))]
code=[]; labels={}; refs=[]; return_sites={0}
def emit(o,a=0,b=0,c=0):code.append((o,a,b,c))
def label(n):labels[n]=len(code)
def branch(n,r=None):
    refs.append((len(code),n,r));emit(11 if r is None else 12)
def imm(r,x):
    x &= 0xffffffff
    emit(1,r,x&255,(x>>8)&255)
    if x>>16:
        emit(1,9,(x>>16)&255,x>>24);emit(7,9,9,12);emit(5,r,r,9)
# RISC-V x1..31 backed by the bottom 124 bytes of guest RAM.
# Keep the eight RISC-V registers used most often by the compiled core in
# real FieldCPU registers. Less common RV registers use byte-addressable RAM.
freq=Counter()
for w in words:
    if w&127 in (0x13,0x33,3,35,0x63,0x67):freq[(w>>15)&31]+=1
    if w&127 in (0x33,35,0x63):freq[(w>>20)&31]+=1
    if w&127 in (0x13,0x33,3,0x37,0x17):freq[(w>>7)&31]+=1
freq.pop(0,None)
homes=dict(zip([k for k,_ in freq.most_common(8)],[4,5,6,7,8,13,14,15]))
def get(r,x):
    if x==0:return 0
    if x in homes:return homes[x]
    emit(9,r,0,x*4);return r
def put(r,x):
    if x in homes:
        if homes[x]!=r:emit(5,homes[x],r,0)
    elif x:emit(10,r,0,x*4)
def register_target(x):return homes.get(x,3)
def store_result(r,x):
    if x and x not in homes:emit(10,r,0,x*4)
def legacy_inputs(a,b):
    # Complex math sequences may clobber the native register homes.
    for x,h in homes.items():emit(10,h,0,4*x)
    emit(9,1,0,4*a);emit(9,2,0,4*b)
def restore_homes():
    for x,h in homes.items():emit(9,h,0,4*x)
def sx(v,n):return (v^(1<<(n-1)))-(1<<(n-1))
def less(dst,a,b,signed):
    # The caller supplies unaliased scratch r1, r2. r3 and r9 are disposable.
    emit(3,3,a,b);emit(6,9,a,b);emit(6,1,3,a if signed else b)
    emit(4,9,9,1);emit(6,3,3,9);emit(8,dst,3,11)
def arshift():
    emit(8,4,1,11);emit(3,4,0,4);emit(6,3,1,4);emit(8,3,3,2);emit(6,3,3,4)
def divide(signed,rem):
    if signed:
        emit(8,7,1,11);emit(3,7,0,7);emit(6,1,1,7);emit(3,1,1,7)
        emit(8,8,2,11);emit(3,8,0,8);emit(6,2,2,8);emit(3,2,2,8)
        if not rem:emit(6,7,7,8)
    # nonrestoring unsigned long division (PC emulator operands are <=32 bit)
    imm(3,0);imm(4,0);imm(8,32)
    loop=len(code);label(('div',loop))
    emit(8,5,1,11);emit(7,1,1,10);emit(7,4,4,10);emit(5,4,4,5)
    emit(7,3,3,10)
    emit(3,5,4,2);emit(6,6,4,2);emit(6,13,5,2);emit(4,6,6,13);emit(6,6,5,6);emit(8,6,6,11)
    branch(('skip',loop),6);emit(5,4,5,0);emit(5,3,3,10);label(('skip',loop))
    emit(3,8,8,10);branch(('div',loop),8)
    if rem:emit(5,3,4,0)
    if signed:emit(6,3,3,7);emit(3,3,3,7)
def highmul():
    # Schoolbook 16-bit partial products, preserving carries from the middle limbs.
    imm(8,65535);emit(4,4,1,8);emit(4,5,2,8);emit(8,6,1,12);emit(8,7,2,12)
    emit(15,3,4,5);emit(8,3,3,12);emit(15,5,6,5);emit(2,3,3,5)
    emit(8,5,3,12);emit(4,3,3,8);emit(15,4,4,7);emit(2,3,3,4)
    emit(8,3,3,12);emit(2,3,3,5);emit(15,4,6,7);emit(2,3,3,4)
emit(14,0);imm(10,1);imm(11,31);imm(12,16);imm(1,0x1d0000);put(1,2);branch(entry)
for i,w in enumerate(words):
    pc=text[3]+i*4;label(pc)
    op=w&127;rd=(w>>7)&31;f=(w>>12)&7;a=(w>>15)&31;b=(w>>20)&31;ext=w>>25
    n=sx(w>>20,12)
    if op in (0x37,0x17):
        dst=register_target(rd);imm(dst,(w&0xfffff000)+(pc if op==0x17 else 0));store_result(dst,rd)
    elif op in (0x13,0x33):
        dst=register_target(rd)
        if op==0x33 and ext==1 and f!=0:
            legacy_inputs(a,b)
            if f==3:highmul()
            elif f>=4:divide(f in (4,6),f>=6)
            else:raise ValueError(('mulh',f))
            restore_homes();put(3,rd)
        elif f==5 and ext==32:
            legacy_inputs(a,b)
            if op==0x13:imm(2,b)
            arshift();restore_homes();put(3,rd)
        else:
            left=get(1,a)
            if op==0x13:
                val=b if f in (1,5) else n
                if val in (0,1,16,31):right={0:0,1:10,16:12,31:11}[val]
                elif val<0 and f==0:imm(2,-val);emit(3,dst,left,2);store_result(dst,rd);continue
                else:imm(2,val);right=2
            else:right=get(2,b)
            if op==0x33 and ext==1:emit(15,dst,left,right)
            elif f in (2,3):less(dst,left,right,f==2)
            else:emit({0:3 if op==0x33 and ext==32 else 2,1:7,4:6,5:8,6:5,7:4}[f],dst,left,right)
            store_result(dst,rd)
    elif op in (3,35):
        off=n if op==3 else sx((ext<<5)|rd,12)
        addr=get(1,a)
        if not -128<=off<128:
            imm(2,abs(off));emit(2 if off>0 else 3,1,addr,2);addr=1;off=0
        if op==3:
            dst=register_target(rd);emit(9,dst,addr,off&255)
            if f in (0,1,4,5):
                bits=8 if f in (0,4) else 16
                imm(2,(1<<bits)-1);emit(4,dst,dst,2)
                if f<4:imm(2,1<<(bits-1));emit(6,dst,dst,2);emit(3,dst,dst,2)
            store_result(dst,rd)
        else:
            val=get(3,b)
            if f in (0,1):
                mask=255 if f==0 else 65535
                imm(2,mask);emit(4,3,val,2);emit(9,9,addr,off&255)
                # Preserve the adjoining bytes with XOR rather than a 32-bit literal.
                emit(6,3,3,9);emit(4,3,3,2);emit(6,3,3,9);val=3
            emit(10,val,addr,off&255)
    elif op==0x63:
        target=pc+sx(((w>>31)<<12)|((w>>7&1)<<11)|((w>>25&63)<<5)|((w>>8&15)<<1),13)
        left=get(1,a);right=get(2,b)
        if f<2:emit(6,3,left,right)
        else:less(3,left,right,f<6)
        if f in (0,5,7):
            branch(('continue',pc),3);branch(target);label(('continue',pc))
        else:branch(target,3)
    elif op==0x6f:
        off=sx(((w>>31)<<20)|((w>>12&255)<<12)|((w>>20&1)<<11)|((w>>21&1023)<<1),21)
        if rd:imm(3,pc+4);put(3,rd);return_sites.add(pc+4)
        branch(pc+off)
    elif op==0x67:
        src=get(1,a)
        if src!=1:emit(5,1,src,0)
        if n:imm(2,n);emit(2,1,1,2)
        if rd:imm(3,pc+4);put(3,rd);return_sites.add(pc+4)
        # Static AUIPC/JALR calls can bypass the dynamic return decoder.
        prev=words[i-1]
        if i and prev&127==0x17 and (prev>>7)&31==a:branch((pc-4+(prev&0xfffff000)+n)&0xffffffff)
        else:branch('indirect')
    elif op==0x73:
        if w==0x00100073:emit(13)
        else:
            for x in (10,11,12,13):
                if x in homes:emit(10,homes[x],0,4*x)
            emit(14,1)
            if 10 in homes:emit(9,homes[10],0,40)
    else:raise ValueError((hex(pc),hex(w),op))
label('indirect')
# No source function pointers or switch tables; only statically known call returns.
def route(sites):
    if len(sites)==1:branch(sites[0] if sites[0] else 'stop');return
    m=len(sites)//2
    imm(2,sites[m]);emit(3,3,1,2);emit(8,3,3,11)
    key=('tree',len(code));branch(key,3);route(sites[m:]);label(key);route(sites[:m])
route(sorted(return_sites))
label('stop');emit(0)
for at,n,r in refs:
    dst=labels[n]
    if r is None:code[at]=(11,dst&255,(dst>>8)&255,dst>>16)
    else:
        assert dst<65536
        code[at]=(12,r,dst&255,dst>>8)
(P/'dos.rom').write_bytes(b''.join(bytes(x) for x in code))
bios=(P/'bios-fs32.bin').read_bytes()
at=syms['mem']+0xf0100
ram=bytearray(at+len(bios))
for s in sections.values():
    if s[1]==1 and s[2]&2 and s[5]:ram[s[3]:s[3]+s[5]]=contents(s)
ram[at:at+len(bios)]=bios
(P/'boot.ram').write_bytes(ram)
(P/'map.json').write_text(json.dumps({k:syms[k] for k in ('mem','reg_ip','inst_counter','regs16','io_ports')},indent=2))
print(f'{len(words)} compiler instructions -> {len(code)} native FS32 instructions')

