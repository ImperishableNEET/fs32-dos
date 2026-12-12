'use strict';

// Small linked routines in the cartridge's native instruction stream. Registers
// r0..r2 carry arguments. Both routines halt with their result in r0.
const FieldKernels = (() => {
  const code = [], labels = new Map(), fixups = [];
  const op = (opcode, a = 0, b = 0, c = 0) => code.push(opcode, a, b, c);
  const label = name => labels.set(name, code.length / 4);
  const ldi = (reg, value) => op(1, reg, value & 255, (value >>> 8) & 255);
  function branch(name, condition) {
    fixups.push({ at: code.length, name, conditional: condition !== undefined });
    if (condition === undefined) op(11);
    else op(12, condition);
  }

  // Q8.24 represents speeds, frame time, and the resulting speed increment.
  // The game's maximum 10 units/s and 50ms timestep keep all products and
  // signed differences within 32 bits.
  const fraction = 24, unit = 2 ** fraction;
  label('accelerate');
  ldi(3, 31);
  op(3, 4, 1, 0);                     // signed distance to target
  op(8, 5, 4, 3);
  branch('brake', 5);
  ldi(5, 5); ldi(6, fraction); op(7, 5, 5, 6);
  op(3, 5, 0, 5); op(8, 5, 5, 3);    // old speed below 5?
  ldi(6, 40); branch('advance', 5);
  ldi(6, 27);
  label('advance');
  op(15, 7, 2, 6);
  op(3, 5, 4, 7); op(8, 5, 5, 3);
  branch('arrive', 5);
  op(2, 0, 0, 7); op(0);
  label('brake');
  ldi(6, 80); op(15, 7, 2, 6);
  op(3, 4, 0, 1);                    // remaining braking distance in speed units
  op(3, 5, 4, 7); op(8, 5, 5, 3);
  branch('arrive', 5);
  op(3, 0, 0, 7); op(0);
  label('arrive');
  op(5, 0, 1, 1); op(0);             // copy goal

  label('random');
  ldi(3, 16);
  function constant32(reg, n) {
    ldi(reg, n >>> 16); op(7, reg, reg, 3);
    ldi(4, n & 0xffff); op(5, reg, reg, 4);
  }
  constant32(1, 1664525); constant32(2, 1013904223);
  op(15, 0, 0, 1); op(2, 0, 0, 2); op(0);

  for (const { at, name, conditional } of fixups) {
    const target = labels.get(name);
    if (target === undefined || target > 0xffff) throw new Error('Invalid kernel branch ' + name);
    const operand = at + (conditional ? 2 : 1);
    code[operand] = target & 255;
    code[operand + 1] = target >>> 8;
  }
  const accelerateEntry = labels.get('accelerate'), randomEntry = labels.get('random');
  function call(cpu, entry) {
    cpu.pc = entry;
    cpu.halted = false;
    if (cpu.run(40) !== 'halt') throw new Error('Cartridge kernel did not return');
    return cpu.r[0];
  }
  return {
    program: Uint8Array.from(code),
    accelerate(cpu, old, goal, dt) {
      cpu.r[0] = Math.round(old * unit);
      cpu.r[1] = Math.round(goal * unit);
      cpu.r[2] = Math.round(dt * unit);
      const speed = call(cpu, accelerateEntry);
      // Restore exact host endpoints such as guard speed 2.2.
      return speed === cpu.r[1] ? goal : speed / unit;
    },
    random(cpu, seed) {
      cpu.r[0] = seed;
      return call(cpu, randomEntry);
    }
  };
})();
if (typeof module !== 'undefined' && module.exports) module.exports = { FieldKernels };
if (typeof window !== 'undefined') window.FieldKernels = FieldKernels;
