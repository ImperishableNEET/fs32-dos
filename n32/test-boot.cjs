'use strict';

const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const sdk = path.resolve(process.env.N32_STATION || path.join(__dirname, '../../field-station-32'), 'machine');
const { N32Machine, N32_FRAME_CYCLES } = require(path.join(sdk, 'n32-machine.js'));
const { N32Video } = require(path.join(sdk, 'n32-video.js'));
const context = { createImageData: (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }), putImageData() {} };
const canvas = { hidden: true, hasAttribute: () => false, getContext: () => context,
  ownerDocument: { createElement: () => ({ getContext: () => context }) } };
const devices = new N32Video(canvas);
const cart = fs.readFileSync(process.argv[2] || path.join(__dirname, 'local/FS32-FreeDOS-trace.n32'));
let tty = '';
let peak = 0;
let total = 0;
const machine = new N32Machine({ monitor: fs.readFileSync(path.join(sdk, 'monitor.rom')),
  cart, devices, onDebug: c => { tty += c; }, onFault: fault => assert.fail(JSON.stringify(fault)) });
assert.equal(machine.header.flags, 0);
assert.equal(machine.devLink, undefined);
assert.equal(N32_FRAME_CYCLES, 564480);
function advance(count = 1) {
  for (let i = 0; i < count; i++) {
    machine.runFrame();
    const { activeCycles, idleCycles } = machine.lastFrame;
    assert.equal(activeCycles + idleCycles, N32_FRAME_CYCLES);
    total += activeCycles;
    peak = Math.max(peak, activeCycles);
    assert.equal(machine.cpu.cop0[13] & 0x7c, 0, 'Guest exception at vblank ' + machine.frame);
  }
}
function until(predicate, frames, description) {
  for (let i = 0; i < frames && !predicate(); i++) advance();
  assert(predicate(), description + '\n' + tty.slice(-1500));
}
const prompt = /A:\\>/;
until(() => prompt.test(tty), Number(process.env.N32_BOOT_FRAMES || 6000), 'Expected FreeCOM prompt');
const bootBlank = machine.frame;
assert.match(tty, /FreeDOS kernel 2043/);
assert.match(tty, /FreeCom version 0\.85a/i);
assert.match(tty, /Type EVERYBIT/);
advance();
assert.equal(devices.indexedHeight, 240);
const scanout = devices.sheets[0];
assert(scanout.subarray(0, 320 * 200).filter(value => value === 7 || value === 15).length > 100,
  'Missing DOS text pixels');
assert(scanout.subarray(320 * 200).includes(11), 'Missing keyboard pixels');

if (!process.env.N32_BOOT_ONLY) {
  function tap(key) {
    assert(devices.setKey(key, true));
    advance(2);
    devices.setKey(key, false);
    advance(2);
  }
  const keyboard = ['QWERTYUIOP-', 'ASDFGHJKL.=', 'ZXCVBNM >\\:', '1234567890/'];
  let row = 0;
  let col = 0;
  function type(text) {
    for (const character of text) {
      const targetRow = keyboard.findIndex(keys => keys.includes(character));
      assert(targetRow >= 0, 'Key missing from guest keyboard: ' + character);
      const targetCol = keyboard[targetRow].indexOf(character);
      while (row !== targetRow) {
        const direction = (targetRow - row + 4) % 4 <= 2 ? 1 : -1;
        tap(direction === 1 ? 'ArrowDown' : 'ArrowUp');
        row = (row + direction + 4) % 4;
      }
      while (col !== targetCol) {
        const direction = (targetCol - col + 11) % 11 <= 5 ? 1 : -1;
        tap(direction === 1 ? 'ArrowRight' : 'ArrowLeft');
        col = (col + direction + 11) % 11;
      }
      tap('e');
    }
  }
  function command(text, expected) {
    const start = tty.length;
    const initialBlank = machine.frame;
    type(text);
    tap('Enter');
    const submitted = machine.frame;
    until(() => prompt.test(tty.slice(start)), 1600, 'Expected a fresh prompt after ' + text);
    const plainOutput = tty.slice(start).replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
    assert.match(plainOutput, expected);
    console.log({ command: text, inputBlanks: submitted - initialBlank,
      resultBlanks: machine.frame - submitted });
  }
  command('VER', /FreeCom version 0\.85a/i);
  if (process.env.N32_WRITE_TEST) {
    command('DIR', /EVERYBIT\s+COM/i);
    command('ECHO VERIFIED>PROBE.TXT', /A:\\>/);
    command('TYPE PROBE.TXT', /\r?\nVERIFIED\r?\n/);
  }

  if (process.env.N32_EVERYBIT_TEST) {
    const board = () => Buffer.concat(Array.from({length: 64}, (_, y) =>
      Buffer.from(scanout.subarray((48 + y) * 320 + 128, (48 + y) * 320 + 192))));
    type('EVERYBIT');
    tap('Enter');
    until(() => board().includes(12), 1600, 'Expected red Life LEDs from EVERYBIT');
    const first = board();
    tap('Enter');
    until(() => !board().equals(first), 60, 'Expected one Life generation');
    const offset = tty.length;
    type('Q');
    until(() => prompt.test(tty.slice(offset)), 1600, 'Expected DOS prompt after leaving EVERYBIT');
  }

}

assert.equal(machine.overruns, 0);
if (process.env.N32_CAPTURE) {
  const pixels = devices.image.data;
  const rgb = Buffer.alloc(pixels.length / 4 * 3);
  for (let i = 0, at = 0; i < pixels.length; i += 4) {
    rgb[at++] = pixels[i];
    rgb[at++] = pixels[i + 1];
    rgb[at++] = pixels[i + 2];
  }
  fs.writeFileSync(process.env.N32_CAPTURE, Buffer.concat([Buffer.from('P6\n320 240\n255\n'), rgb]));
}
console.log({bootBlank, totalBlanks: machine.frame, peakCycles: peak, averageCycles: total / machine.frame});
console.log(tty.slice(-1500));
