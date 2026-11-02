/** Integer helpers of counts, sizes and powers of two: each the plain expression. */

/** The groups of `size` that `count` takes, the last one part full: `Math.ceil(count / size)`. */
export const ceilDiv = (count: number, size: number) => Math.ceil(count / size)

/** The workgroups that cover `n` threads of `size` each, one at least. */
export const workgroupCount = (n: number, size: number) => Math.max(1, ceilDiv(n, size))

/** The least multiple of `n > 0` not under `x`: `ceilDiv(x, n) * n`. */
export const alignUp = (x: number, n: number) => ceilDiv(x, n) * n

/** The greatest multiple of `n > 0` not over `x`: `Math.floor(x / n) * n`. */
export const alignDown = (x: number, n: number) => Math.floor(x / n) * n

/** The bits an unsigned 32-bit integer `v` spans, 0 for 0: `32 − clz32(v)`, as the WGSL
 *  `bitLength` (`../wgsl/integer.ts`). */
const bitLength = (v: number) => 32 - Math.clz32(v)

/** Rounded up to `bits` significant bits: the steps a root page allocation and a request buffer
 *  grow by (`growWebgpuRootRegion`, `requestSize.ts`). */
export const roundUpToSignificantBits = (x: number, bits: number) =>
  alignUp(x, 2 ** Math.max(bitLength(x - 1) - bits, 0))

/** The exponent of the least power of two not under the integer `v`, 1 ≤ v ≤ 2^32:
 *  `bitLength(v − 1)`, exact on that whole domain (`v − 1` fits 32 bits). */
const ceilLog2 = (v: number) => bitLength(v - 1)

/** The least power of two not under `v`: 1 for every `v <= 1`, `2 ** ceilLog2(⌈v⌉)` exactly for any
 *  real `v` up to 2^32 — every caller sizes a buffer, a table or a count far below —, NaN for NaN;
 *  past 2^32 it throws rather than wrap. The power is a shift up to 2^30, the int32 range; 2^31 and
 *  2^32 are written out. */
export function nextPow2(v: number) {
  if (v <= 1) return 1
  if (v <= 2 ** 32) {
    const e = ceilLog2(Math.ceil(v))
    return e <= 30 ? 1 << e : e === 31 ? 2 ** 31 : 2 ** 32
  }
  if (v !== v) return NaN
  throw new RangeError(`nextPow2: ${v} is past 2^32`)
}

/** Slots of an open-addressed table that holds `entries` at a load of one half at most: a power
 *  of two, two slots at least. */
export const halfLoadSlots = (entries: number) => nextPow2(2 * Math.max(1, entries))

/** The greatest power of two not over `n`, one at least; `n` is floored. */
export const floorPow2 = (n: number) => 2 ** floorLog2(Math.max(1, Math.floor(n)))

/** The most slots of `slotBytes` bytes each that `bytes` holds, a power of two: 0 when it holds
 *  none, `Infinity` for unbounded bytes. Exact up to 2^64 slots. */
export function slotsWithin(bytes: number, slotBytes: number) {
  const fit = Math.floor(bytes / slotBytes)
  if (!(fit >= 1)) return 0
  if (fit === Infinity) return Infinity
  return fit < 2 ** 32 ? floorPow2(fit) : 2 ** (32 + floorLog2(Math.floor(fit / 2 ** 32)))
}

/** Side of mip level `level` of a texture whose base side is `size`, a non-negative int32: `size`
 *  halved `level` times by integer division, one texel at least; a level past 31 gives one texel. */
export const mipSize = (size: number, level: number) => Math.max(1, size >>> Math.min(level, 31))

/** The exponent of the greatest power of two not over the integer `v`; 0 gives -1. */
export const floorLog2 = (v: number) => bitLength(v) - 1

/** Whether `width` × `height` is an image size: two safe integers of one or more. */
export const isImageSize = (width: number, height: number) =>
  Number.isSafeInteger(width) && Number.isSafeInteger(height) && width >= 1 && height >= 1

/** Whether the int32 `v` is a power of two, 1 included; 0 and negatives are not. */
export const isPow2 = (v: number) => v > 0 && (v & (v - 1)) === 0

/** The 32-bit words that hold `n` bits, `n` a non-negative integer: exact up to 2^53, so a count read
 *  from untrusted data never wraps as `(n + 31) >>> 5` would from 2^32 - 31; no count (NaN) holds none. */
export const bitWords = (n: number) => Math.ceil(n / 32) || 0

/** The greatest common divisor of two non-negative integers, Euclid's: `gcd(0, b)` is `b`, so a
 *  running divisor starts at 0. Exact up to 2^53. */
export function gcd(a: number, b: number) {
  while (b) {
    const rest = a % b
    a = b
    b = rest
  }
  return a
}

/** Sorts `values` ascending in place and moves each distinct value once to the front, returning
 *  their count; a `number[]` is cut to them, a typed array keeps its tail. A `number[]` sorts by
 *  `a - b`, a typed array by its own numeric order. */
export function uniqueSortedInPlace(values: number[] | Int32Array | Uint32Array) {
  if (Array.isArray(values)) values.sort((a, b) => a - b)
  else values.sort()
  let count = 0
  for (let i = 0; i < values.length; i++)
    if (i === 0 || values[i] !== values[i - 1]) values[count++] = values[i]
  if (Array.isArray(values)) values.length = count
  return count
}

/** The twin of the shader's `mixWord` (`../wgsl/sampling.ts`): the 32-bit word hash, every product
 *  wrapped, every shift unsigned. */
export function mixWord(x: number) {
  let h = Math.imul(x, 0x9e3779b1)
  h ^= h >>> 15
  h = Math.imul(h, 0x85ebca77)
  h ^= h >>> 13
  return h >>> 0
}

/** Backward-shift removal in an open-addressed table of `mask + 1` slots: whether the entry at
 *  `next`, whose home slot is `home`, may move into the hole at `hole` — its home is not strictly
 *  between them. */
export const movesIntoHole = (next: number, home: number, hole: number, mask: number) =>
  ((next - home) & mask) >= ((next - hole) & mask)
