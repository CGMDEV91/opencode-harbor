/** A QR code generator with no dependencies: byte mode, versions 1 to 10 (up to 213 bytes at level M), levels L M Q H.
 *  Follows ISO/IEC 18004. While writing it, the codes it makes (all four levels, several blocks, version 7 and up, UTF-8)
 *  were read back with the jsQR decoder; tests/qr.test.ts keeps the structure and a fingerprint of one code. */

export type Ecc = 'L' | 'M' | 'Q' | 'H'

const ECC_INDEX: Record<Ecc, number> = { L: 0, M: 1, Q: 2, H: 3 }
const ECC_FORMAT_BITS: Record<Ecc, number> = { L: 1, M: 0, Q: 3, H: 2 }
// Per level (L M Q H), for versions 1 to 10.
const ECC_PER_BLOCK = [
  [7, 10, 15, 20, 26, 18, 20, 24, 30, 18],
  [10, 16, 26, 18, 24, 16, 18, 22, 22, 26],
  [13, 22, 18, 26, 18, 24, 18, 22, 20, 24],
  [17, 28, 22, 16, 22, 28, 26, 26, 24, 28],
]
const BLOCKS = [
  [1, 1, 1, 1, 1, 2, 2, 2, 2, 4],
  [1, 1, 1, 2, 2, 4, 4, 4, 5, 5],
  [1, 1, 2, 2, 4, 4, 6, 6, 8, 8],
  [1, 1, 2, 4, 4, 4, 5, 6, 8, 8],
]
export const MAX_VERSION = 10

const bit = (x: number, i: number) => ((x >>> i) & 1) !== 0

/** Data modules of a version: everything but the function patterns (finders, timing, alignment, format, version). */
function rawModules(ver: number) {
  let result = (16 * ver + 128) * ver + 64
  if (ver >= 2) {
    const n = Math.floor(ver / 7) + 2
    result -= (25 * n - 10) * n - 55
    if (ver >= 7) result -= 36
  }
  return result
}

const dataCodewords = (ver: number, ecc: Ecc) =>
  Math.floor(rawModules(ver) / 8) - ECC_PER_BLOCK[ECC_INDEX[ecc]][ver - 1] * BLOCKS[ECC_INDEX[ecc]][ver - 1]

/** The smallest version that holds `length` bytes at this level, or null when it does not fit in versions 1 to 10. */
export function qrVersion(length: number, ecc: Ecc): number | null {
  for (let ver = 1; ver <= MAX_VERSION; ver++) {
    if (4 + (ver < 10 ? 8 : 16) + 8 * length <= dataCodewords(ver, ecc) * 8) return ver
  }
  return null
}

function gfMultiply(x: number, y: number) {
  let z = 0
  for (let i = 7; i >= 0; i--) {
    z = (z << 1) ^ ((z >>> 7) * 0x11d)
    z ^= ((y >>> i) & 1) * x
  }
  return z
}

function divisor(degree: number) {
  const result = new Array<number>(degree).fill(0)
  result[degree - 1] = 1
  let root = 1
  for (let i = 0; i < degree; i++) {
    for (let j = 0; j < degree; j++) {
      result[j] = gfMultiply(result[j], root)
      if (j + 1 < degree) result[j] ^= result[j + 1]
    }
    root = gfMultiply(root, 0x02)
  }
  return result
}

function remainder(data: number[], div: number[]) {
  const result = new Array<number>(div.length).fill(0)
  for (const b of data) {
    const factor = b ^ (result.shift() as number)
    result.push(0)
    div.forEach((coef, i) => { result[i] ^= gfMultiply(coef, factor) })
  }
  return result
}

function alignmentPositions(ver: number) {
  if (ver === 1) return []
  const n = Math.floor(ver / 7) + 2
  const size = ver * 4 + 17
  const step = Math.ceil((ver * 4 + 4) / (n * 2 - 2)) * 2
  const result = [6]
  for (let pos = size - 7; result.length < n; pos -= step) result.splice(1, 0, pos)
  return result
}

/** The data and its error correction: split in blocks, each with its own correction, then interleaved. */
function codewords(data: number[], ver: number, ecc: Ecc) {
  const e = ECC_INDEX[ecc]
  const blocks = BLOCKS[e][ver - 1]
  const eccLen = ECC_PER_BLOCK[e][ver - 1]
  const raw = Math.floor(rawModules(ver) / 8)
  const shortBlocks = blocks - (raw % blocks)
  const shortLen = Math.floor(raw / blocks)
  const div = divisor(eccLen)
  const parts: { data: number[]; ecc: number[] }[] = []
  for (let i = 0, k = 0; i < blocks; i++) {
    const d = data.slice(k, k + shortLen - eccLen + (i < shortBlocks ? 0 : 1))
    k += d.length
    parts.push({ data: d, ecc: remainder(d, div) })
  }
  const out: number[] = []
  for (let i = 0; i < parts[blocks - 1].data.length; i++) for (const p of parts) if (i < p.data.length) out.push(p.data[i])
  for (let i = 0; i < eccLen; i++) for (const p of parts) out.push(p.ecc[i])
  return out
}

function maskApplies(mask: number, x: number, y: number) {
  switch (mask) {
    case 0: return (x + y) % 2 === 0
    case 1: return y % 2 === 0
    case 2: return x % 3 === 0
    case 3: return (x + y) % 3 === 0
    case 4: return (Math.floor(x / 3) + Math.floor(y / 2)) % 2 === 0
    case 5: return ((x * y) % 2) + ((x * y) % 3) === 0
    case 6: return ((((x * y) % 2) + ((x * y) % 3)) % 2) === 0
    default: return ((((x + y) % 2) + ((x * y) % 3)) % 2) === 0
  }
}

/** The four penalty rules of the standard: the mask with the lowest total is the easiest to read. */
function penalty(m: boolean[][]) {
  const n = m.length
  let total = 0
  const lines = [...m, ...m.map((_, x) => m.map((row) => row[x]))]   // rows, then columns
  for (const line of lines) {
    let run = 1
    for (let i = 1; i <= n; i++) {
      if (i < n && line[i] === line[i - 1]) run++
      else { if (run >= 5) total += 3 + run - 5; run = 1 }
    }
    const text = line.map((v) => (v ? '1' : '0')).join('')
    for (let i = 0; i + 11 <= n; i++) { const w = text.slice(i, i + 11); if (w === '10111010000' || w === '00001011101') total += 40 }
  }
  for (let y = 0; y < n - 1; y++) for (let x = 0; x < n - 1; x++) if (m[y][x] === m[y][x + 1] && m[y][x] === m[y + 1][x] && m[y][x] === m[y + 1][x + 1]) total += 3
  const dark = m.reduce((s, row) => s + row.filter(Boolean).length, 0)
  total += (Math.ceil(Math.abs(dark * 20 - n * n * 10) / (n * n)) - 1) * 10
  return total
}

/** The modules of the code (true: dark), row by row, with no quiet zone. `mask` forces one of the 8 masks (tests). */
export function qrMatrix(text: string, { ecc = 'M', mask, version }: { ecc?: Ecc; mask?: number; version?: number } = {}): boolean[][] {
  const bytes = [...new TextEncoder().encode(text)]
  const ver = version ?? qrVersion(bytes.length, ecc)
  if (!ver || ver < 1 || ver > MAX_VERSION || 4 + (ver < 10 ? 8 : 16) + 8 * bytes.length > dataCodewords(ver, ecc) * 8) {
    throw new Error(`Too long for a QR code here (${bytes.length} bytes)`)
  }
  // The message: byte mode, its length, the bytes, a terminator and padding up to the capacity.
  const bits: number[] = []
  const put = (value: number, count: number) => { for (let i = count - 1; i >= 0; i--) bits.push((value >>> i) & 1) }
  put(0b0100, 4)
  put(bytes.length, ver < 10 ? 8 : 16)
  bytes.forEach((b) => put(b, 8))
  const capacity = dataCodewords(ver, ecc) * 8
  put(0, Math.min(4, capacity - bits.length))
  put(0, (8 - (bits.length % 8)) % 8)
  const data: number[] = []
  for (let i = 0; i < bits.length; i += 8) data.push(parseInt(bits.slice(i, i + 8).join(''), 2))
  for (let pad = 0xec; data.length < capacity / 8; pad ^= 0xec ^ 0x11) data.push(pad)
  const all = codewords(data, ver, ecc)

  const size = ver * 4 + 17
  const modules = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))
  const fixed = Array.from({ length: size }, () => new Array<boolean>(size).fill(false))
  const set = (x: number, y: number, dark: boolean) => { modules[y][x] = dark; fixed[y][x] = true }

  for (let i = 0; i < size; i++) { set(6, i, i % 2 === 0); set(i, 6, i % 2 === 0) }   // timing
  for (const [cx, cy] of [[3, 3], [size - 4, 3], [3, size - 4]]) {   // finders with their separators
    for (let dy = -4; dy <= 4; dy++) for (let dx = -4; dx <= 4; dx++) {
      const x = cx + dx; const y = cy + dy; const dist = Math.max(Math.abs(dx), Math.abs(dy))
      if (x >= 0 && x < size && y >= 0 && y < size) set(x, y, dist !== 2 && dist !== 4)
    }
  }
  const align = alignmentPositions(ver)
  align.forEach((ax, i) => align.forEach((ay, j) => {
    if ((i === 0 && j === 0) || (i === 0 && j === align.length - 1) || (i === align.length - 1 && j === 0)) return
    for (let dy = -2; dy <= 2; dy++) for (let dx = -2; dx <= 2; dx++) set(ax + dx, ay + dy, Math.max(Math.abs(dx), Math.abs(dy)) !== 1)
  }))

  const drawFormat = (m: number) => {
    const d = (ECC_FORMAT_BITS[ecc] << 3) | m
    let rem = d
    for (let i = 0; i < 10; i++) rem = (rem << 1) ^ ((rem >>> 9) * 0x537)
    const f = ((d << 10) | rem) ^ 0x5412
    for (let i = 0; i <= 5; i++) set(8, i, bit(f, i))
    set(8, 7, bit(f, 6)); set(8, 8, bit(f, 7)); set(7, 8, bit(f, 8))
    for (let i = 9; i < 15; i++) set(14 - i, 8, bit(f, i))
    for (let i = 0; i < 8; i++) set(size - 1 - i, 8, bit(f, i))
    for (let i = 8; i < 15; i++) set(8, size - 15 + i, bit(f, i))
    set(8, size - 8, true)
  }
  drawFormat(0)   // reserves the format area before the data goes in
  if (ver >= 7) {
    let rem = ver
    for (let i = 0; i < 12; i++) rem = (rem << 1) ^ ((rem >>> 11) * 0x1f25)
    const v = (ver << 12) | rem
    for (let i = 0; i < 18; i++) {
      const a = size - 11 + (i % 3); const b = Math.floor(i / 3)
      set(a, b, bit(v, i)); set(b, a, bit(v, i))
    }
  }

  // The data, in the zigzag of two-column strips from the bottom right.
  let k = 0
  for (let right = size - 1; right >= 1; right -= 2) {
    if (right === 6) right = 5
    for (let vert = 0; vert < size; vert++) {
      for (let j = 0; j < 2; j++) {
        const x = right - j
        const y = ((right + 1) & 2) === 0 ? size - 1 - vert : vert
        if (!fixed[y][x] && k < all.length * 8) { modules[y][x] = bit(all[k >>> 3], 7 - (k & 7)); k++ }
      }
    }
  }

  const masked = (m: number) => modules.map((row, y) => row.map((v, x) => (fixed[y][x] ? v : v !== maskApplies(m, x, y))))
  let best = mask
  if (best === undefined) {
    let low = Infinity
    for (let m = 0; m < 8; m++) {
      drawFormat(m)
      const p = penalty(masked(m))
      if (p < low) { low = p; best = m }
    }
  }
  drawFormat(best as number)
  return masked(best as number)
}

/** The code as an SVG path (one square per dark module) inside a quiet zone of 4 modules, as the standard asks. */
export function qrPath(matrix: boolean[][], quiet = 4) {
  let d = ''
  matrix.forEach((row, y) => row.forEach((dark, x) => { if (dark) d += `M${x + quiet} ${y + quiet}h1v1h-1z` }))
  return { d, size: matrix.length + quiet * 2 }
}
