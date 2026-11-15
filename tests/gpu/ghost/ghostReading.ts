// What a ghost proof reads of its images (#1598): a moved world's against its twin's, the same chart
// walking the same motion on the same sequences, its mover's mark hidden till the stop
// (`ghostPlay.ts`). Everything but what the past keeps of the mark is drawn alike in both: the
// difference is the trail, held to what the pass under test may still hold (`ghostPasses.ts`),
// in display levels (`levelsHeld`). In motion and after the stop, a pixel the mover left: its
// signature over the twin's (`GhostDressed.signature`); once the pass's forgetting images have
// passed, every pixel, every channel, by region (`wake.ts`).
import type { Vec3 } from '../../../bench/kit/charts/chart.ts'
import { locateDiffering } from '../../kit/device/differingPixels.ts'
import { MOVER, NEVER, RIM, ROOM, WAKE, type CoverAges } from './wake.ts'

/** The display's levels over its range: a capture's channel is a byte. */
const LEVELS = 255

/** The levels a channel may differ by between two images where one history holds the share `share`
 *  of a change of the whole range that the other does not: the share of the range, rounded up — 0
 *  where it holds none, the two images then alike to the bit. */
export const levelsHeld = (share: number) => Math.ceil(share * LEVELS)

/** The largest signature (`dot(rgb, signature)`) a pixel shows over another whose channels differ
 *  by `levels` at most. */
export const signatureBound = (signature: Vec3, levels: number) =>
  levels * (Math.abs(signature[0]) + Math.abs(signature[1]) + Math.abs(signature[2]))

/** The signature of each pixel of `live` over `twin`, display levels: how much more of the mover's
 *  measure (`dot(rgb, signature)`) the live image holds there. */
export function excess(live: Uint8Array, twin: Uint8Array, signature: Vec3) {
  const out = new Float32Array(live.length / 4)
  for (let p = 0, i = 0; p < out.length; p++, i += 4)
    out[p] =
      (live[i]! - twin[i]!) * signature[0] +
      (live[i + 1]! - twin[i + 1]!) * signature[1] +
      (live[i + 2]! - twin[i + 2]!) * signature[2]
  return out
}

/** The pixels `shown` holds more of the signature than `hidden` on — two fresh worlds at rest on one
 *  sequence, the mover's mark shown and hidden —, among those `carrier` covers: a chart whose mark
 *  shows nowhere could never show a trail. */
export function signatureShown(
  shown: Uint8Array,
  hidden: Uint8Array,
  signature: Vec3,
  carrier: Uint8Array,
) {
  const values = excess(shown, hidden, signature)
  let carried = 0
  for (let p = 0; p < values.length; p++) if (carrier[p] && values[p]! > 0) carried++
  return { carried }
}

/** The pixels the mover left — covered once, not now, off the edges `near` holds — at image `j`, and
 *  how many of each age carry more of the signature than `bound(age)` allows, by age. */
export function leftOver(
  values: Float32Array,
  ages: CoverAges,
  j: number,
  near: Uint8Array,
  bound: (age: number) => number,
) {
  let left = 0
  const over: Record<number, number> = {}
  for (let p = 0; p < values.length; p++) {
    const age = ages.age(p, j)
    if (age === NEVER || age === 0 || near[p]) continue
    left++
    if (values[p]! > bound(age)) over[age] = (over[age] ?? 0) + 1
  }
  return { left, over }
}

/** A count for each region at rest (`restRegions`). */
export type ByRegion = { room: number; wake: number; mover: number; rim: number }
const NAMES = { [ROOM]: 'room', [WAKE]: 'wake', [MOVER]: 'mover', [RIM]: 'rim' } as const

/** The pixels of each region of `regions` on which `live` differs from `twin` by more than `levels`
 *  in a channel, and the box they lie in, rows from the bottom (`locateDiffering`; none where none
 *  does). */
export function apartByRegion(
  live: Uint8Array,
  twin: Uint8Array,
  regions: Uint8Array,
  width: number,
  levels: number,
) {
  const counts: ByRegion = { room: 0, wake: 0, mover: 0, rim: 0 }
  const box = locateDiffering(live, twin, width, levels, (i) => {
    counts[NAMES[regions[i / 4] as keyof typeof NAMES]]++
  })
  return { counts, box }
}

/** `|live − twin|` eight times over, opaque: the difference image a failing proof writes. */
export function differenceImage(live: Uint8Array, twin: Uint8Array) {
  const out = new Uint8Array(live.length)
  for (let i = 0; i < live.length; i++)
    out[i] = (i & 3) === 3 ? 255 : Math.min(255, 8 * Math.abs(live[i]! - twin[i]!))
  return out
}
