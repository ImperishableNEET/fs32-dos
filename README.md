# Field Station 32 FreeDOS

[Download the offline player and cartridge](https://github.com/ImperishableNEET/fs32-dos/releases/latest) · [Field Station 32](https://github.com/ImperishableNEET/field-station-32)

Open **FS32-FreeDOS.html** locally, or mount **FS32-FreeDOS.fc32** in a stock Field Station 32. At the `A:\>` prompt, type **EVERYBIT** and press Enter.

![FSFETCH drawing the Field Station 32 in the FreeDOS command line](screenshots/fsfetch.png)

![EVERYBIT CPU Tennis running in the FreeDOS player](screenshots/everybit.png)

## EVERYBIT: THE KILLER APP

Some operating systems ship with a calculator. Some ship with a card
game. Ours ships with an entire second console.

EVERYBIT is the most ambitious program ever bundled with a disk
operating system: a complete, cycle-accurate\* emulation of the
[Absolute 64](https://github.com/ImperishableNEET/absolute-64), the 1996
tabletop console that won the bit wars by having exactly 64 bits of
memory and admitting it.

- All 64 bits. Emulated. Every one of them.
- Octabyte Surge Processing, faithfully reproduced inside a PDP-11 or an
  IBM PC, inside a console that was never sold.
- Runs at speeds its designers never imagined. Some of them slower.
- No ninth byte. We checked.

Type `everybit`, or `a64` if you're in a hurry. You are not in a hurry.
You are running this on a Field Station 32.

Every OS needs its Minesweeper. Ours needed a whole other computer.

\* The Absolute 64 has no instruction cycles, only an 8 Hz clock, so this
claim cannot be disproven.

### The Torment Nexus tool disks

Torment Nexus, LLC was a second-party developer for the N32, building
its flagship, Theseus. When the N32 was cancelled, the studio was left
with Field Station 32 dev kits and no console. It shipped the cheapest
one it could imagine instead: the Absolute 64, holiday 1996, developed on
those same dev kits with EVERYBIT.

The DOS and Unix editions were the studio's internal tool disks.
Torment Nexus engineers used EVERYBIT to write the Absolute 64 launch
cartridges a year before the hardware shipped.

### Playing Everybit

Everybit is the game bundled with this edition of FreeDOS. It puts the fictional 1996 Absolute 64 tabletop console on your DOS screen. Its eight bytes of game state drive an 8 by 8 red LED display. Start with the glider in Life, or press **T** and serve against the CPU in Tennis.

| Key | Action |
| --- | --- |
| Enter / S | Advance Life / Sparks one generation |
| 1-5 | Load Block, Blinker, Glider, Beacon or R-pentomino |
| T / L | Switch to Tennis / Life |
| Up and Down or W and S | Move your Tennis paddle |
| Space or Enter | Serve |
| H | Read the 1996 campaign and launch catalog |
| Q or Esc | Return to DOS |

`EVERYBIT.COM` runs from the floppy. The short command `A64` starts the same game through `A64.BAT`.

## Using the DOS disk

The first screen restores a FreeCOM prompt produced by booting the included FAT12 floppy. **Cold boot** restarts the machine from its current floppy and retains disk edits. Run `FSFETCH` for an ASCII drawing of the N32 dev kit and the DOS, CPU, floppy, and station specifications. Try `VER`, `DIR`, or `ECHO HELLO > NOTE.TXT` followed by `TYPE NOTE.TXT`. **Export floppy** saves the current disk image, including changes. Reloading starts with the distribution disk.

The original FreeDOS 1.3 packages supply the 8086 FAT12/FAT16 KERNL86N.SYS as KERNEL.SYS and FreeCOM 0.85a as COMMAND.COM. No XMS driver is loaded. Both execute under 8086tiny, compiled into native FS32 machine instructions. A linked RV32IM image is an intermediate input to the ahead-of-time translator. All 8086 instruction evaluation, FAT traversal, command parsing, application execution and BIOS code run within the stock FieldCPU scheduler's 100,000 instructions per 60 Hz blank. FreeDOS, FreeCOM and EVERYBIT.COM execute as 8086 binaries on the same interpreter. The SDK transfers disk byte ranges, delivers keyboard bytes, maintains RTC and timer input, and presents ANSI console output and color text RAM. SDL and PC graphics/audio modes are outside this text-mode cartridge.

The CPU core has a common-opcode fast path. Guest keyboard services use the FS32 WAIT instruction on an empty poll and the BIOS timer is driven by elapsed station blanks. The boot image uses 8-sector allocation units on a 1.44 MB FAT12 disk. File timestamps come from the host RTC.

## Rebuild

Use Python 3, Node, NASM and Zig 0.13.0. The archive uses the same layout as this checkout, with dos/, machine/ and guest/ at its root. From dos/:

1. Set ZIG to the Zig 0.13.0 executable, or have zig on PATH.

2. Run `python compile.py`, then `python translate.py`.

3. Run `nasm -f bin -o EVERYBIT.COM everybit.asm`, and `nasm -f bin -o FSFETCH.COM fsfetch.asm`, then `python disk.py`.

4. Run `node test.cjs` to cold-boot, generate prompt.json and measure end-to-end commands at the stock CPU cap.

5. Run `python build.py`. The offline player and cartridge appear in the parent directory.

The source bundle includes the matching FreeDOS distribution packages and the two original 8086tiny source files. The unchanged PC BIOS source and C core are transformed by compile.py when rebuilding. It also includes the stock station runtime, terminal library, license texts and project source. No upstream sample game disk is included in the cartridge.

