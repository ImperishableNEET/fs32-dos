    .section .rodata.dos,"a",@progbits
    .balign 4
    .globl floppy_rom
floppy_rom:
    .incbin "field.img"
    .balign 4
    .globl bios_rom, bios_end
bios_rom:
    .incbin "bios.bin"
bios_end:
