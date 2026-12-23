// The basins a view's light pattern is laid in: the water it shows nearest, the meshes of its level that touch, and the
// pixels they may cover. Kept in place: an image makes nothing.
import { boxPointDistance } from '../../../../../math/src/geometry/boxDistance.ts'
import { multiplyMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../../../math/src/matrix/matrix4Inverse.ts'
import { clipPixelX, clipPixelY } from '../../../../../math/src/projection/clip.ts'
import { transformPointRow } from '../../../../../math/src/vector/vector.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import type { WaterSurface } from '../../../../../sdk-core/src/fluids/waterSurface.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'
import { keptRank, type Ripples } from '../ripples/ripplePlan.ts'
import { carriedBy, sameWater, waterNodeOf, type WaterItem } from '../waterWaves.ts'
import { CAUSTIC_FEET } from './layout.ts'

/** What the image gives the plan. */
export interface CausticView {
  readonly items: readonly WaterItem[]
  readonly cam: Pick<EngineCamera, 'eye' | 'view' | 'viewRelative' | 'perspective'>
  /** The projection the depth was drawn with. */
  readonly projection: Float64Array
  /** The way the sun's light travels, unit. */
  readonly sun: ArrayLike<number>
  /** The image's size, pixels. */
  readonly width: number
  readonly height: number
  /** Metres of water past which the pattern has faded out (`thinWaterCausticsDepth`). */
  readonly fadeDepth: number
  /** The fine ripples the water shows (`thinWaterRipples`), none where it shows none. */
  readonly ripples?: Ripples
}

/** The scene to the clip space of the view being planned. */
const toClip = new Float64Array(16)

/** The union of the boxes of the meshes the waves carry, down to the pattern's end; its way back to the scene; the pixels it may cover. */
export const box = new Float64Array(6),
  toScene = new Float64Array(16),
  rect = new Uint32Array(4)

/** What carries a drawn item, none for one that lies still, which bends no light. */
function wavesOf(item: WaterItem, ripples: Ripples | undefined) {
  const waves = carriedBy(item)
  return waves && (waves.crest > 0 || ripples) ? waves : undefined
}

/** `from`'s box from the rest surface down `depth` metres, into `box`. */
function waterBox(from: ArrayLike<number>, level: number, depth: number) {
  for (let k = 0; k < 6; k++) box[k] = from[k]!
  box[1] = level - depth
  box[4] = level
}

/** The pixels `box` may cover, into `rect` (first column and row, one past the last); none where it is out of the
 *  view. A box that reaches behind the camera may cover any. */
export function causticRect({ cam: { eye }, width, height }: CausticView) {
  let x0 = Infinity,
    y0 = Infinity,
    x1 = -Infinity,
    y1 = -Infinity,
    behind = 0
  for (let corner = 0; corner < 8; corner++) {
    const x = box[corner & 1 ? 3 : 0]! - eye[0]!,
      y = box[corner & 2 ? 4 : 1]! - eye[1]!,
      z = box[corner & 4 ? 5 : 2]! - eye[2]!
    const w = transformPointRow(toClip, 3, x, y, z)
    if (w <= 1e-6) {
      behind++
      continue
    }
    const px = clipPixelX(transformPointRow(toClip, 0, x, y, z), w, width),
      py = clipPixelY(transformPointRow(toClip, 1, x, y, z), w, height)
    x0 = Math.min(x0, px)
    x1 = Math.max(x1, px)
    y0 = Math.min(y0, py)
    y1 = Math.max(y1, py)
  }
  if (behind === 8) return false
  if (behind) {
    x0 = y0 = 0
    x1 = width
    y1 = height
  }
  rect[0] = clamp(Math.floor(x0), 0, width)
  rect[1] = clamp(Math.floor(y0), 0, height)
  rect[2] = clamp(Math.ceil(x1), 0, width)
  rect[3] = clamp(Math.ceil(y1), 0, height)
  return rect[2] > rect[0] && rect[3] > rect[1]
}

/** The camera's matrices with the eye at the origin: a floor far from the world's origin keeps its millimetres. */
export function writeMatrices({ cam, projection }: CausticView) {
  multiplyMatrix4(toClip, projection, cam.viewRelative)
  invertMatrix4(toScene, toClip)
}

/** The nearest item of the view whose water it shows, none where it shows none. */
export function nearestWater(view: CausticView) {
  const { items, cam, fadeDepth } = view
  let nearest = Infinity,
    water: WaterItem | undefined
  for (let k = 0; k < items.length; k++) {
    const found = wavesOf(items[k]!, view.ripples)
    if (!found) continue
    waterBox(items[k]!.bounds!, found.level, fadeDepth)
    const away = boxPointDistance(box, 0, cam.eye[0]!, cam.eye[1]!, cam.eye[2]!)
    if (away >= nearest || !causticRect(view)) continue
    nearest = away
    water = items[k]
  }
  return water
}

/** Metres between two boxes that still touch: the rounding of a far world. */
const TOUCHING = 0.01

/** Whether `item` lies against foot `k` of `feet` — least x and z, most x and z —, seen from above. */
const touches = ({ bounds }: WaterItem, feet: Float64Array, k: number) =>
  bounds![0]! <= feet[k * 4 + 2]! + TOUCHING &&
  bounds![3]! >= feet[k * 4]! - TOUCHING &&
  bounds![2]! <= feet[k * 4 + 3]! + TOUCHING &&
  bounds![5]! >= feet[k * 4 + 1]! - TOUCHING

/** Whether one of the first `count` feet holds `item`. */
function inFeet(item: WaterItem, feet: Float64Array, count: number) {
  for (let k = 0; k < count; k++) if (touches(item, feet, k)) return true
  return false
}

/** The feet of the image under way. */
const feet = new Float64Array(4 * CAUSTIC_FEET)

/** The feet of a plan before any image. */
export const noFeet = () =>
  Float64Array.from({ length: 4 * CAUSTIC_FEET }, (_, k) => NO_FOOT[k & 3]!)

/** Where a box holds a foot's sides. */
const FOOT_OF_BOX = [0, 2, 3, 5]

/** An empty foot: least past most, nothing in it. */
const NO_FOOT = [Infinity, Infinity, -Infinity, -Infinity]

/** The nearest item of the water `waves` that the view shows out of the first `count` feet; one a foot of the image before
 *  (`held`) has is ranked nearer, as a rippled water that has its place (`keptRank`). */
function nextFoot(view: CausticView, waves: WaterSurface, count: number, held: Float64Array) {
  const { items, cam, fadeDepth, ripples } = view
  let nearest = Infinity,
    next: WaterItem | undefined
  for (let k = 0; k < items.length; k++) {
    const item = items[k]!,
      own = wavesOf(item, ripples)
    if (!own || !sameWater(own, waves) || inFeet(item, feet, count)) continue
    waterBox(item.bounds!, waves.level, fadeDepth)
    const away = boxPointDistance(box, 0, cam.eye[0]!, cam.eye[1]!, cam.eye[2]!),
      rank = inFeet(item, held, CAUSTIC_FEET) ? keptRank(away) : away
    if (rank >= nearest || !causticRect(view)) continue
    nearest = rank
    next = item
  }
  return next
}

/** Widens foot `k` to every item of the water `waves` that touches it; the depth of the deepest. */
function growFoot({ items, ripples }: CausticView, waves: WaterSurface, k: number) {
  const at = k * 4
  let depth = 0,
    across = -1
  // Read again while an item that touched it made it wider.
  while (across !== (across = feet[at + 2]! - feet[at]! + feet[at + 3]! - feet[at + 1]!)) {
    for (let i = 0; i < items.length; i++) {
      const item = items[i]!,
        own = wavesOf(item, ripples)
      if (!own || !sameWater(own, waves) || !touches(item, feet, k)) continue
      depth = Math.max(depth, waterNodeOf(item)?.waterBody?.depth ?? Infinity)
      feet[at] = Math.min(feet[at]!, item.bounds![0]!)
      feet[at + 1] = Math.min(feet[at + 1]!, item.bounds![2]!)
      feet[at + 2] = Math.max(feet[at + 2]!, item.bounds![3]!)
      feet[at + 3] = Math.max(feet[at + 3]!, item.bounds![5]!)
    }
  }
  return depth
}

/** The basins of the water `waves` the view shows, the nearest few, into `held`: its meshes that touch are one, and the dry
 *  ground between two is no water's floor. Their box into `box`; the depth of the deepest mesh, the pattern's end where one
 *  declares none or lies deeper. */
export function gatherBody(view: CausticView, waves: WaterSurface, held: Float64Array) {
  const { fadeDepth } = view
  let depth = 0
  for (let k = 0; k < CAUSTIC_FEET; k++) {
    const item = nextFoot(view, waves, k, held)
    for (let c = 0; c < 4; c++)
      feet[k * 4 + c] = item ? item.bounds![FOOT_OF_BOX[c]!]! : NO_FOOT[c]!
    if (item) depth = Math.max(depth, growFoot(view, waves, k))
  }
  held.set(feet)
  box[0] = box[2] = Infinity
  box[3] = box[5] = -Infinity
  for (let at = 0; at < feet.length; at += 4) {
    box[0] = Math.min(box[0]!, feet[at]!)
    box[2] = Math.min(box[2]!, feet[at + 1]!)
    box[3] = Math.max(box[3]!, feet[at + 2]!)
    box[5] = Math.max(box[5]!, feet[at + 3]!)
  }
  box[1] = waves.level - fadeDepth
  box[4] = waves.level
  return depth > 0 ? Math.min(depth, fadeDepth) : fadeDepth
}
