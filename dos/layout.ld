ENTRY(_start)
SECTIONS {
 . = 0x1000;
 .text : { *(.text*) }
 . = ALIGN(16);
 .data : { *(.rodata*) *(.srodata*) *(.data*) *(.sdata*) }
 .bss : { *(.bss*) *(.sbss*) *(COMMON) }
}

