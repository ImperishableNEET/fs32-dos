; SPDX-License-Identifier: MIT
; Copyright (c) 2026 ImperishableNEET
bits 16
org 100h

    mov bx, 1
    mov dx, banner
    mov cx, banner_end - banner
    mov ah, 40h
    int 21h
    jc failed
    cmp ax, cx
    jne failed
    mov ax, 4c00h
    int 21h

failed:
    mov ax, 4c01h
    int 21h

banner:
    db 13, 10
    db "  .-------------------.   Field Station 32", 13, 10
    db "  |  .-------------.  |   N32 development kit", 13, 10
    db "  |  |   F S 3 2   |  |   OS    FreeDOS 1.3 / FreeCOM 0.85a", 13, 10
    db "  |  |   >_        |  |   CPU   8086 via 8086tiny on FieldCPU", 13, 10
    db "  |  '-------------'  |   Disk  1.44 MB FAT12 floppy", 13, 10
    db "  | [==]         o o  |   RAM   2 MiB FieldCPU RAM", 13, 10
    db "  '-------------------'   Rate  100,000 instructions per 60 Hz blank", 13, 10
    db 13, 10
banner_end:
