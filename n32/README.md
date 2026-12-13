# FreeDOS on production N32

This cartridge cold-boots the existing FreeDOS FAT12 floppy using the
8086tiny interpreter compiled directly from C to little-endian MIPS I.
The existing 8086 BIOS and floppy live in cartridge ROM. Floppy writes
use a RAM overlay with space for 1,536 distinct 512-byte sectors per boot.
Resetting the cartridge discards the overlay. The PC clock starts at
noon on December 7, 1996 and advances from the N32 vblank clock.

The cartridge renders the CGA text buffer and the on-screen keyboard
to N32 indexed VRAM. The pad and its stock browser bindings operate
the keyboard. Use the arrows to move, E to type the highlighted key,
Space for a space, F for backspace, and Enter to submit. Try `VER`,
`DIR`, or `EVERYBIT` from the DOS prompt.

## Build and run

Use Python 3, NASM, Zig 0.13.0, and a sibling Field Station 32 checkout
on `n32/production-spec`. The build assembles the BIOS and recreates the
released FAT12 disk from the source packages and bundled programs. Zig
compiles the 8086tiny C core directly to MIPS I.

```powershell
python n32/build.py
```

Set `ZIG` or pass `--zig` if the compiler is outside PATH. Pass
`--station` if the station checkout is outside
`../field-station-32`.

Open `n32/local/FS32-FreeDOS.html`, or install
`n32/local/FS32-FreeDOS.n32` in the production N32 launcher. To exercise a cold boot, screen output,
keyboard and version command, build a trace cartridge and run the stock
machine test. Set `N32_WRITE_TEST=1` to check directory and file I/O too.

```powershell
python -B n32/build.py --trace
node n32/test-boot.cjs
```

In the stock machine test, the command prompt appeared at vblank 1,433
(about 24 seconds including the boot monitor). The pad entered `VER`,
`DIR`, and a redirected write followed by readback. Over 2,737 vblanks
the guest used at most 564,480 cycles per blank and averaged 325,863.
The run recorded zero deadline overruns.
