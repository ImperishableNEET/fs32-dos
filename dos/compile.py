import argparse
from pathlib import Path
import os, subprocess
P=Path(__file__).resolve().parent
parser = argparse.ArgumentParser()
parser.add_argument("--source-only", action="store_true")
args = parser.parse_args()
s=(P.parent/'guest/8086tiny.c').read_text()
s=s[:s.index('#include')] + s[s.index('// Emulator system constants'):]
s='#define NO_GRAPHICS\n'+s
s=s.replace('time_t clock_buf;','').replace('struct timeb ms_clock;','')
s=s.replace('#define KEYBOARD_TIMER_UPDATE_DELAY 20000','#define KEYBOARD_TIMER_UPDATE_DELAY 512')
s=s.replace('read(0, mem + 0x4A6, 1)', 'next_key()')
s=s.replace('int main(int argc, char **argv)', '''
// Device calls cross the cartridge SDK only for disk DMA and the RTC.
static unsigned device(unsigned op, unsigned pointer, unsigned offset, unsigned count) {
    register unsigned a asm("a0")=op,b asm("a1")=pointer,c asm("a2")=offset,d asm("a3")=count;
    asm volatile("ecall" : "+r"(a) : "r"(b),"r"(c),"r"(d) : "memory");
    return a;
}
static int next_key(void) {
    volatile unsigned *mailbox=(volatile unsigned *)0x1e0000;
    unsigned head=mailbox[0], tail=mailbox[1];
    if(head==tail) return 0;
    mem[0x4a6]=mailbox[2+(head & 255)];
    mailbox[0]=head+1;
    return 1;
}
int _start(void)''')
start=s.index('// Set DL equal')
end=s.index('// Load instruction decoding')
s=s[:start]+'''// The cartridge image preloads the MIT BIOS at F000:0100.
    reg_ip=0x100;
    '''+s[end:]
start=s.index('write(1, regs8, 1)')
end=s.index('\n\t\t\t\t}',start)
s=s[:start]+'''device(1,regs8[REG_AL],0,0)
                    OPCODE 1:
                        device(2,(unsigned)(mem + SEGREG(REG_ES, REG_BX,)),0,0)
                    OPCODE 2:
                    OPCODE_CHAIN 3:
                        regs8[REG_AL] = regs8[REG_DL] == 1 ? device((char)i_data0 + 1,
                            (unsigned)(mem + SEGREG(REG_ES, REG_BX,)), CAST(unsigned)regs16[REG_BP] << 9,
                            regs16[REG_AX]) : 0;
'''+s[end:]
# A BIOS keyboard poll can sleep until the next Field Station blank while idle.
# Keep the PC timer on an 18.2 Hz clock independent of the number of guest instructions.
s=s.replace('int _start(void)', 'static unsigned previous_tick;\nint _start(void)')
s=s.replace('if (!(++inst_counter % KEYBOARD_TIMER_UPDATE_DELAY))\n\t\t\tint8_asap = 1;', """if (!(++inst_counter & 127)) {
            unsigned tick=device(5,0,0,0);
            if (tick!=previous_tick) int8_asap=1;
            previous_tick=tick;
        }""")
s=s.replace('pc_interrupt(0xA), int8_asap = 0, SDL_KEYBOARD_DRIVER;', 'pc_interrupt(0xA), int8_asap = 0;')
i=s.index('                    OPCODE 2:')
s=s[:i]+"""                    OPCODE 4: // BIOS is polling an empty keyboard buffer
                        if (*(volatile unsigned *)0x1e0000 == *(volatile unsigned *)0x1e0004) {
                            asm volatile("ebreak" ::: "memory");
                        }
                        if (*(unsigned short *)(mem+0x41a) == *(unsigned short *)(mem+0x41c) && next_key()) { reg_ip += 2; pc_interrupt(7); }
"""+s[i:]
# Reassemble the MIT BIOS with one cooperative poll at each INT 16h input path.
bios=(P.parent/'guest/bios_source/bios.asm').read_text()
# A real CRT scans B800 RAM; the browser device exposes that same memory directly.
bios=bios.replace('vmem_driver_entry:', 'vmem_driver_entry:\n\tret ; FS32 scanout device presents B800 without BIOS terminal re-encoding')
for label in ['kb_gkblock:', 'kb_checkkey:']:
    bios=bios.replace(label,label+'\n\tdb 0x0f,4 ; FS32 keyboard device')
(P/'bios-fs32.asm').write_text(bios)
subprocess.run(['nasm','-f','bin','bios-fs32.asm','-o','bios-fs32.bin'],cwd=P,check=True)
s=s.replace('static unsigned previous_tick;', (P/'fast.c').read_text()+'\nstatic unsigned previous_tick;')
s=s.replace('set_opcode(*opcode_stream);','if(fast_exec(opcode_stream))goto fs32_tick;\n\t\tset_opcode(*opcode_stream);')
s=s.replace('// Poll timer/keyboard', 'fs32_tick: \n\t\t// Poll timer/keyboard')
# Eliminate magic multiply-highs generated for arithmetic by powers of ten etc via -Oz.
(P/'pc.c').write_text(s)
zig=os.environ.get('ZIG','zig')
if not args.source_only:
    subprocess.run([zig,'cc','-target','riscv32-freestanding','-mcpu=generic_rv32+m-c','-O2','-g','-fno-jump-tables','-fno-builtin','-ffreestanding','-fno-strict-aliasing','-fwrapv','-fsigned-char','-nostdlib','-mno-relax','-Wl,-T,layout.ld','pc.c','-o','pc.elf'],cwd=P,check=True)





