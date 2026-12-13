#include "platform.h"

enum {
    COLS = 80,
    ROWS = 25,
    TEXT_STATE,
    ESCAPE_STATE,
    CSI_STATE
};

uint16_t terminal_cells[ROWS * COLS];
static unsigned column, row, top, bottom = ROWS - 1;
static unsigned visible = 1, wrap;
static unsigned state = TEXT_STATE, private_mode, index;
static unsigned args[4];
static unsigned color = 7;

static unsigned min(unsigned a, unsigned b)
{
    return a < b ? a : b;
}

static void erase(unsigned start, unsigned end)
{
    for (unsigned i = start; i < end; i++)
        terminal_cells[i] = color << 8 | ' ';
}

static void scroll(unsigned first, unsigned last, unsigned count, unsigned down)
{
    if (first > last)
        return;
    unsigned start = first * COLS, end = (last + 1) * COLS;
    unsigned distance = min(count, last - first + 1) * COLS;
    if (down) {
        for (unsigned i = end; i > start + distance; i--)
            terminal_cells[i - 1] = terminal_cells[i - 1 - distance];
        erase(start, start + distance);
    } else {
        for (unsigned i = start; i + distance < end; i++)
            terminal_cells[i] = terminal_cells[i + distance];
        erase(end - distance, end);
    }
}

static void linefeed(void)
{
    if (row == bottom)
        scroll(top, bottom, 1, 0);
    else
        row = min(row + 1, ROWS - 1);
}

static void format(void)
{
    static const uint8_t ansi_to_cga[] = {0, 4, 2, 6, 1, 5, 3, 7};
    for (unsigned i = 0; i <= index; i++) {
        unsigned value = args[i];
        if (!value) color = 7;
        else if (value == 1) color |= 8;
        else if (value == 22) color &= ~8u;
        else if (value >= 30 && value <= 37) color = (color & ~7u) | ansi_to_cga[value - 30];
        else if (value >= 40 && value <= 47) color = (color & 15) | (ansi_to_cga[value - 40] << 4);
    }
}

static void csi(unsigned command)
{
    unsigned distance = args[0] ? args[0] : 1;
    unsigned cell = row * COLS + column;
    if (private_mode) {
        if (args[0] == 25 && (command == 'h' || command == 'l'))
            visible = command == 'h';
        return;
    }
    if (command != 'm')
        wrap = 0;
    switch (command) {
    case 'm': format(); break;
    case 'A': row -= min(row, distance); break;
    case 'B': row = min(row + distance, ROWS - 1); break;
    case 'C': column = min(column + distance, COLS - 1); break;
    case 'D': column -= min(column, distance); break;
    case 'H': case 'f':
        row = min(distance - 1, ROWS - 1);
        column = min(args[1] ? args[1] - 1 : 0, COLS - 1);
        break;
    case 'J':
        if (args[0] == 0) erase(cell, ROWS * COLS);
        if (args[0] == 1) erase(0, cell + 1);
        if (args[0] == 2) erase(0, ROWS * COLS);
        break;
    case 'K':
        if (args[0] == 0) erase(cell, (row + 1) * COLS);
        if (args[0] == 1) erase(row * COLS, cell + 1);
        if (args[0] == 2) erase(row * COLS, (row + 1) * COLS);
        break;
    case 'r':
        top = min(distance - 1, ROWS - 1);
        bottom = min(args[1] ? args[1] - 1 : ROWS - 1, ROWS - 1);
        row = column = 0;
        break;
    case 'S': scroll(top, bottom, distance, 0); break;
    case 'T': scroll(top, bottom, distance, 1); break;
    case 'M': if (row >= top) scroll(row, bottom, distance, 0); break;
    case 'L': if (row >= top) scroll(row, bottom, distance, 1); break;
    }
}

void terminal_put(unsigned byte)
{
    if (byte == 27) {
        state = ESCAPE_STATE;
        return;
    }
    if (state == ESCAPE_STATE) {
        state = byte == '[' ? CSI_STATE : TEXT_STATE;
        private_mode = index = 0;
        for (unsigned i = 0; i < sizeof(args) / sizeof(args[0]); i++)
            args[i] = 0;
        return;
    }
    if (state == CSI_STATE) {
        if (byte == '?') private_mode = 1;
        else if (byte == ';') index = min(index + 1, 3);
        else if (byte >= '0' && byte <= '9') args[index] = min(999, args[index] * 10 + byte - '0');
        else {
            csi(byte);
            state = TEXT_STATE;
        }
        return;
    }
    if (byte == '\r') {
        column = wrap = 0;
    } else if (byte == '\n') {
        wrap = 0;
        linefeed();
    } else if (byte == '\b') {
        if (!wrap && column) column--;
        wrap = 0;
    } else if (byte == '\t') {
        column = min((column | 7) + 1, COLS - 1);
        wrap = 0;
    } else if (byte >= ' ') {
        if (wrap) {
            column = wrap = 0;
            linefeed();
        }
        terminal_cells[row * COLS + column] = color << 8 | byte;
        if (column == COLS - 1) wrap = 1;
        else column++;
    }
}

unsigned terminal_cursor(void)
{
    return visible ? row * COLS + column : ROWS * COLS;
}
