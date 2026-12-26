// The pass that holds the bed's texels beside something else (`placeHoldWgsl.ts`), run in JavaScript over a whole image from its shipped
// text: each tile's texels read, then its layers, then each texel's answer, as the barriers part them.
import { REJECTION_BITS } from './rejectionBits.ts'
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
  carried: (at: Texel, own: number, surface: Texel) => boolean
  bedSlides: () => boolean
  surfaceVector: (at: Texel, own: number) => Texel
  vectorOwn: (at: Texel, own: number) => boolean
  encodeOwnVector: (vector: Texel, own: boolean) => number
}

/** The program, and what a workgroup's own memory is at its start. */
const PROGRAM = `${placeHoldShader()}
fn begun(){atomicStore(&tells,0u);atomicStore(&laid,0u);}`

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
  const layered = !!(image.translucency ?? image.modulation ?? image.tint ?? image.added)
  let sampled = 0
  const parts: Parts = shaderRun<Parts>(
    PROGRAM,
    [
      'begun',
      'readWater',
      'readLayers',
      'holds',
      'carried',
      'bedSlides',
      'surfaceVector',
      'vectorOwn',
      'encodeOwnVector',
    ],
    {
      view: {
        render: [...render, 1 / render[0], 1 / render[1]],
        resurrection: [0, 0, ...(drawn ?? [0, 0])],
        // A still image: the view's word of the refraction is 0 there, whatever a glass bends.
        layers: [0, 0, 0, 0],
        // No camera moves: the surface's vector is none.
        draws: [0, 1, 0, 0],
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
      depth: { size: render, load: (at: number[]) => image.depth?.(at)[0] ?? 0.5 },
      rejection: {
        load: (at: number[]) => {
          const a = image.resurrected?.(at) ? REJECTION_BITS.resurrected / 255 : 0
          return Object.assign([0, 0, 0, a], { a })
        },
      },
      vectors: {
        size: image.vector ? render : [1, 1],
        load: (at: number[]) => [parts.encodeOwnVector(image.vector?.(at) ?? [0, 0], true)],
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
        const stays =
          parts.bedSlides() &&
          layered &&
          (wet[own]! & 3) === 2 &&
          ((told[lane]! & STAYS) !== 0 || parts.carried(at, own, parts.surfaceVector(at, own)))
        const kept = stays && parts.vectorOwn(at, own) ? STAYS : 0
        said.set(at[1]! * render[0] + at[0]!, (told[lane]! & HELD) | kept)
      }
    }
  const says = (bit: number) => (at: Texel) =>
    ((said.get(at[1]! * render[0] + at[0]!) ?? 0) & bit) !== 0
  return { held: says(HELD), stays: says(STAYS), sampled }
}
