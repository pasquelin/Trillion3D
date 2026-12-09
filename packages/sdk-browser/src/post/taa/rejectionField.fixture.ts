// The shading rejection over a field of grid texels, run in JavaScript from the shipped text: the
// input and the history held to each other, then measured (`measureRejection`), after the flicker
// measure where its error widens the clamp — tiled as the GPU's workgroups run it, tiles of
// `REJECT_SHADING_TILE` texels at the stride each writing its inner square, or untiled, the lanes
// over a square wide enough that no written texel's reach meets its edge.
import { wgslSource } from '../../../../math/src/wgsl/source.fixture.ts'
import {
  LANE_ROWS_GUARANTEED,
  REJECT_SHADING_OVERSCAN,
  REJECT_SHADING_STRIDE,
} from './rejectionNetworkWgsl.ts'
import { rejectShadingShader } from './rejectionWgsl.ts'
import { type Column, inLockstep, TILE } from './rejectionNetwork.fixture.ts'
import type { Wave } from './waveOps.ts'

const ROWS = LANE_ROWS_GUARANTEED
const OVERSCAN = REJECT_SHADING_OVERSCAN

/** The program of `format`'s guide in 32 or 16 bits (`half`), its network in workgroup memory or, on
 *  a subgroup of the tile's width (`wave`), through the subgroup, with the rejection of the last
 *  image's history as its entry makes it — the input and the history held to each other, then
 *  measured — a function of its own, the entry's text (`heldMeasured`); and the same after the flicker
 *  measure, whose error widens the clamp where the level rejects by it, with that error
 *  (`flickerHeldMeasured`). No texel of either is of a view settled still (`settled`). */
export const measureProgramOf = (format: GPUTextureFormat, half = false, wave?: Wave) => {
  const program = wgslSource(rejectShadingShader(format, half, wave))
  const hold =
    /let boxes=minMaxPairW3\(exposedInput,exposedHistory\);[\s\S]*?let measured=measureRejection\([^;]*\);/
      .exec(program)![0]
      .replace(/\/\/[^\n]*/g, '')
  const of = (T: string) => `array<${T},${ROWS}>`
  const F = half ? 'f16' : 'f32'
  return `${program}
fn heldMeasured(exposedInput:PxW3,exposedHistory:PxW3,cellError:${of(F)},relax:${of(F)},relaxing:bool)->Measured{
 var settled:${of('bool')};
${hold}
 return measured;
}
struct HeldFlicker{blend:${of(F)},error:${of(F)}}
fn flickerHeldMeasured(pixel:${of('vec2i')},word:${of('u32')},opaque:${of('vec3f')},layers:${of('vec4f')},back:${of('vec2f')},writes:${of('bool')},relax:${of(F)},exposedInput:PxW3,exposedHistory:PxW3)->HeldFlicker{
 let flick=measureFlicker(pixel,pixel,writes,word,opaque,opaque,layers,back,relax,false,1.0);
 let cellError=flick.error;let relaxing=false;var settled:${of('bool')};
${hold}
 return HeldFlicker(measured.blend,cellError);
}`
}

/** What a test runs of `measureProgramOf`'s program over a lane's rows (`inLockstep`): the input and
 *  the history held to each other, then measured (`heldMeasured`), each row's blend. */
export type HeldMeasure = {
  heldMeasured: (
    input: Column,
    history: Column,
    cellError: number[],
    relax: number[],
    relaxing: boolean,
  ) => { blend: number[] }
}

/** A lane's rows all 0: no cell error, nothing relaxed. */
export const NONE = Array<number>(ROWS).fill(0)

/** What the rejection and the flicker measure read of a texel of the field: the input and the
 *  history in the measurement space (`m`, a channel each), the scene colour (linear), the flicker
 *  luma measured (in the gamma space) and the flicker history (`flickerAt`'s four words). */
export interface FieldTexel {
  readonly input: number[]
  readonly history: number[]
  readonly opaque: number[]
  readonly luma: number
  readonly past: number[]
}

/** A draw in [0, 1) of an integer point: its words mixed, then an integer hash's finish. */
export const hashOf = (x: number, y: number, k: number) => {
  let h = (Math.imul(x, 0x8da6b343) ^ Math.imul(y, 0xd8163841) ^ Math.imul(k, 0xcb1ab31f)) >>> 0
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d)
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b)
  return ((h ^ (h >>> 16)) >>> 0) / 2 ** 32
}

/** How far the image moved since the history, in texels: past the 3×3 the rejection holds the history
 *  in, so the history it measures is another block's, not a neighbour's. */
const MOVED = 5

/** The side, in texels, of the blocks whose flicker history says they flickered or not. */
const FLICKER_BLOCK = 8

/** Whether the texel at (`x`, `y`) of the moving field lies in a block whose flicker history says it
 *  flickered: a third of the blocks. */
export const flickeredAt = (x: number, y: number) =>
  hashOf(Math.floor(x / FLICKER_BLOCK), Math.floor(y / FLICKER_BLOCK), 6) < 1 / 3

/** A moving field: a perceptual level a channel — a slow wave over blocks of four texels of hashed
 *  levels —, the history the same field `MOVED` texels to the left (the image moved right), and the
 *  flicker history of a surface that flickered over a third of the blocks of `FLICKER_BLOCK` — small
 *  hashed gradients, totals and counts, which the flicker measure calls a flicker and widens the
 *  rejection by —, and of one that never did elsewhere — no gradient, total or count: a change
 *  there is no flicker, and the rejection takes it as the engine meets an object moving over a
 *  steady surface. */
export const movingField = (x: number, y: number): FieldTexel => {
  const level = (u: number, c: number) =>
    0.08 +
    0.45 * (0.5 + 0.5 * Math.sin(0.35 * u + c) * Math.cos(0.27 * y)) +
    0.4 * hashOf(Math.floor(u / 4), Math.floor(y / 4), c)
  const now = [0, 1, 2].map((c) => level(x, c)),
    before = [0, 1, 2].map((c) => level(x - MOVED, c))
  const mean = (g: number[]) => g.reduce((a, v) => a + v * v, 0) / 3
  return {
    input: now.map((g) => g * g),
    history: before.map((g) => g * g),
    opaque: now.map((g) => (0.17 * g) / (1 - g)),
    luma: Math.sqrt(mean(now)),
    past: flickeredAt(x, y)
      ? [
          Math.sqrt(mean(before)),
          ((1 + 0.04 * (hashOf(x, y, 7) - 0.5)) * 127) / 255,
          0.1 * hashOf(x, y, 8),
          0.3 * hashOf(x, y, 9),
        ]
      : [Math.sqrt(mean(before)), 127 / 255, 0, 0],
  }
}

/** What the rejection reads beyond the lane's of the field `field` of `size` × `size` texels: the
 *  flicker measure's texture reads, the view — the flicker rejection on where `flicker` —, and the
 *  network's place of a cell where `networkAt` is given. */
const scopeOf = (
  field: (x: number, y: number) => FieldTexel,
  flicker: boolean,
  networkAt?: (x: number, y: number, s: number) => number,
) => ({
  view: {
    params: [0, 0, 0, 0],
    quality: [flicker ? 1 : 0, 0, 0, 0],
    preExposure: [1, 1, 0.25, 0.25],
    rates: [0, 1 / 65, 0, 0],
  },
  quadMeasuredLuma: (c: number[]) => field(c[0], c[1]).luma,
  quadMoving: () => 0,
  flickerAt: (_uv: number[], c: number[]) => [...field(c[0], c[1]).past],
  ...(networkAt ? { networkAt } : {}),
})

type Measures = HeldMeasure & {
  flickerHeldMeasured: (
    pixel: number[][],
    word: number[],
    opaque: number[][],
    layers: number[][],
    back: number[][],
    writes: boolean[],
    relax: number[],
    input: number[][],
    history: number[][],
  ) => Lane
}

/** A lane's rows' blends and the flicker error the rejection was handed (zero, the measure off). */
type Lane = { blend: number[]; error: number[] }

/** How a run is made: the program (`measureProgramOf`), the field and its side, whether the flicker
 *  measure runs, and the network's place of a cell where it is not the program's. */
export interface FieldRun {
  readonly program: string
  readonly field: (x: number, y: number) => FieldTexel
  readonly size: number
  readonly flicker: boolean
  readonly networkAt?: (x: number, y: number, s: number) => number
}

/** The lanes of a square of `side` texels a side, a column of `ROWS` texels each. */
const squareLanes = (side: number) =>
  Array.from({ length: (side * side) / ROWS }, (_, lane) => ({
    x: lane % side,
    row: Math.floor(lane / side) * ROWS,
  }))

/** The blend and the flicker error handed to the rejection of each texel of the square of `side`
 *  texels a side at `origin` in the field, row by row, its lanes run together, the network's place of
 *  a cell `networkAt` where given (else the run's, else the program's); a texel's load held in the
 *  field, as the screen's (`pixel`, `rejectionWgsl.ts`). */
function squareMeasures(
  run: FieldRun,
  origin: readonly [number, number],
  side: number,
  networkAt?: (x: number, y: number, s: number) => number,
) {
  const { program, field, size, flicker } = run
  const held = (v: number) => Math.min(Math.max(v, 0), size - 1)
  const scope = scopeOf(field, flicker, networkAt ?? run.networkAt)
  const columns = inLockstep<Measures, Lane>(
    program,
    [flicker ? 'flickerHeldMeasured' : 'heldMeasured'],
    scope,
    (measures, x, row) => {
      const pixel = Array.from({ length: ROWS }, (_, r) => [
        held(origin[0] + x),
        held(origin[1] + row + r),
      ])
      const texels = pixel.map(([px, py]) => field(px, py))
      const input = texels.map((t) => t.input),
        history = texels.map((t) => t.history)
      const none = Array<number>(ROWS).fill(0)
      return flicker
        ? measures.flickerHeldMeasured(
            pixel,
            none,
            texels.map((t) => t.opaque),
            pixel.map(() => [0, 0, 0, 1]),
            pixel,
            pixel.map(() => false),
            none,
            input,
            history,
          )
        : { blend: measures.heldMeasured(input, history, none, none, false).blend, error: none }
    },
    squareLanes(side),
  )
  const blend = Array<number>(side * side),
    error = Array<number>(side * side)
  squareLanes(side).forEach(({ x, row }, lane) =>
    columns[lane].blend.forEach((b, r) => {
      blend[(row + r) * side + x] = b
      error[(row + r) * side + x] = columns[lane].error[r]
    }),
  )
  return { blend, error }
}

/** The blend of each texel of the tile at `origin` in the field, row by row: one workgroup's. */
export const tileBlends = (run: FieldRun, origin: readonly [number, number]) =>
  squareMeasures(run, origin, TILE).blend

/** The blend of each texel of the field as the workgroups write it, and the place of each texel in
 *  the tile that wrote it (its distance to that tile's nearest edge). */
export function tiledBlends(run: FieldRun) {
  const blends = Array<number>(run.size * run.size),
    inTile = Array<number>(run.size * run.size)
  const groups = Math.ceil(run.size / REJECT_SHADING_STRIDE)
  for (let wy = 0; wy < groups; wy++)
    for (let wx = 0; wx < groups; wx++) {
      const origin = [
        wx * REJECT_SHADING_STRIDE - OVERSCAN,
        wy * REJECT_SHADING_STRIDE - OVERSCAN,
      ] as const
      const tile = tileBlends(run, origin)
      for (let ty = OVERSCAN; ty < TILE - OVERSCAN; ty++)
        for (let tx = OVERSCAN; tx < TILE - OVERSCAN; tx++) {
          const x = origin[0] + tx,
            y = origin[1] + ty
          if (x >= run.size || y >= run.size) continue
          blends[y * run.size + x] = tile[ty * TILE + tx]
          inTile[y * run.size + x] = Math.min(tx, ty, TILE - 1 - tx, TILE - 1 - ty)
        }
    }
  return { blends, inTile }
}

/** The blend of each texel of the field run untiled, and the flicker error it was handed: one square
 *  of lanes `margin` texels wider than the field each side, its network the square's own memory,
 *  which no written texel's reach leaves. */
export function untiledMeasures(run: FieldRun, margin: number) {
  const side = run.size + 2 * margin
  const square = squareMeasures(run, [-margin, -margin], side, (x, y, s) => {
    const held = (v: number) => Math.min(Math.max(v, 0), side - 1)
    return s * side * side + held(y) * side + held(x)
  })
  const inField = (of: number[]) =>
    Array.from({ length: run.size * run.size }, (_, at) => {
      const x = at % run.size,
        y = Math.floor(at / run.size)
      return of[(y + margin) * side + x + margin]
    })
  return { blends: inField(square.blend), errors: inField(square.error) }
}

/** Visits each texel of the tile's inside, past the overscan either side, of `blends` (one list of
 *  rows a lane, as `inLockstep` returns them): its column, its row and its value. */
export function eachInner<T>(
  blends: readonly T[][],
  visit: (x: number, y: number, value: T) => void,
) {
  const inner = (i: number) => i >= REJECT_SHADING_OVERSCAN && i < TILE - REJECT_SHADING_OVERSCAN
  blends.forEach((column, lane) => {
    const x = lane % TILE,
      row = Math.floor(lane / TILE) * LANE_ROWS_GUARANTEED
    column.forEach((value, r) => {
      if (inner(x) && inner(row + r)) visit(x, row + r, value)
    })
  })
}
