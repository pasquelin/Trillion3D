import { TAU } from '../../../../../math/src/constants.ts'
import { nextPow2 } from '../../../../../math/src/scalar/integers.ts'
import { wordsOf } from '../../../gpu/core/wordViews.ts'
import type { WaterSurface } from '../../../../../sdk-core/src/fluids/waterSurface.ts'
import { WAVE_FIELDS } from '../../../../../sdk-core/src/fluids/waves.ts'
import { WAVE_FLOATS } from '../../deformation/engine.ts'
import { CAUSTIC_LEAST_FALL } from '../world/causticSun.ts'
import { saturate, smoothstep } from '../../../../../math/src/scalar/reals.ts'
import { writeRippleSlide, type Ripples } from '../ripples/ripplePlan.ts'
import { carriedBy } from '../waterWaves.ts'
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
import {
  box,
  causticRect,
  gatherBody,
  nearestWater,
  rect,
  toScene,
  writeMatrices,
  type CausticView,
} from './causticBasins.ts'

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
function writeView(
  { view: out, origin, feet: held }: CausticPlan,
  view: CausticView,
  level: number,
) {
  const { cam, projection, width, height } = view,
    { eye } = cam,
    words = wordsOf(out)
  for (let k = 0; k < 16; k++) out[V.toScene + k] = toScene[k]!
  out[V.foot] = box[0]! - eye[0]!
  out[V.foot + 1] = box[2]! - eye[2]!
  out[V.foot + 2] = box[3]! - eye[0]!
  out[V.foot + 3] = box[5]! - eye[2]!
  for (let k = 0; k < held.length; k++) {
    const side = held[k]! - eye[k & 1 ? 2 : 0]!
    // An empty foot is written least past most too, in numbers a program may hold: no point is within.
    out[V.feet + k] = Math.abs(side) < Infinity ? side : k & 2 ? -1 : 1
  }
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
  /** The basins the pattern lies in, in the world: least x and z, most x and z of each (`gatherBody`), kept for the next image. */
  readonly feet: Float64Array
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
    depth = gatherBody(view, waves, plan.feet)
  if (!causticRect(view)) return false
  const { map, origin } = plan
  for (let k = 0; k < CAUSTIC_SLICES.length; k++) map[M.slices + k] = CAUSTIC_SLICES[k]! * depth
  writeSun(map, view.sun)
  writeWindows(map, view, waves.level, depth, origin)
  writeWaves(plan, waves, origin)
  writeRipples(map, view.ripples, origin)
  writeView(plan, view, waves.level)
  return true
}
