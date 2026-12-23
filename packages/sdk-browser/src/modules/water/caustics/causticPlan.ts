import { TAU } from '../../../../../math/src/constants.ts'
import { boxUnionBox } from '../../../../../math/src/geometry/box.ts'
import { boxPointDistance } from '../../../../../math/src/geometry/boxDistance.ts'
import { multiplyMatrix4 } from '../../../../../math/src/matrix/matrix4.ts'
import { invertMatrix4 } from '../../../../../math/src/matrix/matrix4Inverse.ts'
import { clipPixelX, clipPixelY } from '../../../../../math/src/projection/clip.ts'
import { nextPow2 } from '../../../../../math/src/scalar/integers.ts'
import { clamp, saturate, smoothstep } from '../../../../../math/src/scalar/reals.ts'
import { transformPointRow } from '../../../../../math/src/vector/vector.ts'
import { wordsOf } from '../../../gpu/core/wordViews.ts'
import type { EngineCamera } from '../../../camera/engineCamera.ts'
import type { WaterSurface } from '../../../../../sdk-core/src/fluids/waterSurface.ts'
import { WAVE_FIELDS } from '../../../../../sdk-core/src/fluids/waves.ts'
import { WAVE_FLOATS } from '../../deformation/engine.ts'
import { writeRippleSlide, type Ripples } from '../ripples/ripplePlan.ts'
import { CAUSTIC_LEAST_FALL } from '../world/causticSun.ts'
import { carriedBy, sameWater, waterNodeOf, type WaterItem } from '../waterWaves.ts'
import {
  CAUSTIC_DOMAIN,
  CAUSTIC_FAR_SCALE,
  CAUSTIC_MAP_AT as M,
  CAUSTIC_NEAR_WIDTH,
  CAUSTIC_QUADS,
  CAUSTIC_SLICES,
  CAUSTIC_VIEW_AT as V,
  CAUSTIC_WAVE_QUADS,
  CAUSTIC_WINDOWS,
  WATER_INDEX,
} from './layout.ts'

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

/** Metres from the camera to the middle of the water under which the near window keeps its least width. */
const NEAR_DISTANCE = 6
/** The most times past it the windows widen by: 393 km, where the pattern is under any pixel. */
const MOST_AWAY = 2 ** 16
/** Metres of water the windows are centred for: the floor whose lines are sharp. */
const SHALLOW = 4
/** The share of its width a window is pushed ahead of the camera. */
const AHEAD = 0.35

/** Where the floats an image takes down lie among a wave's (`WAVE_FIELDS`). */
const AMPLITUDE = WAVE_FIELDS.indexOf('amplitude'),
  LATERAL = WAVE_FIELDS.indexOf('lateral'),
  PHASE = WAVE_FIELDS.indexOf('phase')

/** The union of the boxes of the meshes the waves carry, down to the pattern's end; the matrices; the pixels it may cover. */
const box = new Float64Array(6),
  toClip = new Float64Array(16),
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
function causticRect({ cam: { eye }, width, height }: CausticView) {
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
function writeMatrices({ cam, projection }: CausticView) {
  multiplyMatrix4(toClip, projection, cam.viewRelative)
  invertMatrix4(toScene, toClip)
}

/** The nearest item of the view whose water it shows, none where it shows none. */
function nearestWater(view: CausticView) {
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

/** Whether `item` lies against `box`, seen from above. */
const touches = ({ bounds }: WaterItem) =>
  bounds![0]! <= box[3]! + TOUCHING &&
  bounds![3]! >= box[0]! - TOUCHING &&
  bounds![2]! <= box[5]! + TOUCHING &&
  bounds![5]! >= box[2]! - TOUCHING

/** The box of the body `water` is of, into `box`; the depth of its deepest mesh, the pattern's end where one declares none
 *  or lies deeper. The meshes the same `waves` carry are one body; flat ones at one level, those that touch it: the dry
 *  ground between two basins is no water's floor. */
function gatherBody(
  { items, fadeDepth, ripples }: CausticView,
  water: WaterItem,
  waves: WaterSurface,
) {
  for (let axis = 0; axis < 6; axis++) box[axis] = water.bounds![axis]!
  let depth = 0,
    across = -1
  // Read again while a mesh that touched it made the body wider.
  while (across !== (across = box[3]! - box[0]! + box[5]! - box[2]!)) {
    for (let k = 0; k < items.length; k++) {
      const item = items[k]!,
        own = wavesOf(item, ripples)
      if (!own || !sameWater(own, waves) || (!waves.waveModel.count && !touches(item))) continue
      depth = Math.max(depth, waterNodeOf(item)?.waterBody?.depth ?? Infinity)
      boxUnionBox(box, 0, item.bounds!)
    }
  }
  box[1] = waves.level - fadeDepth
  box[4] = waves.level
  return depth > 0 ? Math.min(depth, fadeDepth) : fadeDepth
}

/** Writes the light's way through the flat surface: the sun's direction and what the refracted ray goes across a metre down. */
function writeSun(map: Float32Array, sun: ArrayLike<number>) {
  const eta = 1 / WATER_INDEX,
    fall = -sun[1]!
  const down = Math.sqrt(1 - eta * eta * (1 - fall * fall))
  map[M.sun] = sun[0]!
  map[M.sun + 1] = sun[1]!
  map[M.sun + 2] = sun[2]!
  map[M.shear] = (eta * sun[0]!) / down
  map[M.shear + 1] = (eta * sun[2]!) / down
}

/** Writes the windows round the eye, each centre on its own grid, so that a moving camera never makes the pattern swim; the
 *  near one's centre, which the map's coordinates start from, into `origin`. */
function writeWindows(
  map: Float32Array,
  { cam }: CausticView,
  level: number,
  depth: number,
  origin: Float64Array,
) {
  // By steps of a half octave: wide enough to hold what a camera sees of the floor, and no wider than its lines ask.
  const away = Math.min(Math.abs(cam.eye[1]! - level) / NEAR_DISTANCE, MOST_AWAY)
  const near = CAUSTIC_NEAR_WIDTH * Math.sqrt(nextPow2(away * away))
  for (let window = 0; window < CAUSTIC_WINDOWS; window++) {
    const width = near * CAUSTIC_FAR_SCALE ** window,
      quad = (width * CAUSTIC_DOMAIN) / CAUSTIC_QUADS,
      at = M.windows + window * 4
    for (let axis = 0; axis < 2; axis++) {
      // The camera looks down its own −z: the third row of its view.
      const middle =
        cam.eye[axis * 2]! -
        cam.view[2 + axis * 8]! * AHEAD * width -
        (map[M.shear + axis]! * Math.min(depth, SHALLOW)) / 2
      const centre = Math.round(middle / quad) * quad
      if (!window) origin[axis] = centre
      map[at + axis] = centre - origin[axis]!
    }
    map[at + 2] = width
    map[at + 3] = width * CAUSTIC_DOMAIN
  }
}

/** How much of a wave the grid of a window draws, `quads` of them spanning it (`CAUSTIC_WAVE_QUADS`). */
function drawnShare(quads: number) {
  const [none, whole] = CAUSTIC_WAVE_QUADS
  return smoothstep(saturate((quads - none) / (whole - none)))
}

/** The waves as the draw reads them, a list a window: their phases carried to `origin`, numbers small wherever the water
 *  lies, and those the window's grid is too coarse for taken down. */
function writeWaves(plan: CausticPlan, waves: WaterSurface, origin: Float64Array) {
  const model = waves.waveModel,
    { map } = plan,
    floats = CAUSTIC_WINDOWS * model.count * WAVE_FLOATS
  if (plan.waves.length !== floats) plan.waves = new Float32Array(floats)
  for (let window = 0; window < CAUSTIC_WINDOWS; window++) {
    const quad = map[M.windows + window * 4 + 3]! / CAUSTIC_QUADS
    for (let w = 0; w < model.count; w++) {
      const at = (window * model.count + w) * WAVE_FLOATS
      for (let c = 0; c < WAVE_FIELDS.length; c++) plan.waves[at + c] = model[WAVE_FIELDS[c]!][w]!
      const share = drawnShare(TAU / (model.k[w]! * quad))
      plan.waves[at + AMPLITUDE]! *= share
      plan.waves[at + LATERAL]! *= share
      const along = model.dirX[w]! * origin[0]! + model.dirZ[w]! * origin[1]!
      plan.waves[at + PHASE] = (model.phase[w]! - model.k[w]! * along) % TAU
    }
  }
  wordsOf(map)[M.waves] = model.count
}

/** Writes the ripples the draw adds to the waves, read from `origin` as the waves are: none, no slope. */
function writeRipples(map: Float32Array, ripples: Ripples | undefined, origin: Float64Array) {
  if (ripples) writeRippleSlide(map, M.slide, ripples, origin[0], origin[1])
  map[M.perMetre] = ripples ? 1 / ripples.tile : 0
  map[M.strength] = ripples?.strength ?? 0
}

/** Writes what the reads of the map take of the view. */
function writeView(out: Float32Array, view: CausticView, level: number, origin: Float64Array) {
  const { cam, projection, width, height } = view,
    { eye } = cam,
    words = wordsOf(out)
  for (let k = 0; k < 16; k++) out[V.toScene + k] = toScene[k]!
  out[V.foot] = box[0]! - eye[0]!
  out[V.foot + 1] = box[2]! - eye[2]!
  out[V.foot + 2] = box[3]! - eye[0]!
  out[V.foot + 3] = box[5]! - eye[2]!
  out[V.eye] = eye[0]! - origin[0]!
  out[V.eye + 1] = eye[2]! - origin[1]!
  // The metres a pixel spans: a metre away under a perspective, anywhere under an orthographic projection.
  const span = 2 / (projection[5]! * height)
  out[V.pixel] = cam.perspective ? span : 0
  out[V.pixel + 1] = cam.perspective ? 0 : span
  out[V.level] = level - eye[1]!
  out[V.fade] = 1 / view.fadeDepth
  out[V.size] = width
  out[V.size + 1] = height
  for (let k = 0; k < 4; k++) words[V.rect + k] = rect[k]!
  for (let k = 0; k < 3; k++) out[V.camera + k] = eye[k]!
}

/** The plan of an image, filled in place: the two uniforms' floats and the waves'. */
export interface CausticPlan {
  readonly map: Float32Array<ArrayBuffer>
  readonly view: Float32Array<ArrayBuffer>
  waves: Float32Array<ArrayBuffer>
  readonly origin: Float64Array
}

/**
 * Plans the caustics of an image into `plan`: the nearest waves the view shows, over every mesh they carry. False, nothing
 * to draw, where the view shows no water that moves, or the sun does not fall into it.
 */
export function planCaustics(plan: CausticPlan, view: CausticView) {
  if (!(view.fadeDepth > 0) || -view.sun[1]! < CAUSTIC_LEAST_FALL) return false
  writeMatrices(view)
  const water = nearestWater(view)
  if (!water) return false
  const waves = carriedBy(water)!,
    depth = gatherBody(view, water, waves)
  if (!causticRect(view)) return false
  const { map, origin } = plan
  for (let k = 0; k < CAUSTIC_SLICES.length; k++) map[M.slices + k] = CAUSTIC_SLICES[k]! * depth
  writeSun(map, view.sun)
  writeWindows(map, view, waves.level, depth, origin)
  writeWaves(plan, waves, origin)
  writeRipples(map, view.ripples, origin)
  writeView(plan.view, view, waves.level, origin)
  return true
}
