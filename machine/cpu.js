'use strict';

// Field machine instructions and branch targets occupy four bytes each.
// Data addresses count bytes. A load or store transfers one little-endian word.
class FieldCPU {
  constructor(program, bus = {}) {
    if (!(program instanceof Uint8Array) || !program.length || program.length % 4 !== 0) {
      throw new TypeError('FieldCPU needs a nonempty Uint8Array of whole four-byte instructions');
    }
    this.program = program;
    this.bus = bus;
    this.r = new Uint32Array(16);
    this.ram = new Uint8Array(2 * 1024 * 1024);
    this.data = new DataView(this.ram.buffer);
    this.pc = 0;
    this.halted = false;
  }

  fault(message, pc) {
    throw new Error('FieldCPU instruction ' + pc + ': ' + message);
  }

  register(index, pc) {
    if (index >= this.r.length) this.fault('invalid register ' + index, pc);
    return index;
  }

  branch(target, pc) {
    if (target >= this.program.length / 4) this.fault('branch outside program to ' + target, pc);
    this.pc = target;
  }

  transfer(store, address, dest, pc) {
    if (address >= 0xffff0000) {
      const operation = store ? 'write' : 'read';
      if (typeof this.bus[operation] !== 'function') this.fault('missing MMIO ' + operation + ' handler', pc);
      if (store) this.bus.write(address, this.r[dest]);
      else this.r[dest] = this.bus.read(address);
      return;
    }
    if (address > this.ram.length - 4) this.fault('unmapped word at 0x' + address.toString(16), pc);
    if (store) this.data.setUint32(address, this.r[dest], true);
    else this.r[dest] = this.data.getUint32(address, true);
  }

  // WAIT consumes its own instruction. The scheduler resumes at the following
  // instruction on vblank. Budget exhaustion also preserves all machine state.
  run(budget) {
    if (!Number.isSafeInteger(budget) || budget < 0) throw new RangeError('Invalid FieldCPU instruction budget');
    if (this.halted) return 'halt';
    const rom = this.program, r = this.r;
    for (let used = 0; used < budget; used++) {
      const pc = this.pc, at = pc * 4;
      if (!Number.isSafeInteger(pc) || pc < 0 || at >= rom.length) this.fault('fetch outside program', pc);
      const op = rom[at], a = rom[at + 1], b = rom[at + 2], c = rom[at + 3];
      const imm16 = b | (c << 8);
      this.pc++;
      if (op >= 2 && op <= 8 || op === 15) {
        this.register(a, pc); this.register(b, pc); this.register(c, pc);
      }
      switch (op) {
        case 0: this.halted = true; return 'halt';
        case 1: r[this.register(a, pc)] = imm16; break;
        case 2: r[a] = r[b] + r[c]; break;
        case 3: r[a] = r[b] - r[c]; break;
        case 4: r[a] = r[b] & r[c]; break;
        case 5: r[a] = r[b] | r[c]; break;
        case 6: r[a] = r[b] ^ r[c]; break;
        case 7: r[a] = r[b] << (r[c] & 31); break;
        case 8: r[a] = r[b] >>> (r[c] & 31); break;
        case 9:
        case 10: {
          this.register(a, pc);
          const address = (r[this.register(b, pc)] + ((c << 24) >> 24)) >>> 0;
          this.transfer(op === 10, address, a, pc);
          break;
        }
        case 11: this.branch(a | (b << 8) | (c << 16), pc); break;
        case 12: if (r[this.register(a, pc)] !== 0) this.branch(imm16, pc); break;
        case 13: return 'wait';
        case 14:
          if (typeof this.bus.service !== 'function') this.fault('missing SYS handler for service ' + a, pc);
          this.bus.service(a, this);
          break;
        case 15: r[a] = Math.imul(r[b], r[c]); break;
        default: this.fault('unknown opcode ' + op, pc);
      }
    }
    return 'budget';
  }
}
if (typeof module !== 'undefined' && module.exports) module.exports = { FieldCPU };
if (typeof window !== 'undefined') window.FieldCPU = FieldCPU;
