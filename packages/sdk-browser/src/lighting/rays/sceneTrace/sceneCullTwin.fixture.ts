// The fixtures of the scene trace's culling tests (`sceneCullWgsl.test.ts`): the placement and the culling asked, the twin written from the formulas and the shipped
// program run in JavaScript.
import { POSE_AT, POSE_MOVED, POSED_NODE_HIGH, POSED_NODE_WORDS } from './sceneTracePoseLayout.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../../materials/texture/shaderRunMatrix.fixture.ts'
import { f32Bits } from '../../../../../math/src/float/bits.ts'
import {
  DRAW_DISTANCE_MARK,
  DRAW_FAR_WORD,
  DRAW_INSTANCE_MARK,
  DRAW_NEAR_WORD,
  MARK_WORD,
  ROOT_WORD,
} from '../../../geometry/dag/frameTable.ts'
import {
  carriedBounds,
  poseOf,
  referenceSphereRadius,
} from '../../../geometry/dag/shader/drawDistance.fixture.ts'
import { DEG2RAD, NO_INDEX } from '../../../../../math/src/constants.ts'
import {
  SCENE_CULL_ENTRY,
  SCENE_CULL_FLAGS,
  SCENE_CULL_MODE,
  SCENE_CULL_WGSL,
} from './sceneCullWgsl.ts'
import { SCENE_CULL_MOVED, SCENE_CULL_WORDS } from './sceneTraceWgsl.ts'
import { dotN } from '../../../../../math/src/vector/vectorTuple.fixture.ts'

/** What a culling is asked: the mode, the radius in metres, the angle in degrees, the switches, the view's direction, the
 *  scale of the instances' draw distances and whether they are tested. */
export interface Culling {
  mode: number
  radius: number
  angle: number
  box: boolean
  minDraw: boolean
  direction: number[]
  scale: number
  instances: boolean
}
export const DEFAULTS: Culling = {
  mode: 3,
  radius: 300,
  angle: 1,
  box: true,
  minDraw: true,
  direction: [0, 0, -1],
  scale: 1,
  instances: true,
}

/** The eye is the origin; `m` carries the box `low`–`high` of a placement's space to the world, `near` and `far` its draw
 *  distances (0 for none), those of an instance of an instanced mesh where `instance`. */
export interface Placed {
  m: number[]
  low: number[]
  high: number[]
  near?: number
  far?: number
  instance?: boolean
  /** Bits of the mark beside the draw distance's (`NO_RAY_TRACING_ROOT`). */
  mark?: number
  /** The world the previous image drew it at: `m`, by default — it did not move. */
  before?: number[]
  /** Whether its pose moved since the last image, and the box of the mesh the image posed (its least corner, then its greatest): none where the
   *  table holds no poses. */
  pose?: { moved?: boolean; box?: readonly number[] }
}

/**
 * The twin: the tests written from their formulas. A primitive is culled by its bounds — the box carried to the
 * world and its sphere, the half diagonal at the greatest axis scale held to the carried box's — in the mode's way: a mode
 * 1 considers only what lies behind the camera or nearer than its least draw distance; an object nearer than that
 * distance is culled; a mode 3 culls the far and the small, the others the far and small. An instance is culled by the modes
 * 2 and 3 alone, by the sphere of its box at the scale along each axis, then, an instance of an instanced mesh, when the
 * square of its centre's distance is not between the squares of its scaled draw distances.
 */
export function twin(p: Placed, c: Culling) {
  if (c.mode === 0) return false
  const carried = carriedBounds(p.m, p.low, p.high)
  const centre = [0, 1, 2].map((a) => 0.5 * (carried.low[a] + carried.high[a]))
  const extent = [0, 1, 2].map((a) => 0.5 * (carried.high[a] - carried.low[a]))
  const half = [0, 1, 2].map((a) => 0.5 * (p.high[a] - p.low[a]))
  const distanceToBox = Math.hypot(
    ...[0, 1, 2].map((a) => Math.max(Math.abs(centre[a]) - extent[a], 0)),
  )
  const ratioSq = Math.tan(Math.min(89.99, c.angle) * DEG2RAD) ** 2
  const least = p.near && !p.instance ? p.near : 0
  const distance = (radius: number, length: number) =>
    c.box ? distanceToBox : Math.max(length - radius, 0)
  // As a primitive.
  {
    const radius = referenceSphereRadius(p.m, p.low, p.high)
    const length = Math.hypot(...centre)
    const behind = dotN(c.direction, centre) < -radius
    const near = c.minDraw && length < least
    const considered = c.mode >= SCENE_CULL_MODE.distanceAndSolidAngle || behind || near
    if (considered) {
      const far = distance(radius, length) > c.radius
      const small = (radius * radius) / (length * length) < ratioSq
      const either = c.mode === SCENE_CULL_MODE.distanceOrSolidAngle
      if (near) return true
      if (either ? far || small : far && small) return true
    }
  }
  // As an instance.
  if (c.mode >= SCENE_CULL_MODE.distanceAndSolidAngle) {
    const scale = [0, 1, 2].map((a) => Math.hypot(p.m[4 * a], p.m[4 * a + 1], p.m[4 * a + 2]))
    const radius = Math.hypot(...[0, 1, 2].map((a) => half[a] * scale[a]))
    const length = Math.hypot(...centre)
    const visibleDistance = distance(radius, length) <= c.radius
    const visibleAngle = (radius * radius) / (length * length) >= ratioSq
    const visible =
      c.mode === SCENE_CULL_MODE.distanceOrSolidAngle
        ? visibleDistance && visibleAngle
        : visibleDistance || visibleAngle
    if (!visible) return true
    if (c.instances && p.instance && p.near !== undefined) {
      const min = p.near * c.scale
      const max = p.far ? p.far * c.scale : Infinity
      if (!(length * length >= min * min && length * length <= max * max)) return true
    }
  }
  return false
}

/** What the program reads of the placement `p` as placement 0 of the cut, under the culling `c`: its bindings, the root of a parked one none. */
const scopeOf = (p: Placed, c: Culling, parked = false) => {
  const mark =
    (p.mark ?? 0) |
    (p.near === undefined ? 0 : DRAW_DISTANCE_MARK | (p.instance ? DRAW_INSTANCE_MARK : 0))
  const params = {
    eyeXY: [0, 0, 0, 0],
    eyeZ: [0, 0],
    cullRadius: c.radius,
    culledTanAngleSq: Math.tan(Math.min(89.99, c.angle) * DEG2RAD) ** 2,
    placements: 1,
    cullWord: 0,
    cullMode: c.mode,
    cullFlags:
      (c.box ? SCENE_CULL_FLAGS.distanceToBox : 0) |
      (c.minDraw ? SCENE_CULL_FLAGS.minDrawDistance : 0) |
      (c.instances ? SCENE_CULL_FLAGS.instanceDrawDistance : 0),
    viewDirection: c.direction,
    viewDistanceScale: c.scale,
    poseWord: p.pose === undefined ? NO_INDEX : SCENE_CULL_WORDS,
  }
  return {
    stParams: params,
    framesWord: (_w: number, k: number) =>
      k === ROOT_WORD
        ? parked
          ? NO_INDEX
          : 0
        : k === MARK_WORD
          ? mark
          : k === DRAW_NEAR_WORD
            ? f32Bits(p.near ?? 0)
            : k === DRAW_FAR_WORD
              ? f32Bits(p.far ?? 0)
              : 0,
    worldsWorldAtEye: () => new Mat(p.m),
    previousWorldAtEye: () => new Mat(p.before ?? p.m),
    nodesLow: () => p.low,
    nodesHigh: () => p.high,
  }
}

/** The program run in JavaScript for the placement `p` as placement 0 of the cut, under the culling `c`: whether it left it out. */
export function shipped(p: Placed, c: Culling) {
  const kernel = shaderRun<{ scCulled(w: number): { word: number } }>(
    SCENE_CULL_WGSL,
    ['scCulled'],
    scopeOf(p, c),
  )
  // Left out: any bit of its word but the one that says its pose moved.
  return (kernel.scCulled(0).word | SCENE_CULL_MOVED) !== SCENE_CULL_MOVED
}

/** The words the kernel writes of the placement `p`: its word, then its box's corners as the floats they are. */
export function kept(p: Placed, c: Culling, parked = false) {
  // The placement's word, then its pose, which names its posed mesh after it: the box of its root.
  const place = 1,
    mesh = place + POSE_AT.palette
  const stCulled = [
    ...new Array<number>(SCENE_CULL_WORDS).fill(0),
    (p.pose?.box ? place : 0) + (p.pose?.moved ? POSE_MOVED : 0),
    ...Array.from({ length: POSE_AT.palette }, (_, k) => (k === POSE_AT.mesh ? mesh : 0)),
    ...Array.from({ length: POSED_NODE_WORDS }, (_, k) => {
      const corner = k < 3 ? k : k - POSED_NODE_HIGH + 3
      return k < 3 || k >= POSED_NODE_HIGH ? f32Bits(p.pose?.box?.[corner] ?? 0) : 0
    }),
  ]
  const kernel = shaderRun<{ cullPlacements(g: number[], n: number[]): void }>(
    SCENE_CULL_WGSL,
    [SCENE_CULL_ENTRY],
    { ...scopeOf(p, c, parked), stCulled },
  )
  kernel.cullPlacements([0, 0, 0], [1, 1, 1])
  const floats = new Float32Array(new Uint32Array(stCulled).buffer)
  return { word: stCulled[0], low: [...floats.subarray(1, 4)], high: [...floats.subarray(4, 7)] }
}

/** The placement at `distance` metres along `direction`, its box a cube of half side `half`. */
export const cube = (
  distance: number,
  half: number,
  direction = [0, 0, -1],
  extra: Partial<Placed> = {},
): Placed => ({
  m: poseOf(direction.map((d) => d * distance)),
  low: [-half, -half, -half],
  high: [half, half, half],
  ...extra,
})
