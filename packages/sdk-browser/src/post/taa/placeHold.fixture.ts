// The pass that holds the bed's texels beside something else (`placeHoldWgsl.ts`), run in JavaScript over a whole image from its shipped
// text: each tile's texels read, then its layers, then each texel's answer, as the barriers part them.
import { REJECTION_BITS } from './rejectionBits.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { STILL } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { HELD, HOLD_READS, placeHoldOpenShader, placeHoldShader, STAYS } from './placeHoldWgsl.ts'
import { HOLD_TILE } from './placeHoldOverWgsl.ts'

type Texel = readonly number[]
type Texels = (at: number[]) => Texel

/** What the pass reads of an image of `render` texels: the water's normals (`place`) and what the layers did to the scene, none said none;
 *  `drawn`, the size they were drawn at where it is smaller; `tint` and `added`, the display layers. */
export interface HeldImage {
  readonly render: readonly [number, number]
  readonly place: Texels
  readonly current?: Texels
  readonly translucency?: Texels
  readonly modulation?: Texels
  readonly distortion?: Texels
  readonly tint?: Texels
  readonly added?: Texels
  /** The bed's vector of a texel, device units: none said none. */
  readonly vector?: Texels
  /** Whether the bed of a texel moves by itself: none said each does. */
  readonly moves?: (at: number[]) => boolean
  /** The camera is one that moves, though it stays where it was: none said it stands. */
  readonly moved?: boolean
  /** Whether the program for an image that draws no layer is run. */
  readonly open?: boolean
  readonly drawn?: readonly [number, number]
  /** The device depth of a texel, nearer is more: none said all alike. */
  readonly depth?: Texels
  /** Whether a texel takes an older image's history: none said none does. */
  readonly resurrected?: (at: number[]) => boolean
}

type Parts = {
  begun: () => void
  readWater: (i: number, group: number[]) => void
  readLayers: (i: number, group: number[]) => void
  holds: (lane: number) => number
  wordTold: (word: number, own: number, held: boolean) => number
  surfaceInstead: (at: Texel, own: number, said: number) => Texel
  encodeOwnVector: (vector: Texel, own: boolean) => number
}

/** The program, and what a workgroup's own memory is at its start. */
const PROGRAM = `${placeHoldShader()}
fn begun(){atomicStore(&tells,0u);atomicStore(&laid,0u);}`

/** The program for an image that draws no layer, its answers asked as the other's. */
const OPEN_PROGRAM = `${placeHoldOpenShader()}
fn begun(){atomicStore(&tells,0u);}
fn readLayers(i:u32,group:vec2u){readBent(i,group);}
fn holds(lane:u32)->u32{let own=cellAt(cellOf(lane));return select(0u,${HELD}u,(wet[own]&3u)==2u&&beside(own));}
fn surfaceInstead(p:vec2i,own:u32,said:u32)->vec3f{return vec3f(0.0);}
fn encodeOwnVector(vector:vec2f,own:bool)->u32{return 0u;}`

/** What the pass says of each texel of `image`, asked by its place: `held`, its bed stays at its centre; `stays`, its history follows the
 *  water's surface; with how many places of the layers' targets it `sampled` and how many `depths` and `vectors` it read. */
export function heldTexels(image: HeldImage) {
  const { render, drawn } = image
  const texture = (load: Texels | undefined, none: Texel, size: Texel = render) => ({
    size: load ? size : [1, 1],
    load: load ?? (() => none),
  })
  const layers = drawn ?? render
  const each = <T>(value: () => T) => Array.from({ length: HOLD_READS }, value)
  const wet = each(() => 0)
  let [sampled, depths, vectors] = [0, 0, 0]
  const parts: Parts = shaderRun<Parts>(
    image.open ? OPEN_PROGRAM : PROGRAM,
    ['begun', 'readWater', 'readLayers', 'holds', 'wordTold', 'surfaceInstead', 'encodeOwnVector'],
    {
      view: {
        render: [...render, 1 / render[0], 1 / render[1]],
        resurrection: [0, 0, ...(drawn ?? [0, 0])],
        // A still image: the view's word of the refraction is 0 there, whatever a glass bends.
        layers: [0, 0, 0, 0],
        // The camera stays: the surface's vector is none.
        draws: [0, image.moved ? 0 : 1, 0, 0],
        invViewProj: STILL,
        prevViewProj: STILL,
        // A near plane at 1 alone, and a pixel's radius of a thousandth of its depth.
        depth: [0, 1, 1, 0],
        radius: [0.001, 0, 1, 0],
        shadingStep: [1, 1, ...render],
      },
      place: texture(image.place, [0, 0, 0, 0]),
      distortionOffsets: texture(image.distortion, [0, 0, 0, 0]),
      translucency: texture(image.translucency, [0, 0, 0, 1], layers),
      modulation: texture(image.modulation, [1, 1, 1, 0], layers),
      current: texture(image.current, [0, 0, 0, 1]),
      filterNow: texture(image.tint, [1, 1, 1, 1]),
      addNow: texture(image.added, [0, 0, 0, 0]),
      depth: { size: render, load: (at: number[]) => (depths++, image.depth?.(at)[0] ?? 0.5) },
      rejection: {
        load: (at: number[]) => {
          const a = image.resurrected?.(at) ? REJECTION_BITS.resurrected / 255 : 0
          return Object.assign([0, 0, 0, a], { a })
        },
      },
      vectors: {
        size: image.vector ? render : [1, 1],
        load: (at: number[]) => {
          vectors++
          return [parts.encodeOwnVector(image.vector?.(at) ?? [0, 0], image.moves?.(at) ?? true)]
        },
      },
      textureLoad: (t: { load: Texels }, p: number[]) => t.load(p),
      textureSampleLevel: (t: { size: Texel; load: Texels }, _: unknown, uv: Texel) => {
        sampled++
        const at = uv.map((v, axis) => v * t.size[axis]! - 0.5)
        const low = at.map(Math.floor)
        const sum = [0, 0, 0, 0]
        for (const x of [0, 1])
          for (const y of [0, 1]) {
            const part = [x, y].map((far, axis) => Math.abs(1 - far - (at[axis]! - low[axis]!)))
            const texel = t.load(
              [x, y].map((far, axis) => Math.min(Math.max(low[axis]! + far, 0), t.size[axis]! - 1)),
            )
            sum.forEach((_v, i) => (sum[i]! += part[0]! * part[1]! * (texel[i] ?? 0)))
          }
        return sum
      },
      layersSampler: 0,
      textureDimensions: (t: { size: Texel }) => t.size,
      wet,
      light: each(() => [0, 0, 0]),
      through: each(() => [0, 0, 0]),
      bright: each(() => 0),
      tint: each(() => [0, 0, 0]),
      added: each(() => [0, 0, 0]),
      tells: 0,
      laid: 0,
    },
  )
  const said = new Map<number, number>()
  const words = new Map<number, number>()
  const reads = Array.from({ length: HOLD_READS }, (_, i) => i)
  const lanes = Array.from({ length: HOLD_TILE * HOLD_TILE }, (_, lane) => lane)
  for (let y = 0; y * HOLD_TILE < render[1]; y++)
    for (let x = 0; x * HOLD_TILE < render[0]; x++) {
      parts.begun()
      for (const i of reads) parts.readWater(i, [x, y])
      for (const i of reads) parts.readLayers(i, [x, y])
      const told = lanes.map((lane) => parts.holds(lane))
      for (const lane of lanes) {
        const [col, row] = [lane % HOLD_TILE, Math.floor(lane / HOLD_TILE)]
        const at = [x * HOLD_TILE + col, y * HOLD_TILE + row]
        if (at[0]! >= render[0] || at[1]! >= render[1]) continue
        const own = (row + 1) * (HOLD_TILE + 2) + col + 1
        // Laid on a word whose bits are all set.
        if ((wet[own]! & 3) === 2)
          words.set(
            at[1]! * render[0] + at[0]!,
            parts.wordTold(~0 >>> 0, own, (told[lane]! & HELD) !== 0) >>> 0,
          )
        const kept = parts.surfaceInstead(at, own, told[lane]!)[2] ? STAYS : 0
        said.set(at[1]! * render[0] + at[0]!, (told[lane]! & HELD) | kept)
      }
    }
  const says = (bit: number) => (at: Texel) =>
    ((said.get(at[1]! * render[0] + at[0]!) ?? 0) & bit) !== 0
  /** The word of a texel, its place laid on it; all its bits set where the pass writes none. */
  const word = (at: Texel) => words.get(at[1]! * render[0] + at[0]!) ?? ~0 >>> 0
  return { word, held: says(HELD), stays: says(STAYS), sampled, depths, vectors }
}
