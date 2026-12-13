#ifndef DOS_N32_PLATFORM_H
#define DOS_N32_PLATFORM_H

#include <stdint.h>

typedef uint16_t unaligned_u16 __attribute__((aligned(1), may_alias));
typedef int16_t unaligned_s16 __attribute__((aligned(1), may_alias));
typedef uint32_t unaligned_u32 __attribute__((aligned(1), may_alias));

#define LOAD_UNALIGNED(type, operand) \
    (((const struct { type value; } __attribute__((packed, may_alias)) *)&(operand))->value)

unsigned device(unsigned op, unsigned address, unsigned offset, unsigned count);
int next_key(void);
int key_pending(void);
void platform_idle(void);
void platform_poll(void);
void console_init(void);
void terminal_put(unsigned byte);
unsigned terminal_cursor(void);

#endif
