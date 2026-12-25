// The pass that holds the bed's texels beside something else (`placeHoldWgsl.ts`), run in JavaScript over a whole image from its shipped
// text: each tile's texels read, then its layers, then each texel's answer, as the barriers part them.
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { HELD, HOLD_READS, HOLD_TILE, placeHoldShader, STAYS } from './placeHoldWgsl.ts'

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
  readonly drawn?: readonly [number, number]
}

type Parts = {
  readWater: (i: number, group: number[]) => void
  readLayers: (i: number, group: number[]) => void
  holds: (lane: number) => number
  carried: (lane: number, at: Texel) => boolean
  encodeVector: (vector: Texel) => number
}

const PROGRAM = placeHoldShader()

/** What the pass says of each texel of `image`, asked by its place: `held`, its bed stays at its centre; `stays`, its history follows the
 *  water's surface. */
export function heldTexels(image: HeldImage) {
  const { render, drawn } = image
  const texture = (load: Texels | undefined, none: Texel, size: Texel = render) => ({
    size: load ? size : [1, 1],
    load: load ?? (() => none),
  })
  const layers = drawn ?? render
  const each = <T>(value: () => T) => Array.from({ length: HOLD_READS }, value)
  const wet = each(() => 0)
  const parts: Parts = shaderRun<Parts>(
    PROGRAM,
    ['readWater', 'readLayers', 'holds', 'carried', 'encodeVector'],
    {
      view: {
        render: [...render, 1 / render[0], 1 / render[1]],
        resurrection: [0, 0, ...(drawn ?? [0, 0])],
        // A still image: the view's word of the refraction is 0 there, whatever a glass bends.
        layers: [0, 0, 0, 0],
      },
      place: texture(image.place, [0, 0, 0, 0]),
      distortionOffsets: texture(image.distortion, [0, 0, 0, 0]),
      translucency: texture(image.translucency, [0, 0, 0, 1], layers),
      modulation: texture(image.modulation, [1, 1, 1, 0], layers),
      current: texture(image.current, [0, 0, 0, 1]),
      filterNow: texture(image.tint, [1, 1, 1, 1]),
      addNow: texture(image.added, [0, 0, 0, 0]),
      vectors: { load: (at: number[]) => [parts.encodeVector(image.vector?.(at) ?? [0, 0])] },
      textureLoad: (t: { load: Texels }, p: number[]) => t.load(p),
      textureDimensions: (t: { size: Texel }) => t.size,
      wet,
      light: each(() => [0, 0, 0]),
      through: each(() => [0, 0, 0]),
      bright: each(() => 0),
      tint: each(() => [0, 0, 0]),
      added: each(() => [0, 0, 0]),
      tells: 0,
    },
  )
  const said = new Map<number, number>()
  const reads = Array.from({ length: HOLD_READS }, (_, i) => i)
  for (let y = 0; y * HOLD_TILE < render[1]; y++)
    for (let x = 0; x * HOLD_TILE < render[0]; x++) {
      for (const i of reads) parts.readWater(i, [x, y])
      for (const i of reads) parts.readLayers(i, [x, y])
      for (let lane = 0; lane < HOLD_TILE * HOLD_TILE; lane++) {
        const at = [
          x * HOLD_TILE + (lane % HOLD_TILE),
          y * HOLD_TILE + Math.floor(lane / HOLD_TILE),
        ]
        if (at[0]! < render[0] && at[1]! < render[1])
          said.set(
            at[1]! * render[0] + at[0]!,
            parts.holds(lane) | (parts.carried(lane, at) ? STAYS : 0),
          )
      }
    }
  const says = (bit: number) => (at: Texel) =>
    ((said.get(at[1]! * render[0] + at[0]!) ?? 0) & bit) !== 0
  return { held: says(HELD), stays: says(STAYS) }
}
