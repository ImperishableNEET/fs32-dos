'use strict';

// Battery memory: the first 384 KiB may hold the SDK dictionary. A guest can
// inspect its actual bytes through the same ports, plus 128 KiB of scratch SRAM.
// Header words are little-endian "FCSV" and UTF-8 payload length, followed by
// JSON [[key,value],...] sorted by key. The final scratch bank is never formatted.
(() => {
 const capacity = 512 * 1024, userOffset = 384 * 1024, magic = 0x56534346;
 const pageSize = 1024, encoder = new TextEncoder(), decoder = new TextDecoder('utf-8', { fatal: true });
 const legacy = ['return-copy-043-basin-v1', 'return-copy-043-free-refresh', 'theseus-picture-format', 'return-copy-043-shore'];

 function pack(bytes) {
  const pages = [];
  for (let base = 0; base < capacity; base += pageSize) {
   let end = base + pageSize;
   while (end > base && bytes[end - 1] === 0) end--;
   if (end !== base) pages.push([base / pageSize, btoa(String.fromCharCode(...bytes.subarray(base, end)))]);
  }
  return JSON.stringify([1, pages]);
 }

 function unpack(text) {
  const [version, pages] = JSON.parse(text);
  if (version !== 1 || !Array.isArray(pages)) throw new Error('Unknown battery image');
  let previous = -1;
  const bytes = new Uint8Array(capacity);
  for (const [page, payload] of pages) {
   if (!Number.isInteger(page) || page <= previous || page >= capacity / pageSize || typeof payload !== 'string' ||
       payload.length > 4 * Math.ceil(pageSize / 3)) throw new Error('Invalid battery page');
   const raw = atob(payload);
   if (!raw.length || raw.length > pageSize) throw new Error('Invalid battery page length');
   const offset = page * pageSize;
   for (let i = 0; i < raw.length; i++) bytes[offset+i] = raw.charCodeAt(i);
   previous = page;
  }
  return bytes;
 }

 function readTable(bytes) {
  const view = new DataView(bytes.buffer), size = view.getUint32(4, true);
  if (view.getUint32(0, true) !== magic || size > userOffset - 8) throw new Error('Invalid save dictionary');
  const entries = JSON.parse(decoder.decode(bytes.subarray(8, 8 + size)));
  if (!Array.isArray(entries) || !entries.every(e => Array.isArray(e) && e.length === 2 &&
    typeof e[0] === 'string' && typeof e[1] === 'string')) throw new Error('Invalid save entry');
  return new Map(entries);
 }

 function writeTable(bytes, entries) {
  const sorted = [...entries].sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0);
  const data = encoder.encode(JSON.stringify(sorted));
  if (data.length > userOffset - 8) throw new DOMException('Field Station battery dictionary is full', 'QuotaExceededError');
  const view = new DataView(bytes.buffer), oldSize = view.getUint32(4, true);
  if (oldSize > data.length && oldSize <= userOffset - 8) bytes.fill(0, 8 + data.length, 8 + oldSize);
  view.setUint32(0, magic, true); view.setUint32(4, data.length, true); bytes.set(data, 8);
 }

 class FieldSave {
  static SIZE = capacity;
  static USER_OFFSET = userOffset;

  constructor(storage = null, name = 'field-station-043') {
   this.storage = storage;
   this.name = name;
   this.seek = 0;
   this.dirty = false;
   this.persisted = false;
   this.snapshot = null;
   this.ram = new Uint8Array(capacity);
   try { this.snapshot = storage?.getItem(name) ?? null; }
   catch { this.storage = null; }
   if (this.snapshot !== null) {
    // Propagate a damaged host image. Silently reformatting it could destroy a save.
    this.ram = unpack(this.snapshot);
    this.persisted = true;
   } else {
    const entries = new Map();
    for (const key of name==='field-station-043'?legacy:[]) {
     try {
      const value = this.storage?.getItem(key);
      if (value != null) entries.set(key, value);
     } catch { this.storage = null; break; }
    }
    writeTable(this.ram, entries);
    // Migrate on first use, retaining every source key on a failed write.
    if (entries.size) {
     try { this.store(this.ram); } catch { this.persisted = false; }
    }
   }
  }

  refresh() {
   if (!this.storage || this.dirty) return;
   let text;
   try { text = this.storage.getItem(this.name); } catch { this.storage = null; this.persisted = false; return; }
   if (text !== null && text !== this.snapshot) {
    this.ram = unpack(text); this.snapshot = text; this.persisted = true;
   }
  }

  store(bytes) {
   if (!this.storage) { this.persisted = false; return false; }
   try {
    if (this.storage.getItem(this.name) !== this.snapshot) throw new Error('Battery image changed in another station');
    const text = pack(bytes);
    this.storage.setItem(this.name, text);
    this.snapshot = text; this.persisted = true;
    return true;
   } catch (e) {
    this.persisted = false;
    if (e.name === 'SecurityError') { this.storage = null; return false; }
    throw e;
   }
  }

  get length() { this.refresh(); return readTable(this.ram).size; }

  key(i) {
   this.refresh();
   return Array.from(readTable(this.ram).keys())[i] ?? null;
  }

  getItem(key) {
   this.refresh();
   return readTable(this.ram).get(String(key)) ?? null;
  }

  change(edit) {
   this.refresh();
   const entries = readTable(this.ram);
   if (!edit(entries)) return;
   const next = this.ram.slice();
   writeTable(next, entries);
   this.store(next);
   this.ram = next; this.dirty = false;
  }

  setItem(key, value) {
   key = String(key); value = String(value);
   this.change(entries => {
    if (entries.get(key) === value) return false;
    entries.set(key, value); return true;
   });
  }

  removeItem(key) {
   this.change(entries => entries.delete(String(key)));
  }

  clear() {
   this.change(entries => {
    if (!entries.size) return false;
    entries.clear(); return true;
   });
  }

  // Snapshot and commit only the recorder's region. A failed write must not
  // leave the shared battery dirty or overwrite another station's history.
  readTales(length) {
   this.refresh();
   return this.ram.slice(userOffset, userOffset + length);
  }

  writeTales(previous, next) {
   this.refresh();
   if (this.dirty || next.length !== previous.length || next.length > capacity - userOffset ||
       previous.some((byte, i) => byte !== this.ram[userOffset + i])) {
    throw new Error('Tale bank changed');
   }
   const image = this.ram.slice();
   image.set(next, userOffset);
   const committed = this.store(image);
   this.ram = image;
   return committed;
  }

  read(offset) {
   if (offset === 0x28) return this.seek;
   if (offset === 0x30) return this.persisted ? 1 : 0;
   if (offset !== 0x2c) return 0;
   let word = 0;
   for (let i = 0; i < 4 && this.seek < capacity; i++) word |= this.ram[this.seek++] << (i * 8);
   return word >>> 0;
  }

  write(offset, word) {
   if (offset === 0x28) {
    this.refresh();
    this.seek = Math.min(word >>> 0, capacity);
   } else if (offset === 0x2c) {
    this.dirty = true;
    for (let i = 0; i < 4 && this.seek < capacity; i++) this.ram[this.seek++] = (word >>> (i * 8)) & 255;
   } else if (offset === 0x30) {
    try { this.store(this.ram); this.dirty = false; } catch { this.persisted = false; }
   }
  }
 }

 if (typeof module !== 'undefined' && module.exports) module.exports = { FieldSave };
 globalThis.FieldSave = FieldSave;
})();
