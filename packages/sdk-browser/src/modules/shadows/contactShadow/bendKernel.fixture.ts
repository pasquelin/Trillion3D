// The wavefront contact shadow's kernel (`bendWgsl.ts`) run as shipped on the CPU (`shaderRun`), for its tests: its functions over a
// scene's depth, and a line held, bounded and met as a workgroup of the kernel holds, bounds and meets it between its barriers.
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { BEND_WAVE } from '../../../lighting/contactShadow/bendDispatches.ts'
import { BEND_WGSL } from './bendWgsl.ts'

export type Vec = number[]
type Point = { surface: number; pixel: number; edge: number }
export type Kernel = {
  bendWave: (group: Vec, lane: number) => { xy: Vec }
  bendLightPixelOf: (wave: object) => Vec
  bendPointAt: (xy: Vec, xMajor: boolean) => Point
  bendHold: (slot: number, point: Point) => void
  bendBound: (
    e: number,
    ahead: number,
    along: number,
    direction: number,
    xy: Vec,
    stride: Vec,
    xMajor: boolean,
  ) => void
  bendBlock: (block: number) => void
  bendMeet: (lane: number, chunk: number, ray: number, last: number) => number
  bendReach: (xy: Vec, z: number, along: number) => number
}
const NAMES = ['bendPointAt', 'bendHold', 'bendBound', 'bendBlock', 'bendMeet', 'bendReach']

/** The entries a workgroup holds, two wavefronts, and the blocks of eight they make. */
export const HELD = 2 * BEND_WAVE
const BLOCKS = HELD / 8
/** The thickness (`contactShadowSurfaceThickness`, its default): a ray meets what it passes behind by less than twice it, 1 %. */
export const THICKNESS = 0.005
/** The lines run away from a sun's point (behind the eye: `light.w` −1, marched in direction 1, its depth 0); entry j of a line is
 *  `ALONG + j` pixels from that point, along the line's major axis. */
export const ALONG = 1000
/** A scale of the scenes' ray constants: a ground's, its depth over its distance to the light's point. */
export const G = 1e-4

/** The kernel's functions over the scene `depth` (a pixel's depth by its column and row), its held entries the arrays returned. */
export function kernel(depth: (x: number, y: number) => number, bend: object = {}) {
  const held = {
    bendSurface: new Array<number>(HELD).fill(0),
    bendEdge: new Array<number>(HELD).fill(0),
    bendEnds: [0, 0],
    bendRange: Array.from({ length: HELD }, () => [0, 0]),
    bendBlockRange: Array.from({ length: BLOCKS }, () => [0, 0]),
  }
  const functions = shaderRun<Kernel>(BEND_WGSL, NAMES, {
    bend: {
      light: [-ALONG, 0, 0, -1],
      wave: [0, 0, 4096, 4096],
      tune: [THICKNESS, 0, 0, 0],
      ...bend,
    },
    bendDepthAt: (p: Vec) => depth(p[0]!, p[1]!),
    ...held,
  })
  return { ...functions, ...held }
}

/** The line from `start` by `stride` a step, its entries held and bounded as the kernel holds and bounds them — the two wavefronts, the
 *  entry before the line and the one after them —, their blocks' ranges drawn, and the step at which the ray of each lane of `lanes`
 *  meets an entry, within `last` steps (0 for none). */
export function meets(
  k: ReturnType<typeof kernel>,
  start: Vec,
  stride: Vec,
  xMajor: boolean,
  lanes: number[],
  last = 64,
) {
  const at = (j: number) => [start[0]! + stride[0]! * j, start[1]! + stride[1]! * j]
  for (let j = 0; j < HELD; j++) k.bendHold(j, k.bendPointAt(at(j), xMajor))
  k.bendEnds[0] = k.bendPointAt(at(-1), xMajor).surface
  k.bendEnds[1] = k.bendPointAt(at(HELD), xMajor).surface
  for (let j = 0; j < HELD; j++) k.bendBound(j, HELD, ALONG + j, 1, at(j), stride, xMajor)
  for (let b = 0; b < BLOCKS; b++) k.bendBlock(b)
  return lanes.map((lane) => k.bendMeet(lane, 0, k.bendSurface[lane]! / (ALONG + lane), last))
}

/** The lanes `a` to `b`. */
export const span = (a: number, b: number) => Array.from({ length: b - a + 1 }, (_, k) => a + k)
/** The lanes of `lanes` whose ray met an entry. */
export const metOf = (lanes: number[], steps: number[]) => lanes.filter((_, k) => steps[k]! > 0)
/** The places of a line across its pixels the tests try. */
export const PHASES = [-0.4, -0.3, -0.2, -0.1, 0, 0.1, 0.2, 0.3, 0.4]
