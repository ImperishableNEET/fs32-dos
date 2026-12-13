#include "libn32.h"
#include "platform.h"

enum {
    PC_RAM_BYTES = 0x10fff0,
    BIOS_ADDRESS = 0xf0100,
    SECTOR_BYTES = 512,
    SECTORS = 2880,
    WRITABLE_SECTORS = 1536
};

extern uint8_t mem[PC_RAM_BYTES];
extern int pc_run(void);
extern const uint8_t floppy_rom[], bios_rom[], bios_end[];

static uint16_t dirty_index[SECTORS];
static uint8_t sector_copy[WRITABLE_SECTORS][SECTOR_BYTES] __attribute__((aligned(4)));
static unsigned dirty_sectors;

static void copy(uint8_t *dest, const uint8_t *source, unsigned count)
{
    while (count--)
        *dest++ = *source++;
}

static unsigned floppy_io(unsigned write, uint8_t *bytes, unsigned offset, unsigned count)
{
    unsigned sector = offset / SECTOR_BYTES;
    unsigned sectors = count / SECTOR_BYTES;
    if (write) {
        unsigned needed = 0;
        for (unsigned i = 0; i < sectors; i++)
            needed += dirty_index[sector + i] == 0;
        if (needed > WRITABLE_SECTORS - dirty_sectors)
            return 0;
    }
    for (unsigned i = 0; i < sectors; i++, sector++, bytes += SECTOR_BYTES) {
        unsigned index = dirty_index[sector];
        if (write) {
            if (!index)
                dirty_index[sector] = index = ++dirty_sectors;
            copy(sector_copy[index - 1], bytes, SECTOR_BYTES);
        } else {
            const uint8_t *source = index ? sector_copy[index - 1] : floppy_rom + sector * SECTOR_BYTES;
            copy(bytes, source, SECTOR_BYTES);
        }
    }
    return count;
}

unsigned device(unsigned op, unsigned address, unsigned offset, unsigned count)
{
    unsigned position = address - (uintptr_t)mem;
    if (op == 1) {
#ifdef N32_TRACE_TTY
        n32_write(N32_DEBUG_CHAR, address);
#endif
        terminal_put(address);
    } else if (op == 2 && position <= PC_RAM_BYTES - 38) {
        // Base the emulated clock on the cartridge's boot date and guest vblanks.
        static const uint32_t base_time[] = {0, 0, 12, 7, 11, 96, 6, 0, 0xffffffff};
        unsigned seconds = n32_vblanks / 60;
        uint8_t *clock = mem + position;
        copy(clock, (const uint8_t *)base_time, sizeof(base_time));
        clock[0] = seconds % 60;
        clock[4] = (seconds / 60) % 60;
        clock[8] = (12 + seconds / 3600) % 24;
        *(unaligned_u16 *)(clock + 36) = (n32_vblanks % 60) * 1000 / 60;
    } else if (op == 5) {
        // 1.193182 MHz PIT divided by 65536, measured against the vblank clock.
        unsigned blanks = n32_vblanks;
        return (blanks / 65536) * 19886 + (blanks % 65536) * 19886 / 65536;
    } else if ((op == 3 || op == 4) && count && (offset | count) % SECTOR_BYTES == 0
               && offset <= SECTORS * SECTOR_BYTES && count <= SECTORS * SECTOR_BYTES - offset
               && position <= PC_RAM_BYTES && count <= PC_RAM_BYTES - position) {
        return floppy_io(op == 4, mem + position, offset, count);
    }
    return 0;
}

void n32_main(void)
{
    copy(mem + BIOS_ADDRESS, bios_rom, bios_end - bios_rom);
    console_init();
    n32_enable_vblank();
    pc_run();
}
