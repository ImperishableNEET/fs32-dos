"""Build stock N32 FreeDOS using the existing 8086tiny core and FAT12 floppy."""

import argparse
import os
from pathlib import Path
import subprocess
import sys
from shutil import copy2
from tempfile import TemporaryDirectory


HERE = Path(__file__).resolve().parent
LEGACY = HERE.parent / "dos"


def adapt_core(source):
    start = source.index("// Device calls cross")
    end = source.index("/* FS32 fast decode", start)
    source = '#include "platform.h"\n' + source[:start] + source[end:]
    source = source.replace("int _start(void)", "int pc_run(void)")
    source = source.replace("CAST(unsigned)regs16[REG_BP]", "*(unaligned_u32 *)&regs16[REG_BP]")
    source = source.replace("CAST(unsigned short)", "CAST(unaligned_u16)")
    source = source.replace("CAST(short)", "CAST(unaligned_s16)")
    source = source.replace("CAST(op_data_type)mem[rm_addr]", "LOAD_UNALIGNED(op_data_type, mem[rm_addr])")
    source = source.replace("CAST(out_data_type)mem[rm_addr]", "LOAD_UNALIGNED(out_data_type, mem[rm_addr])")
    # These direct casts in the fast path can target odd X86 byte addresses.
    source = source.replace("*(unsigned short*)", "*(unaligned_u16*)")
    source = source.replace("*(unsigned short *)", "*(unaligned_u16 *)")
    source = source.replace("*(short*)", "*(unaligned_s16*)")
    start = source.index("                    OPCODE 4: // BIOS")
    end = source.index("                    OPCODE 2:", start)
    source = source[:start] + """\
                    OPCODE 4: // BIOS keyboard poll
                        if (*(unaligned_u16 *)(mem+0x41a) == *(unaligned_u16 *)(mem+0x41c)) {
                            if (!key_pending()) platform_idle();
                            if (next_key()) { reg_ip += 2; pc_interrupt(7); }
                        }
""" + source[end:]
    source = source.replace("previous_tick=tick;", "previous_tick=tick;\n            platform_poll();")
    if "asm volatile" in source or "0x1e0000" in source or "int pc_run(void)" not in source:
        raise ValueError("The legacy core has unexpected platform code")
    return source


def build(args):
    machine = args.station.resolve() / "machine"
    sys.path.insert(0, str(machine))
    from build_n32 import pack_cartridge
    from build_portable import build as build_portable

    zig = Path(args.zig).resolve() if Path(args.zig).is_file() else args.zig
    if subprocess.check_output([zig, "version"], text=True).strip() != "0.13.0":
        raise ValueError("N32 requires Zig 0.13.0")
    sdk = machine / "n32"
    flags = [
        "-target", "mipsel-freestanding-none", "-mcpu=mips1+soft_float+noabicalls",
        "-mabi=32", "-msoft-float", "-mno-abicalls", "-G0", "-fno-pic", "-fno-pie",
        "-ffreestanding", "-fno-stack-protector", "-mno-check-zero-division",
        "-fno-strict-aliasing", "-fwrapv", "-fsigned-char", "-fno-jump-tables",
        # LLVM can place a load in a branch delay slot even when the branch
        # target immediately consumes the value on a MIPS I pipeline.
        "-mllvm", "-disable-mips-delay-filler", "-O2", "-I", sdk, "-I", HERE,
    ]
    if args.trace:
        flags.append("-DN32_TRACE_TTY")
    with TemporaryDirectory(prefix="n32-freedos-") as temporary:
        scratch = Path(temporary)
        generated = scratch / "dos"
        generated.mkdir()
        guest = scratch / "guest"
        (guest / "bios_source").mkdir(parents=True)
        copy2(HERE.parent / "guest/8086tiny.c", guest)
        copy2(HERE.parent / "guest/bios_source/bios.asm", guest / "bios_source")
        for name in ("compile.py", "fast.c", "disk.py", "kernel.zip", "freecom.zip",
                     "EVERYBIT.COM", "A64.BAT", "FSFETCH.COM"):
            copy2(LEGACY / name, generated)
        subprocess.run([sys.executable, "-B", generated / "compile.py", "--source-only"], check=True)
        subprocess.run([sys.executable, "-B", generated / "disk.py"], check=True)
        core = scratch / "pc.c"
        core.write_text(adapt_core((generated / "pc.c").read_text(encoding="utf-8")), encoding="utf-8")
        copy2(generated / "field.img", scratch)
        copy2(generated / "bios-fs32.bin", scratch / "bios.bin")
        objects = []
        for source in (sdk / "crt0.S", core, HERE / "platform.c", HERE / "console.c", HERE / "terminal.c", HERE / "assets.S"):
            obj = scratch / source.with_suffix(".o").name
            subprocess.run([zig, "cc", *flags, "-c", source, "-o", obj], cwd=scratch, check=True)
            objects.append(obj)
        elf = scratch / "freedos.elf"
        subprocess.run([zig, "ld.lld", "-m", "elf32ltsmip", "-T", sdk / "cartridge.ld",
                        *objects, "-o", elf], cwd=scratch, check=True)
        image, instructions = pack_cartridge(elf.read_bytes())
    args.out.parent.mkdir(parents=True, exist_ok=True)
    cart = args.out.with_suffix(".n32")
    cart.write_bytes(image)
    if not args.trace:
        build_portable(args.out.with_suffix(".html"), image)
    print(f"{cart}: {len(image):,} bytes, {instructions:,} MIPS I instruction words")


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--station", type=Path, default=HERE.parents[1] / "field-station-32")
    parser.add_argument("--zig", default=os.environ.get("ZIG", "zig"))
    parser.add_argument('--out', type=Path)
    parser.add_argument("--trace", action="store_true", help="build a separate test cartridge with debug TTY")
    args = parser.parse_args()
    if args.out is None:
        args.out = HERE / ("local/FS32-FreeDOS-trace" if args.trace else "local/FS32-FreeDOS")
    try:
        build(args)
    except (OSError, ValueError, subprocess.CalledProcessError) as error:
        parser.exit(1, f"N32 FreeDOS build failed: {error}\n")


if __name__ == "__main__":
    main()
