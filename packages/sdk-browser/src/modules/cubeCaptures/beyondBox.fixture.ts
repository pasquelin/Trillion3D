// The fixture of the read of a box capture that saw through an opening (`beyondBox.test.ts`, `beyondBoxEdges.test.ts`): box captures
// packed as the host packs them (`packCubeCaptures`), and `cubeCapturesAt` (`compositeWgsl.ts`) run in JavaScript by `shaderRun` over
// them, each layer's cube a colour of its own, its distances as a test gives them.
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { cubeCapturesWgsl } from '../../lighting/cubeCapture/compositeWgsl.ts'
import { DEFERRED_CAPTURE_BINDINGS } from '../../lighting/deferred/bindings.ts'
import {
  CAPTURE_BLOCK_WORDS,
  CAPTURE_HEADER_WORDS,
  CAPTURE_RECORD_WORDS,
} from '../../lighting/cubeCapture/layout.ts'
import { resolveCubeCapture } from '../../../../sdk-core/src/scene/cubeCapture/contracts.ts'
import { packCubeCaptures, cubeCaptureSorted } from './records.ts'

export type Vec = number[]
interface Light {
  specular: Vec
  diffuse: Vec
}

/** A box capture centred at `centre` of half extents `half`, faded over `transition` inside its faces. */
export const box = (id: string, centre: Vec, half: Vec, transition = 0) =>
  resolveCubeCapture({
    id,
    shape: 'box',
    boxTransitionDistance: transition,
    matrix: [half[0], 0, 0, 0, 0, half[1], 0, 0, 0, 0, half[2], 0, ...centre, 1],
  })
/** A room's box capture: centred at x, two metres each way across, three high from the floor. */
export const room = (id: string, x: number, transition = 0) =>
  box(id, [x, 1.5, 0], [2, 1.5, 2], transition)

export const near = room('near', 0)
export const far = room('far', 4)
const LAYERS = new Map([
  ['near', 0],
  ['far', 1],
  ['alcove', 2],
  ['house', 3],
  ['wing', 4],
])
/** Each layer's colour: the near room red, the far room green, the alcove blue, the house white, the wing grey. */
const COLOURS = [
  [1, 0, 0, 1],
  [0, 1, 0, 1],
  [0, 0, 1, 1],
  [1, 1, 1, 1],
  [0.5, 0.5, 0.5, 1],
]
const FIELDS = ['pos', 'props', 'offset', 'boxX', 'boxY', 'boxZ', 'scales', 'spare'] as const

/** The block of `captures` as the program reads it: the header and a record each, its eight vectors by name. */
function block(captures: ReturnType<typeof room>[]) {
  const words = packCubeCaptures(
    new Float32Array(CAPTURE_BLOCK_WORDS),
    cubeCaptureSorted(captures),
    LAYERS,
    7,
    false,
  )
  const vector = (at: number) => [...words.slice(at, at + 4)]
  return {
    header: vector(0),
    items: captures.map((_, i) =>
      Object.fromEntries(
        FIELDS.map((field, k) => [
          field,
          vector(CAPTURE_HEADER_WORDS + i * CAPTURE_RECORD_WORDS + 4 * k),
        ]),
      ),
    ),
  }
}

export const unit = (v: Vec) => v.map((c) => c / Math.hypot(...v))
export const close = (a: Vec, b: Vec, what: string) =>
  a.forEach((c, i) => assert.ok(Math.abs(c - b[i]) < 1e-5, `${what}: ${a} against ${b}`))

/** The floor's point and the ray it reflects: up and toward the far room, out of the near box at (2, 2/3, 0), out of the far box
 *  at (6, 2, 0). */
export const P = [0, 0, 0]
export const R = unit([3, 1, 0])
/** The vectors each capture is read along, from its own point to where the ray leaves its box. */
export const NEAR_EXIT = [2, 2 / 3 - 1.5, 0]
export const FAR_EXIT = [2, 0.5, 0]

/** What a read is given besides the captures and the near capture's distances: the point and the ray; the four texels about a direction
 *  a gather of the near capture's distances answers (each `seen` by default); the distances of other layers (on their own box by default). */
interface Around {
  at?: Vec
  ray?: Vec
  footprint?: (direction: Vec) => number[]
  others?: Record<number, (direction: Vec) => number>
}

/** The specular light of the captures `captures` at `at` along `ray`, the near capture's distances `seen` (one for every texel, or by
 *  the direction read), every other capture's on its own box; the cubes' and the distances' reads, by sampler, layer and direction, and
 *  how many times the next capture was looked for (the shipped `captureEnteredNext`, counted). */
export function read(
  captures: ReturnType<typeof room>[],
  seen: number | ((direction: Vec) => number),
  { at = P, ray = R, footprint, others = {} }: Around = {},
) {
  const reads: { texture: string; sampler: unknown; layer: number; direction: Vec }[] = []
  const stored = (layer: number, direction: Vec) =>
    layer === 0
      ? typeof seen === 'number'
        ? seen
        : seen(direction)
      : (others[layer]?.(direction) ?? Math.hypot(...direction))
  const scope = {
    captures: block(captures),
    captureCube: 'cube',
    captureDistance: 'distance',
    captureSampler: 'sampler',
    captureDistanceSampler: 'nearest',
    roughnessMip: () => 0,
    sceneToCube: (v: Vec) => v,
    textureSampleLevel: (texture: string, sampler: unknown, direction: Vec, layer: number) => {
      reads.push({ texture, sampler, layer, direction })
      if (texture === 'cube') return COLOURS[layer]
      return [stored(layer, direction), 0, 0, 0]
    },
    textureGather: (
      _: number,
      texture: string,
      sampler: unknown,
      direction: Vec,
      layer: number,
    ) => {
      reads.push({ texture, sampler, layer, direction })
      return layer === 0 && footprint
        ? footprint(direction)
        : [0, 1, 2, 3].map(() => stored(layer, direction))
    },
  }
  const code = cubeCapturesWgsl(DEFERRED_CAPTURE_BINDINGS)
  type Run = (...args: unknown[]) => unknown
  const { captureEnteredNext } = shaderRun<{ captureEnteredNext: Run }>(
    code,
    ['captureEnteredNext'],
    scope,
  )
  let searches = 0
  const { cubeCapturesAt } = shaderRun<{ cubeCapturesAt: (...args: unknown[]) => Light }>(
    code,
    ['cubeCapturesAt'],
    {
      ...scope,
      captureEnteredNext: (...args: unknown[]) => (searches++, captureEnteredNext(...args)),
    },
  )
  const light = cubeCapturesAt(at, [0, 1, 0], ray, 0, true, false)
  return { specular: light.specular, reads, searches }
}

export const distanceRead = (reads: ReturnType<typeof read>['reads']) =>
  reads.find((r) => r.texture === 'distance' && r.layer === 0)

/** A box's fade at a point `away` from its box shrunk by half its transition `transition`. */
export const fadeAt = (away: number, transition: number) => {
  const x = Math.min(away / (0.7 * transition), 1)
  return 1 - x * x * (3 - 2 * x)
}
