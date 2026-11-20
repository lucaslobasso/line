// Generates the Line icons with no dependencies: supersampled shapes -> RGBA -> PNG by hand.
//   shells/tizen/icon.png            512x512, rounded square (Tizen + the Windows .ico)
//   public/icons/icon-192.png        PWA
//   public/icons/icon-512.png        PWA
//   public/icons/maskable-512.png    PWA, full bleed with the glyph inside the safe zone
// Usage: node shells/tizen/make-icon.mjs
import { deflateSync } from 'node:zlib'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const SS = 4 // supersampling per axis
const ACCENT = [0x6e, 0xa8, 0xff]
const BG_TOP = [0x10, 0x11, 0x14]
const BG_BOTTOM = [0x1c, 0x20, 0x2b]
const lerp = (a, b, t) => a + (b - a) * t

function inRoundRectU(x, y, x0, y0, x1, y1, r) {
  if (x < x0 || x > x1 || y < y0 || y > y1) return false
  const cx = x < x0 + r ? x0 + r : x > x1 - r ? x1 - r : x
  const cy = y < y0 + r ? y0 + r : y > y1 - r ? y1 - r : y
  return (x - cx) ** 2 + (y - cy) ** 2 <= r * r
}

// Glyph in a 0..1 box: three text lines of decreasing length (a page of "lines").
function inGlyph(u, v) {
  if (inRoundRectU(u, v, 0.18, 0.2, 0.82, 0.3, 0.05)) return true
  if (inRoundRectU(u, v, 0.18, 0.45, 0.82, 0.55, 0.05)) return true
  if (inRoundRectU(u, v, 0.18, 0.7, 0.55, 0.8, 0.05)) return true
  return false
}

function render(size, maskable) {
  const raw = Buffer.alloc(size * (size * 4 + 1))
  const margin = maskable ? 0 : size * (16 / 512)
  const radius = maskable ? 0 : size * (104 / 512)
  // Maskable: glyph inside the central 56% (the safe zone is 80%). Normal: central 62%.
  const gs = size * (maskable ? 0.56 : 0.62)
  const g0 = (size - gs) / 2
  for (let py = 0; py < size; py++) {
    const rowStart = py * (size * 4 + 1)
    for (let px = 0; px < size; px++) {
      let bg = 0
      let fg = 0
      for (let sy = 0; sy < SS; sy++) {
        for (let sx = 0; sx < SS; sx++) {
          const x = px + (sx + 0.5) / SS
          const y = py + (sy + 0.5) / SS
          if (maskable || inRoundRectU(x, y, margin, margin, size - margin, size - margin, radius)) {
            bg++
            if (inGlyph((x - g0) / gs, (y - g0) / gs)) fg++
          }
        }
      }
      const n = SS * SS
      const f = bg ? fg / bg : 0
      const t = py / (size - 1)
      const o = rowStart + 1 + px * 4
      for (let k = 0; k < 3; k++) raw[o + k] = Math.round(lerp(lerp(BG_TOP[k], BG_BOTTOM[k], t), ACCENT[k], f))
      raw[o + 3] = Math.round((bg / n) * 255)
    }
  }
  return png(size, raw)
}

const crcTable = new Uint32Array(256)
for (let n = 0; n < 256; n++) {
  let c = n
  for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1
  crcTable[n] = c >>> 0
}
function crc32(buf) {
  let c = 0xffffffff
  for (const b of buf) c = crcTable[(c ^ b) & 0xff] ^ (c >>> 8)
  return (c ^ 0xffffffff) >>> 0
}
function chunk(type, data) {
  const len = Buffer.alloc(4)
  len.writeUInt32BE(data.length)
  const td = Buffer.concat([Buffer.from(type, 'ascii'), data])
  const crc = Buffer.alloc(4)
  crc.writeUInt32BE(crc32(td))
  return Buffer.concat([len, td, crc])
}
function png(size, raw) {
  const ihdr = Buffer.alloc(13)
  ihdr.writeUInt32BE(size, 0)
  ihdr.writeUInt32BE(size, 4)
  ihdr[8] = 8 // bit depth
  ihdr[9] = 6 // RGBA
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', ihdr),
    chunk('IDAT', deflateSync(raw, { level: 9 })),
    chunk('IEND', Buffer.alloc(0)),
  ])
}

const here = dirname(fileURLToPath(import.meta.url))
const pub = join(here, '..', '..', 'public', 'icons')
mkdirSync(pub, { recursive: true })
const jobs = [
  [join(here, 'icon.png'), 512, false],
  [join(pub, 'icon-192.png'), 192, false],
  [join(pub, 'icon-512.png'), 512, false],
  [join(pub, 'maskable-512.png'), 512, true],
]
for (const [file, size, maskable] of jobs) {
  const buf = render(size, maskable)
  writeFileSync(file, buf)
  console.log(`Wrote ${file} (${buf.length} bytes)`)
}
