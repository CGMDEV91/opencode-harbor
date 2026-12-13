import { describe, expect, it } from 'vitest'
import { qrMatrix, qrPath, qrVersion } from '../services/qr'

const URL = 'https://opencodeharbor.dev/#connect=' + 'aB3_-xY9'.repeat(5) + 'abc'
const text = (m: boolean[][]) => m.map((r) => r.map((d) => (d ? '1' : '0')).join('')).join('')
const hash = (s: string) => { let h = 5381; for (const c of s) h = ((h * 33) ^ c.charCodeAt(0)) >>> 0; return h }

describe('QR generator', () => {
  it('picks the smallest version that holds the bytes', () => {
    expect(qrVersion(1, 'M')).toBe(1)
    expect(qrVersion(14, 'M')).toBe(1)
    expect(qrVersion(15, 'M')).toBe(2)
    expect(qrVersion(URL.length, 'M')).toBe(5)
    expect(qrVersion(214, 'M')).toBeNull()
  })

  it('draws the three finder patterns, the timing lines and the dark module', () => {
    const m = qrMatrix(URL)
    const n = m.length
    expect(n).toBe(5 * 4 + 17)
    for (const [x, y] of [[0, 0], [n - 7, 0], [0, n - 7]]) {
      for (let i = 0; i < 7; i++) for (let j = 0; j < 7; j++) {
        const edge = Math.max(Math.abs(i - 3), Math.abs(j - 3))
        expect(m[y + j][x + i]).toBe(edge !== 2)
      }
    }
    for (let i = 8; i < n - 8; i++) { expect(m[6][i]).toBe(i % 2 === 0); expect(m[i][6]).toBe(i % 2 === 0) }
    expect(m[n - 8][8]).toBe(true)
  })

  it('is the same code every time, and a different one for another text', () => {
    expect(text(qrMatrix(URL))).toBe(text(qrMatrix(URL)))
    expect(text(qrMatrix(URL))).not.toBe(text(qrMatrix(URL.replace('abc', 'abd'))))
  })

  it('keeps a fingerprint of a known code (read back with an independent decoder when it was written)', () => {
    expect(hash(text(qrMatrix(URL)))).toBe(FINGERPRINT)
  })

  it('too long for versions 1 to 10 is refused', () => {
    expect(() => qrMatrix('x'.repeat(300))).toThrow(/Too long/)
  })

  it('the SVG path has one square per dark module inside a quiet zone of 4', () => {
    const m = qrMatrix('hi')
    const { d, size } = qrPath(m)
    expect(size).toBe(m.length + 8)
    expect(d.split('z').length - 1).toBe(m.flat().filter(Boolean).length)
  })
})
const FINGERPRINT = 1432888949
