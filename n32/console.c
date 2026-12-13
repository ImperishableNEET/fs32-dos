#include "libn32.h"
#include "platform.h"

enum {
    SCREEN_COLS = 80,
    DOS_ROWS = 25,
    SCREEN_ROWS = 30,
    SCREEN_WIDTH = 320,
    TEXT_ADDRESS = 0xb8000,
    PAD = 0x108,
    VIDEO_MODE = 0x120,
    CLUT_INDEX = 0x124,
    CLUT_COLOR = 0x128,
    SCANOUT_SHEET = 0x180
};

extern uint8_t mem[];
extern uint16_t terminal_cells[DOS_ROWS * SCREEN_COLS];

// Five 3-pixel scanlines, one octal digit per line.
static const uint16_t glyphs[128] = {
    ['A'] = 025755, ['B'] = 065656, ['C'] = 034443, ['D'] = 065556, ['E'] = 074647,
    ['F'] = 074644, ['G'] = 034557, ['H'] = 055755, ['I'] = 072227, ['J'] = 011153,
    ['K'] = 055655, ['L'] = 044447, ['M'] = 057755, ['N'] = 057775, ['O'] = 025552,
    ['P'] = 065644, ['Q'] = 025573, ['R'] = 065655, ['S'] = 034216, ['T'] = 072222,
    ['U'] = 055557, ['V'] = 055552, ['W'] = 055775, ['X'] = 055255, ['Y'] = 055222,
    ['Z'] = 071247,
    ['0'] = 075557, ['1'] = 026227, ['2'] = 061247, ['3'] = 061316, ['4'] = 055711,
    ['5'] = 074616, ['6'] = 034656, ['7'] = 071222, ['8'] = 075757, ['9'] = 035313,
    ['.'] = 000002, [','] = 000024, [':'] = 002020, [';'] = 002024, ['-'] = 00700,
    ['_'] = 000007, ['='] = 007070, ['+'] = 002720, ['>'] = 042124, ['<'] = 012421,
    ['/'] = 011244, ['\\'] = 044211, ['!'] = 022202, ['?'] = 061202, ['*'] = 052720,
    ['('] = 012221, [')'] = 042224, ['['] = 032223, [']'] = 062226,
    ['%'] = 051245, ['|'] = 022222, ['"'] = 055000, ['\''] = 022000,
    ['#'] = 057575, ['$'] = 037636, ['&'] = 025257, ['@'] = 027543,
};

static const char key_grid[][12] = {
    "QWERTYUIOP-",
    "ASDFGHJKL.=",
    "ZXCVBNM >\\:",
    "1234567890/"
};

static const uint32_t cga[] = {
    0x000000, 0x0000aa, 0x00aa00, 0x00aaaa, 0xaa0000, 0xaa00aa, 0xaa5500, 0xaaaaaa,
    0x555555, 0x5555ff, 0x55ff55, 0x55ffff, 0xff5555, 0xff55ff, 0xffff55, 0xffffff
};

static uint16_t drawn[DOS_ROWS * SCREEN_COLS];
static unsigned selected_row, selected_column, last_pad, pending_key;
static uint32_t last_blank = UINT32_MAX;
static unsigned footer_dirty = 1;

static unsigned glyph_row(unsigned ch, unsigned row)
{
    if (ch >= 'a' && ch <= 'z')
        ch -= 'a' - 'A';
    if (ch < 128)
        return row >= 1 && row <= 5 ? ((glyphs[ch] >> ((5 - row) * 3)) & 7) << 1 : 0;
    switch (ch) {
    case 0xdb: return 15;
    case 0xdc: return row >= 4 ? 15 : 0;
    case 0xdf: return row < 4 ? 15 : 0;
    case 0xdd: return 12;
    case 0xde: return 3;
    case 0xb3: case 0xba: return 4;
    case 0xc4: case 0xcd: return row == 3 ? 15 : 0;
    case 0xda: case 0xc9: return row == 3 ? 7 : row > 3 ? 4 : 0;
    case 0xbf: case 0xbb: return row == 3 ? 12 : row > 3 ? 4 : 0;
    case 0xc0: case 0xc8: return row == 3 ? 7 : row < 3 ? 4 : 0;
    case 0xd9: case 0xbc: return row == 3 ? 12 : row < 3 ? 4 : 0;
    default: return 0;
    }
}

static void draw_cell(unsigned x, unsigned y, unsigned ch, unsigned color)
{
    volatile uint32_t *pixel = (volatile uint32_t *)(uintptr_t)0x1f050000
        + y * 8 * (SCREEN_WIDTH / 4) + x;
    unsigned ink = color & 15;
    unsigned paper = (color >> 4) & 7;
    uint32_t background = paper * 0x01010101u;
    for (unsigned row = 0; row < 8; row++, pixel += SCREEN_WIDTH / 4) {
        unsigned bits = glyph_row(ch, row);
        uint32_t mask = ((bits & 8) ? 0x000000ffu : 0) | ((bits & 4) ? 0x0000ff00u : 0)
            | ((bits & 2) ? 0x00ff0000u : 0) | ((bits & 1) ? 0xff000000u : 0);
        *pixel = (ink * 0x01010101u & mask) | (background & ~mask);
    }
}

static void draw_footer(void)
{
    for (unsigned row = 0; row < 4; row++) {
        for (unsigned col = 0; col < 11; col++) {
            unsigned key = key_grid[row][col];
            draw_cell(col * 2, DOS_ROWS + row, key == ' ' ? '_' : key,
                      row == selected_row && col == selected_column ? 0x7f : 0x0b);
        }
    }
    const char *help = "ARROWS MOVE  E TYPE  SPACE  F BACKSPACE  ENTER";
    for (unsigned i = 0; help[i]; i++)
        draw_cell(i, SCREEN_ROWS - 1, help[i], 0x07);
}

static void read_pad(void)
{
    unsigned pad = n32_read(PAD);
    unsigned pressed = pad & ~last_pad;
    last_pad = pad;
    if (pressed & 15) {
        selected_row = (selected_row + 4 + !!(pressed & 2) - !!(pressed & 1)) % 4;
        selected_column = (selected_column + 11 + !!(pressed & 8) - !!(pressed & 4)) % 11;
        footer_dirty = 1;
    }
    if (!pending_key) {
        if (pressed & 16) pending_key = key_grid[selected_row][selected_column];
        if (pressed & 32) pending_key = ' ';
        if (pressed & 64) pending_key = '\b';
        if (pressed & 128) pending_key = '\r';
    }
}

void console_init(void)
{
    n32_write(VIDEO_MODE, 3);
    for (unsigned i = 0; i < sizeof(cga) / sizeof(cga[0]); i++) {
        n32_write(CLUT_INDEX, i);
        n32_write(CLUT_COLOR, cga[i]);
    }
    n32_write(SCANOUT_SHEET, 0);
}

void platform_poll(void)
{
    uint32_t blank = n32_vblanks;
    if (blank == last_blank || n32_read(N32_FRAME_CYCLE) > 360000)
        return;
    last_blank = blank;
    read_pad();
    n32_write(N32_FRAME_DEADLINE, 1);
    if (footer_dirty) {
        draw_footer();
        footer_dirty = 0;
    }
    const unaligned_u16 *cga_cells = (const unaligned_u16 *)(mem + TEXT_ADDRESS);
    unsigned cga_active = 0;
    for (unsigned i = 0; i < DOS_ROWS * SCREEN_COLS; i++) {
        if ((cga_cells[i] & 255) > ' ') {
            cga_active = 1;
            break;
        }
    }
    unsigned cursor = cga_active ? DOS_ROWS * SCREEN_COLS : terminal_cursor();
    for (unsigned y = 0; y < DOS_ROWS; y++) {
        if (n32_read(N32_FRAME_CYCLE) > 450000)
            break;
        for (unsigned x = 0; x < SCREEN_COLS; x++) {
            unsigned i = y * SCREEN_COLS + x;
            unsigned cell = cga_active ? cga_cells[i] : terminal_cells[i];
            if (i == cursor && blank % 60 < 30)
                cell = (cell & 0x7f00) | '_';
            if (drawn[i] != cell) {
                draw_cell(x, y, cell & 255, cell >> 8);
                drawn[i] = cell;
            }
        }
    }
    n32_write(N32_FRAME_COMPLETE, 1);
}

int key_pending(void)
{
    return pending_key != 0;
}

int next_key(void)
{
    if (!pending_key)
        return 0;
    mem[0x4a6] = pending_key;
    pending_key = 0;
    return 1;
}

void platform_idle(void)
{
    platform_poll();
    if (!key_pending())
        n32_wait_irq();
    platform_poll();
}
