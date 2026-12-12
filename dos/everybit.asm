; Absolute 64 for DOS, Cellular Automaton and CPU Tennis.
; Copyright (c) 2026 ImperishableNEET. SPDX-License-Identifier: MIT
; Assemble with: nasm -f bin -o EVERYBIT.COM everybit.asm
bits 16
cpu 8086
org 100h

start:
    push cs
    pop ds
    cld
life_on:
    mov byte [cart], 0
    mov al, 2                       ; Glider
    call life_seed
life_front:
    call screen
    mov si, life_title
    mov di, 160 * 2 + 2 * 28
    call label
    mov si, life_help
    mov di, 160 * 16 + 2 * 9
    call label
    mov si, life_names
    mov di, 160 * 17 + 2 * 11
    call label
life_draw:
    mov si, reg
    call draw_board
life_key:
    xor ax, ax
    int 16h
    call global_key
    cmp al, '1'
    jb .rule
    cmp al, '5'
    ja .rule
    sub al, '1'
    call life_seed
    jmp life_draw
.rule:
    cmp al, 13
    je .life
    cmp al, 's'
    jne life_key
    mov al, 1
    jmp .step
.life:
    xor al, al
.step:
    call life_step
    jmp life_draw

; This helper may leave the current cartridge loop. Remove its return
; address before dispatching an external console control.
global_key:
    cmp al, 'A'
    jb .check
    cmp al, 'Z'
    ja .check
    or al, 20h
.check:
    cmp al, 'q'
    je .quit
    cmp al, 27
    je .quit
    cmp al, 'l'
    je .life
    cmp al, 't'
    je .tennis
    cmp al, 'h'
    je .help
    and al, al
    ret
.quit:
    pop dx
    jmp quit
.life:
    pop dx
    jmp life_on
.tennis:
    pop dx
    jmp tennis_on
.help:
    pop dx
    call screen
    mov si, about
    mov di, 160 * 1 + 2 * 2
    call lines
    xor ax, ax
    int 16h
    cmp byte [cart], 0
    je life_front
    jmp tennis_front

screen:
    mov ax, 0003h
    int 10h
    mov ax, 0b800h
    mov es, ax
    ret

; Text from ROM, each line begins in the same screen column.
lines:
    mov dx, di
    mov ah, 07h
.next:
    lodsb
    cmp al, 10
    je .newline
    or al, al
    jz .done
    stosw
    jmp .next
.newline:
    add dx, 160
    mov di, dx
    jmp .next
.done:
    ret

quit:
    mov ax, 0003h
    int 10h
    mov ax, 4c00h
    int 21h

label:
    mov ah, 07h
.next:
    lodsb
    or al, al
    jz .done
    stosw
    jmp .next
.done:
    ret

; Render the 8x8 LED display in a fixed 16x8 area of color text memory.
; The game register is the only state carried from one generation to the next.
draw_board:
    mov di, 160 * 6 + 2 * 32
    mov dx, 8
.row:
    lodsb
    mov bl, al
    mov cx, 8
.cell:
    mov ax, 082eh                   ; dark grey .
    shr bl, 1
    jnc .pixel
    mov ax, 0c4fh                   ; bright red O
.pixel:
    stosw
    stosw
    loop .cell
    add di, 160 - 32
    dec dx
    jnz .row
    ret

life_seed:
    xor ah, ah
    shl ax, 1
    shl ax, 1
    shl ax, 1
    add ax, presets
    mov si, ax
    push es
    push ds
    pop es
    mov di, reg
    mov cx, 4
    rep movsw
    pop es
    ret

%define MODE    byte [bp-10]
%define MASK    byte [bp-12]
%define OTHER   byte [bp-14]
%define MIDDLE  byte [bp-16]
%define LOWER   byte [bp-18]
life_step:
    push bp
    mov bp, sp
    sub sp, 18
    mov MODE, al
    xor si, si
.row:
    mov bx, si
    dec bx
    and bx, 7
    mov ah, [reg+bx]                ; upper row
    mov al, [reg+si]                ; middle row
    mov MIDDLE, al
    mov bx, si
    inc bx
    and bx, 7
    mov al, [reg+bx]
    mov LOWER, al
    mov OTHER, ah
    xor bx, bx
    mov byte [bp+si-8], 0           ; computed row in transient scratch
    mov MASK, 1
.cell:
    ; Count the eight neighbors, wrapping a single-bit column mask.
    mov cl, MASK
    xor ah, ah                     ; neighbor count
    mov al, OTHER
    test al, cl
    jz .a0
    inc ah
.a0:
    mov ch, cl
    ror ch, 1
    test al, ch
    jz .a1
    inc ah
.a1:
    rol ch, 1
    rol ch, 1
    test al, ch
    jz .a2
    inc ah
.a2:
    mov al, LOWER
    test al, ch
    jz .b0
    inc ah
.b0:
    ror ch, 1
    test al, ch
    jz .b1
    inc ah
.b1:
    ror ch, 1
    test al, ch
    jz .b2
    inc ah
.b2:
    mov al, MIDDLE
    test al, ch
    jz .c0
    inc ah
.c0:
    rol ch, 1
    rol ch, 1
    test al, ch
    jz .rule
    inc ah
.rule:
    cmp MODE, 0
    jne .sparks
    cmp ah, 3
    je .set
    cmp ah, 2
    jne .skip
    test al, cl
    jz .skip
    jmp .set
.sparks:
    cmp ah, 2
    jne .skip
    test al, cl
    jnz .skip
.set:
    or [bp+si-8], cl
.skip:
    shl MASK, 1
    jnz .cell
    inc si
    cmp si, 8
    jb .row
    mov ax, [bp-8]
    mov [reg], ax
    mov ax, [bp-6]
    mov [reg+2], ax
    mov ax, [bp-4]
    mov [reg+4], ax
    mov ax, [bp-2]
    mov [reg+6], ax
    mov sp, bp
    pop bp
    ret


; CPU Tennis. The register bytes carry all mutable game state. The terminal
; owns the cartridge selector and the host timer phase, external to that word.
%define BALLX byte [reg]
%define BALLY byte [reg+1]
%define LEFT byte [reg+2]
%define RIGHT byte [reg+3]
%define SCORE byte [reg+4]           ; opponent : player
%define PACE byte [reg+5]            ; 0..31 fractional position
%define MOTION byte [reg+6]          ; phase (4-5), streak (2-3), down, right
%define MUSIC byte [reg+7]           ; CPU ROM victory counter

tennis_on:
    mov byte [cart], 1
    call tennis_seed
tennis_front:
    call screen
    mov si, tennis_title
    mov di, 160 * 2 + 2 * 27
    call label
    mov si, tennis_help
    mov di, 160 * 16 + 2 * 12
    call label
    mov si, tennis_keys
    mov di, 160 * 17 + 2 * 10
    call label
    call draw_tennis
    mov word [fraction], 0
    mov word [pit_low], 0
    mov ah, 0
    int 1ah
    mov [last_tick], dx
.tennis_loop:
    mov ah, 1
    int 16h
    jz .clock
    xor ax, ax
    int 16h
    call global_key
    cmp al, 13
    je .serve
    cmp al, ' '
    je .serve
    cmp al, 'w'
    je .up
    cmp al, 's'
    je .down
    cmp ah, 48h
    je .up
    cmp ah, 50h
    jne .clock
.down:
    cmp LEFT, 5
    jae .clock
    inc LEFT
    jmp .refresh
.up:
    cmp LEFT, 0
    je .clock
    dec LEFT
    jmp .refresh
.serve:
    test MOTION, 20h
    jnz .restart
    and MOTION, 0efh
    jmp .refresh
.restart:
    call tennis_seed
.refresh:
    call draw_tennis
.clock:
    mov ah, 0
    int 1ah
    mov ax, dx
    sub ax, [last_tick]
    jz .tennis_loop
    mov [last_tick], dx
    cmp ax, 8
    jbe .timed
    mov ax, 8
.timed:
    mov cx, ax
.timer_loop:
    push cx
    ; BIOS reports one tick per 65536 PIT clocks. Count 8 units per
    ; BIOS tick and subtract one PIT second for each simulation tick.
    add word [fraction], 8
    cmp word [fraction], 18
    jb .next_timer
    ; 1,193,182 = 18 * 65536 + 13534, so keep the fractional remainder.
    ja .take
    cmp word [pit_low], 13534
    jb .next_timer
.take:
    sub word [pit_low], 13534
    sbb word [fraction], 18
    call tennis_tick
    jnc .next_timer
    call draw_tennis
.next_timer:
    pop cx
    loop .timer_loop
    jmp .tennis_loop

tennis_seed:
    mov word [reg], 0404h
    mov word [reg+2], 0501h
    mov word [reg+4], 0
    mov word [reg+6], 0013h
    ret

tennis_tick:
    test MOTION, 30h
    jz .moving
    cmp MUSIC, 0
    je .wait
    inc MUSIC
    cmp MUSIC, 10
    jb .wait
    mov MUSIC, 0
.wait:
    clc
    ret
.moving:
    mov al, SCORE
    and al, 15
    add al, 8
    add al, PACE
    mov ah, al
    and al, 31
    mov PACE, al
    cmp ah, 32
    jb .wait

    ; DL, DH are proposed ball Y, X for this clock edge.
    mov dl, BALLY
    cmp dl, 0
    jne .bottom
    or MOTION, 2
.bottom:
    cmp dl, 7
    jne .vertical
    and MOTION, 0fdh
.vertical:
    test MOTION, 2
    jz .rise
    inc dl
    jmp .horizontal
.rise:
    dec dl
.horizontal:
    mov dh, BALLX
    test MOTION, 1
    jz .leftward
    inc dh
    test MOTION, 8                  ; two CPU returns already made
    jnz .committed
    cmp BALLX, 4
    je .track
    cmp BALLX, 6
    jne .crossing
.track:
    mov al, RIGHT
    cmp dl, al
    jb .cpu_up
    add al, 3
    cmp dl, al
    jb .crossing
.cpu_down:
    cmp RIGHT, 5
    jae .crossing
    inc RIGHT
    jmp .crossing
.cpu_up:
    cmp RIGHT, 0
    je .crossing
    dec RIGHT
    jmp .crossing
.committed:
    cmp BALLX, 3
    ja .crossing
    cmp BALLX, 1
    jne .retained
    and MOTION, 0fbh
    cmp BALLY, 4
    jb .cpu_up
    or MOTION, 4
    jmp .cpu_down
.retained:
    test MOTION, 4
    jz .cpu_up
    jmp .cpu_down
.leftward:
    dec dh
    cmp BALLX, 4
    jae .crossing
    cmp RIGHT, 2
    ja .cpu_up
    jb .cpu_down
.crossing:
    cmp dh, 0
    je .left_edge
    cmp dh, 7
    je .right_edge
    mov BALLX, dh
    mov BALLY, dl
.done:
    stc
    ret

.left_edge:
    mov al, LEFT
    jmp .intercept
.right_edge:
    mov al, RIGHT
.intercept:
    mov ah, dl
    sub ah, al
    cmp ah, 3
    jae .miss
    xor MOTION, 1
    cmp ah, 1
    je .aimed
    jb .hit_up
    or MOTION, 2
    jmp .aimed
.hit_up:
    and MOTION, 0fdh
.aimed:
    mov BALLY, dl
    test MOTION, 1
    jnz .done
    test MOTION, 8
    jnz .reset_streak
    add MOTION, 4
    jmp .done
.reset_streak:
    and MOTION, 0f3h
    jmp .done

.miss:
    and MOTION, 1
    or MOTION, 10h
    mov PACE, 0
    mov BALLY, 3
    mov BALLX, 4
    test MOTION, 1
    jz .opponent
    mov BALLX, 3
    inc SCORE
    mov al, SCORE
    and al, 15
    cmp al, 15
    jne .new_down
    and MOTION, 0efh
    or MOTION, 20h
    mov MUSIC, 1
    jmp .new_down
.opponent:
    add SCORE, 16
    mov al, SCORE
    and al, 0f0h
    cmp al, 0f0h
    jne .new_down
    or MOTION, 20h
    mov MUSIC, 1
.new_down:
    mov al, SCORE
    mov cl, 4
    mov ah, al
    shr ah, cl
    xor al, ah
    and al, 1
    shl al, 1
    or MOTION, al
    jmp .done

draw_tennis:
    push bp
    mov bp, sp
    sub sp, 8
    xor ax, ax
    mov [bp-8], ax
    mov [bp-6], ax
    mov [bp-4], ax
    mov [bp-2], ax
    xor ax, ax
    mov al, LEFT
    mov si, ax
    or byte [bp+si-8], 1
    or byte [bp+si-7], 1
    or byte [bp+si-6], 1
    mov al, RIGHT
    mov si, ax
    or byte [bp+si-8], 80h
    or byte [bp+si-7], 80h
    or byte [bp+si-6], 80h
    mov al, BALLY
    mov si, ax
    mov cl, BALLX
    mov al, 1
    shl al, cl
    or [bp+si-8], al

    push ds
    push ss
    pop ds
    lea si, [bp-8]
    call draw_board
    pop ds
    mov sp, bp
    pop bp

    mov si, score_you
    mov di, 160 * 15 + 2 * 25
    call label
    mov al, SCORE
    and al, 15
    call two_digits
    mov si, score_cpu
    call label
    mov al, SCORE
    mov cl, 4
    shr al, cl
    call two_digits
    mov si, playing
    test MOTION, 20h
    jnz .ending
    test MOTION, 10h
    jz .status
    mov si, serving
    jmp .status
.ending:
    test MOTION, 10h
    jnz .loss
    mov si, won
    jmp .status
.loss:
    mov si, lost
.status:
    call label
    mov ax, 0720h                 ; overwrite the null position as a space
    stosw
    ret

two_digits:
    aam
    add ax, 3030h
    xchg al, ah
    mov bl, ah
    mov ah, 07h
    stosw
    mov al, bl
    stosw
    ret

life_title db 'EVERYBIT   /   LIFE',0
tennis_title db 'EVERYBIT   /   TENNIS',0
tennis_help db 'UP/DOWN or W/S  Move        ENTER or SPACE  Serve',0
tennis_keys db 'L Life   T Restart Tennis   H About   Q Quit',0
score_you db 'YOU ',0
score_cpu db '   CPU ',0
serving db '   SERVE      ',0
playing db '   IN PLAY    ',0
won db '   YOU WIN    ',0
lost db '   CPU WINS   ',0
about:
    db `WHAT IS THE ABSOLUTE 64?`,10
    db 10
    db `The Absolute 64 is a tabletop arcade machine that never existed. Its`,10
    db `fictional maker, Torment Nexus, LLC, took the 1990s bit wars literally: in`,10
    db `1996 it sold a 64-bit console with exactly 64 bits of writable memory in the`,10
    db `whole machine.`,10
    db 10
    db `One 64-bit register is the RAM, the video memory and the save file. The`,10
    db `cartridge holds only read-only logic that computes the next eight bytes. The`,10
    db `display is an 8 x 8 grid of red LEDs, one bit per lamp, clocked at 8 Hz.`,10
    db 10
    db `Launch cartridges: Tennis, Growing Snake, Block Drop, Brick Breaker and`,10
    db `Cellular Automaton. $199.99.`,10
    db 10
    db `FROM THE HOLIDAY 1996 CAMPAIGN`,10
    db 10
    db `"64 bits. All 64. All at once."`,10
    db `"Octabyte Surge Processing moves the entire writable memory in one`,10
    db `transfer."`,10
    db `"Has everything. Except a ninth byte."`,10
    db `"Scores as high as fifteen."`,10
    db `"Every bit counts."`,10
    db 10,'Press any key to return.',0
cart db 0
last_tick dw 0
fraction dw 0
pit_low dw 0
life_help db 'ENTER Life   S Sparks   1-5 presets   T Tennis   H About   Q Quit',0
life_names db '1 Block   2 Blinker   3 Glider   4 Beacon   5 R-pentomino',0
presets:
    db 0,0,0,24,24,0,0,0
    db 0,0,0,28,0,0,0,0
    db 0,0,8,16,28,0,0,0
    db 0,0,12,12,48,48,0,0
    db 0,0,24,12,8,0,0,0
reg times 8 db 0
