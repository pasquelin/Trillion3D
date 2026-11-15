// What a ghost proof reads of its images (#1598). At rest, the pixels a moved world's image differs on
// from a fresh world's — by more than two worlds nothing moved differ by in that region, its floor
// —, by region (`wake.ts`),
// and the mover's signature (`GhostDressed.signature`) found in the wake past the brightest the room
// holds. In motion, that signature against a reference of the same instant in each band of pixels
// the mover left 1, 2, 4 and 8 images before, against the same measure in the room off the sweep.
import type { Vec3 } from '../../../bench/kit/charts/chart.ts'
import { channelDifference } from '../../kit/device/differingPixels.ts'
import { AGES, MOVER, RIM, ROOM, WAKE } from './wake.ts'

/** The bands of a moving image: the pixels the mover left 1, 2, 3 to 4 and 5 to 8 images before. */
export const BANDS = [1, 2, 4, 8] as const
export type BandAge = (typeof BANDS)[number]

/** The pixels of a band, how many carry more of the signature than any pixel of the room
 *  (`over`), and their mean excess, in display levels. */
export type Band = { pixels: number; over: number; mean: number }
/** The room's own excess: its pixels, its largest and its mean, in display levels. */
export type Floor = { pixels: number; max: number; mean: number }

/** The signature of each pixel of `live` over `reference`, display levels: how much more of the
 *  mover's measure (`dot(rgb, signature)`) the live image holds there. */
export function excess(live: Uint8Array, reference: Uint8Array, signature: Vec3) {
  const out = new Float32Array(live.length / 4)
  for (let p = 0, i = 0; p < out.length; p++, i += 4)
    out[p] =
      (live[i]! - reference[i]!) * signature[0] +
      (live[i + 1]! - reference[i + 1]!) * signature[1] +
      (live[i + 2]! - reference[i + 2]!) * signature[2]
  return out
}

/** Whether the mover's signature shows: the image at rest against an image of the mover elsewhere,
 *  the pixels the rest boxes cover and the others do not (`carrier`) — the mover, the tint, the
 *  shadow or the reflection where it rests — that hold more of the signature than any pixel of the
 *  room (off `around`, both places and their edges) differs by. A chart whose mover leaves no
 *  signature above that could never show a trail. */
export function signatureShown(
  rest: Uint8Array,
  elsewhere: Uint8Array,
  signature: Vec3,
  carrier: Uint8Array,
  around: Uint8Array,
) {
  const values = excess(rest, elsewhere, signature)
  const { max: roomMax } = floorOf(values, (p) => !around[p])
  let carried = 0
  for (let p = 0; p < values.length; p++) if (carrier[p] && values[p]! > roomMax) carried++
  return { carried, roomMax }
}

/** The room's excess over the pixels `room` keeps (`Floor`). */
function floorOf(values: Float32Array, room: (p: number) => boolean): Floor {
  let pixels = 0,
    sum = 0,
    max = 0
  for (let p = 0; p < values.length; p++) {
    if (!room(p)) continue
    pixels++
    sum += values[p]!
    max = Math.max(max, values[p]!)
  }
  return { pixels, max, mean: pixels ? sum / pixels : 0 }
}

/** The band of each age: 1 the images 1, 2 the image 2, 4 the images 3 and 4, 8 the images 5 to
 *  8; none for 0 (covered now) or past `AGES`. */
const bandOf = (age: number): BandAge | null =>
  age === 0 || age > AGES ? null : age === 1 ? 1 : age === 2 ? 2 : age <= 4 ? 4 : 8

/** A moving image's bands (`Band`) and the room's floor: `ages` each pixel's (`wake.ts`), `near`
 *  the pixels at the moving silhouette's edges, `swept` the screen the motion has swept so far,
 *  grown by its edges — the room is the rest. */
export function bandsOf(
  values: Float32Array,
  ages: Uint8Array,
  near: Uint8Array,
  swept: Uint8Array,
) {
  const floor = floorOf(values, (p) => !swept[p])
  const bands = Object.fromEntries(
    BANDS.map((age) => [age, { pixels: 0, over: 0, mean: 0 }]),
  ) as Record<BandAge, Band>
  for (let p = 0; p < values.length; p++) {
    const age = bandOf(ages[p]!)
    if (age === null || near[p]) continue
    const band = bands[age]
    band.pixels++
    band.mean += values[p]!
    if (values[p]! > floor.max) band.over++
  }
  for (const band of Object.values(bands)) band.mean = band.pixels ? band.mean / band.pixels : 0
  return { bands, floor }
}

/** The pixels of the wake (`regions`, `restRegions`) whose excess passes the room's largest. */
export function wakeOver(values: Float32Array, regions: Uint8Array) {
  const { max } = floorOf(values, (p) => regions[p] === ROOM)
  let over = 0
  for (let p = 0; p < values.length; p++) if (regions[p] === WAKE && values[p]! > max) over++
  return over
}

/** A count or a level for each region at rest (`restRegions`). */
export type ByRegion = { room: number; wake: number; mover: number; rim: number }
const NAMES = { [ROOM]: 'room', [WAKE]: 'wake', [MOVER]: 'mover', [RIM]: 'rim' } as const
const regionOf = (regions: Uint8Array, p: number) => NAMES[regions[p] as keyof typeof NAMES]

/** The largest channel difference of `image` from `other` in each region of `regions`: what two
 *  worlds nothing moved differ by there — a high-contrast edge, the mover's own, differs more
 *  than a flat wall between two histories of one view. */
export function floorsByRegion(image: Uint8Array, other: Uint8Array, regions: Uint8Array) {
  const floors: ByRegion = { room: 0, wake: 0, mover: 0, rim: 0 }
  for (let p = 0; p < regions.length; p++) {
    const name = regionOf(regions, p)
    floors[name] = Math.max(floors[name], channelDifference(image, other, 4 * p))
  }
  return floors
}

/** The pixels of each region of `regions` on which `image` differs from `reference` by more than
 *  that region's `floors` in a channel. */
export function differingByRegion(
  image: Uint8Array,
  reference: Uint8Array,
  regions: Uint8Array,
  floors: ByRegion,
) {
  const counts: ByRegion = { room: 0, wake: 0, mover: 0, rim: 0 }
  for (let p = 0; p < regions.length; p++) {
    const name = regionOf(regions, p)
    if (channelDifference(image, reference, 4 * p) > floors[name]) counts[name]++
  }
  return counts
}

/** `|live − reference|` eight times over, opaque: the difference image a failing proof writes. */
export function differenceImage(live: Uint8Array, reference: Uint8Array) {
  const out = new Uint8Array(live.length)
  for (let i = 0; i < live.length; i++)
    out[i] = (i & 3) === 3 ? 255 : Math.min(255, 8 * Math.abs(live[i]! - reference[i]!))
  return out
}
