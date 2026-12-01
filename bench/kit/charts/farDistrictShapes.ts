/**
 * THE FAR DISTRICT'S SHAPES (`far-district.ts`): every part of the district is a list of boxes
 * merged into one shape of hand-written vertex lists (`geometry.createBuffer`), so that a façade's
 * relief — hundreds of frames, fins and balusters — is one mesh the run-time cut and the compiler
 * each read whole, as a modelled façade is; its paints, one material per matter, shared by every
 * cell; and the memo that makes each shape once, the first time a cell asks it. Without the vertex
 * lists a part is the plain box of its bounds: the district stands, its relief lost.
 */
import { WORD_RANGE } from '../../../packages/math/src/constants.ts'
import { FNV1A_BASIS, fnv1aStep } from '../../../packages/math/src/scalar/textHash.ts'
import { madeOnce, type ChartEngine, type ChartNode, type Vec3 } from './chart.ts'
import { hypot2 } from '../../../packages/math/src/float/hypot.ts'

/** A box of a merged shape: its centre, its sizes, and a turn about z in radians, a spoke's. */
export interface FarDistrictBox {
  readonly c: Vec3
  readonly s: Vec3
  readonly turn?: number
}

/** A shape the district's parts wear. */
export type FarDistrictShape = ChartNode['geometry']

/** Each face of a box: the axis its normal lies on, and the normal's sign. */
const FACES: readonly (readonly [number, 1 | -1])[] = [
  [0, 1],
  [0, -1],
  [1, 1],
  [1, -1],
  [2, 1],
  [2, -1],
]
/** A face's corners on its two other axes, counter-clockwise seen from outside on the + side. */
const CORNERS: readonly (readonly [number, number])[] = [
  [-1, -1],
  [1, -1],
  [1, 1],
  [-1, 1],
]
/** The corners in the other turn: counter-clockwise seen from outside on the − side. */
const CORNERS_BACK = [...CORNERS].reverse()

/** Writes the 24 corners of `box` from vertex `at` into `positions` and `normals`, and its 36
 *  corner indices from `first` into `indices`. */
function writeBox(
  { c, s, turn = 0 }: FarDistrictBox,
  out: { positions: Float32Array; normals: Float32Array; indices: Uint32Array },
  at: number,
  first: number,
) {
  const cos = Math.cos(turn),
    sin = Math.sin(turn)
  let v = at
  for (const [face, [axis, sign]] of FACES.entries()) {
    const u = (axis + 1) % 3,
      w = (axis + 2) % 3
    const order = sign > 0 ? CORNERS : CORNERS_BACK
    const n = [0, 0, 0]
    n[axis] = sign
    const p = [0, 0, 0]
    p[axis] = (sign * s[axis]!) / 2
    for (const [cu, cw] of order) {
      p[u] = (cu * s[u]!) / 2
      p[w] = (cw * s[w]!) / 2
      const o = v * 3
      out.positions[o] = c[0] + p[0]! * cos - p[1]! * sin
      out.positions[o + 1] = c[1] + p[0]! * sin + p[1]! * cos
      out.positions[o + 2] = c[2] + p[2]!
      out.normals[o] = n[0]! * cos - n[1]! * sin
      out.normals[o + 1] = n[0]! * sin + n[1]! * cos
      out.normals[o + 2] = n[2]!
      v++
    }
    const base = at + face * 4,
      k = first + face * 6
    out.indices[k] = base
    out.indices[k + 1] = base + 1
    out.indices[k + 2] = base + 2
    out.indices[k + 3] = base
    out.indices[k + 4] = base + 2
    out.indices[k + 5] = base + 3
  }
}

/** The plain box of the bounds of `boxes`: a part where no vertex list can be written. */
function hullOf(geometry: ChartEngine['geometry'], boxes: readonly FarDistrictBox[]) {
  const low = [Infinity, Infinity, Infinity],
    high = [-Infinity, -Infinity, -Infinity]
  for (const { c, s, turn } of boxes) {
    // A turned box reaches its half diagonal in x and y.
    const reach = turn ? hypot2(s[0], s[1]) / 2 : 0
    for (let a = 0; a < 3; a++) {
      const half = a < 2 && turn ? reach : s[a]! / 2
      low[a] = Math.min(low[a]!, c[a]! - half)
      high[a] = Math.max(high[a]!, c[a]! + half)
    }
  }
  return geometry
    .box(high[0]! - low[0]!, high[1]! - low[1]!, high[2]! - low[2]!)
    .translate((low[0]! + high[0]!) / 2, (low[1]! + high[1]!) / 2, (low[2]! + high[2]!) / 2)
}

/** `boxes` merged into one shape of hand-written vertex lists, or the plain box of their bounds
 *  where `engine` hands none (`hullOf`). */
function farDistrictMerge(
  { geometry, buffer }: Pick<ChartEngine, 'geometry' | 'buffer'>,
  boxes: readonly FarDistrictBox[],
): FarDistrictShape {
  if (!buffer) return hullOf(geometry, boxes)
  const out = {
    positions: new Float32Array(boxes.length * 72),
    normals: new Float32Array(boxes.length * 72),
    indices: new Uint32Array(boxes.length * 36),
  }
  for (const [k, box] of boxes.entries()) writeBox(box, out, k * 24, k * 36)
  return geometry.createBuffer({
    position: buffer.float32(out.positions, 3),
    normal: buffer.float32(out.normals, 3),
    index: buffer.uint32(out.indices),
  })
}

/** The matters of the district, sRGB: each one material every cell shares. A proxy must keep each
 *  one's look — the matte, the metal, the glass, the light given off — not their average. */
const PAINTS = {
  ground: { color: '#8a8a86', roughness: 0.95 },
  groundAlt: { color: '#77777a', roughness: 0.95 },
  asphalt: { color: '#2c2d30', roughness: 0.9 },
  white: { color: '#ebe8e2', roughness: 0.8 },
  black: { color: '#111111', roughness: 0.85 },
  yellow: { color: '#f2c400', roughness: 0.7 },
  concrete: { color: '#b3aea4', roughness: 0.9 },
  shell: { color: '#d6d0c4', roughness: 0.85 },
  metal: { color: '#c9ccd1', metalness: 1, roughness: 0.25 },
  glass: { color: '#1d3247', metalness: 0.1, roughness: 0.04 },
  water: { color: '#0e1a22', metalness: 0, roughness: 0.02 },
  bark: { color: '#4a3826', roughness: 0.9 },
  leaf: { color: '#3f6b2a', roughness: 0.7, side: 'double' },
  lamp: { color: '#000000', emissive: '#fff1d0', emissiveIntensity: 30 },
  room: { color: '#000000', emissive: '#ffd9a0', emissiveIntensity: 12 },
  sign: { color: '#000000', emissive: '#29d8ff', emissiveIntensity: 20 },
  bright: { color: '#ff5a00', roughness: 0.6 },
} as const

/** A matter of the district (`PAINTS`). */
export type FarDistrictPaint = keyof typeof PAINTS

/** The district's materials, each made once at its first ask; a cell's strong colour by its hex. */
export function farDistrictPaints({ material }: Pick<ChartEngine, 'material'>) {
  const once = madeOnce<ReturnType<typeof material.meshStandard>>()
  return {
    of: (paint: FarDistrictPaint) => once(paint, () => material.meshStandard({ ...PAINTS[paint] })),
    colour: (hex: string) =>
      once(hex, () => material.meshStandard({ color: hex, roughness: 0.75 })),
  }
}

/** The district's paints (`farDistrictPaints`). */
export type FarDistrictPaints = ReturnType<typeof farDistrictPaints>

/** Each shape made once, by its key, the first time a part asks it. */
export function farDistrictShapes(engine: Pick<ChartEngine, 'geometry' | 'buffer'>) {
  const once = madeOnce<FarDistrictShape>()
  return (key: string, boxes: () => readonly FarDistrictBox[]) =>
    once(key, () => farDistrictMerge(engine, boxes()))
}

/** The district's shapes (`farDistrictShapes`). */
export type FarDistrictShapes = ReturnType<typeof farDistrictShapes>

/** A whole number from `seed`, the same at every call: the district's scatter, never random. */
export function farDistrictHash(...seed: number[]) {
  let h = FNV1A_BASIS
  for (const n of seed) h = fnv1aStep(fnv1aStep(h, n & 0xffff), n >>> 16)
  h ^= h >>> 13
  return (Math.imul(h, 0x5bd1e995) ^ (h >>> 15)) >>> 0
}

/** A number in [0, 1) from `seed` (`farDistrictHash`). */
export const farDistrictUnit = (...seed: number[]) => farDistrictHash(...seed) / WORD_RANGE
