// The visible law's identifiers as colours (#1618). Each object wears its identifier as a vertex
// colour: its three base-6 digits, each a level evenly spaced in LINEAR light (0, 0.2 … 1). The
// engine multiplies the white of an unlit material by it and, with no display curve, shows it either
// encoded for the display (`srgb`: the levels 0, 124, 170, 203, 231, 255) or as it is (`linear`: 0,
// 51 … 255) — whichever transfer its output takes, the two tables keep their levels apart, so the
// image's own first frame says which one it is (`play.ts`). A pixel names an object where every
// channel lies within a level's reach — under half the gap to the next one. A colour between two
// levels names none, but a blend can land on a third level — half of digit 0 and half of digit 2 is
// digit 1 —, so a pixel blended from two neighbours may name a third object: the view the law reads
// blends none (no antialiasing, no glow, at the display's resolution: `stage.ts`), and the judge
// counts an object's pixels only in its own footprint (`judge.ts`). Pure.
import type { Vec3 } from './scene.ts'
import { minOf } from '../../../../packages/math/src/sequence/lists.ts'

/** The digits of an identifier, and the objects they name: 6³ − 1 (0 is the background). */
const LEVELS = 6
export const MOST_OBJECTS = LEVELS ** 3 - 1

/** How the engine's output carries a linear colour to the 8-bit image: encoded with the sRGB curve
 *  for the display, or as it is. */
export const TRANSFERS = ['srgb', 'linear'] as const
export type Transfer = (typeof TRANSFERS)[number]

/** The sRGB curve of a linear value in [0, 1]. */
export const srgbEncode = (v: number) =>
  v <= 0.0031308 ? 12.92 * v : 1.055 * v ** (1 / 2.4) - 0.055

/** The 8-bit level each digit shows at, per transfer, and how far a channel may stray from one:
 *  0.45 of the narrowest gap between two. */
const TABLES = Object.fromEntries(
  TRANSFERS.map((transfer) => {
    const levels = Array.from({ length: LEVELS }, (_, d) => {
      const v = d / (LEVELS - 1)
      return 255 * (transfer === 'srgb' ? srgbEncode(v) : v)
    })
    const gap = minOf(levels.slice(1).map((level, d) => level - levels[d]))
    return [transfer, { levels, reach: 0.45 * gap }]
  }),
) as Record<Transfer, { levels: number[]; reach: number }>

/** The digits of identifier `id`, lowest first. */
function digitsOf(id: number) {
  if (!Number.isInteger(id) || id < 1 || id > MOST_OBJECTS)
    throw new Error(`VISIBLE_LAW: no colour for object ${id}`)
  return [id % LEVELS, Math.floor(id / LEVELS) % LEVELS, Math.floor(id / LEVELS ** 2)]
}

/** The linear vertex colour of identifier `id`. */
export const idLinear = (id: number) => digitsOf(id).map((d) => d / (LEVELS - 1)) as Vec3

/** The 8-bit colour identifier `id` shows at through `transfer`, unrounded. */
export const idColor = (id: number, transfer: Transfer = 'srgb') =>
  digitsOf(id).map((d) => TABLES[transfer].levels[d]) as Vec3

/** The identifier an 8-bit pixel shows through `transfer`, or 0 where a channel lies within no
 *  level's reach. */
export function idOf(r: number, g: number, b: number, transfer: Transfer = 'srgb') {
  const { levels, reach } = TABLES[transfer]
  let id = 0
  for (const [k, value] of [r, g, b].entries()) {
    let digit = -1
    for (let d = 0; d < LEVELS; d++) if (Math.abs(value - levels[d]) <= reach) digit = d
    if (digit < 0) return 0
    id += digit * LEVELS ** k
  }
  return id
}

/** The colour a dump shows identifier `id` in (`dump.ts`): its own through sRGB, black for none. */
export const dumpColor = (id: number): Vec3 =>
  id ? (idColor(id).map(Math.round) as Vec3) : [0, 0, 0]
