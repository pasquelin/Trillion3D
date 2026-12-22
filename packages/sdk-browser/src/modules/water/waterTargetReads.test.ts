// What the water's programs read of the copy of the scene, and of the image it is made from, where the image lies in
// the corner of larger targets: the shipped WGSL run over textures whose margin holds no number, so that a read which
// touches it shows. Each pixel of the image reads its own place in the copy, whatever the copy's downsample.
import test from 'node:test'
import assert from 'node:assert/strict'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { fogBehindWaterWgsl } from '../../lighting/fog/fogPassWgsl.ts'
import { WATER_COMMON_WGSL } from './waterCommonWgsl.ts'
import { waterCopyShader } from './kit.fixture.ts'

/** The image, whose sides are no multiple of eight, and the targets it lies in the corner of. */
const VIEW = [45, 37],
  TARGETS = [48, 40]
/** The guard band of the copy's safe range (`writeWaterParams`), and the shift the gather's place takes. */
const GUARD = 0.55,
  SHIFT = 0.5 / 256

interface Plane {
  size: number[]
  filled: number[]
  axis: number
}

/** The texel of `plane` at (`x`, `y`): its place along the plane's axis, no number past what was drawn. */
const texel = ({ filled, axis }: Plane, x: number, y: number) =>
  x < 0 || y < 0 || x >= filled[0]! || y >= filled[1]! ? NaN : [x, y][axis]! + 1

/** The four texels a gather at `uv` reads of `plane`, in its order. */
function gather(plane: Plane, uv: readonly number[]) {
  const [x, y] = uv.map((c, i) => Math.floor(c * plane.size[i]! - 0.5)) as [number, number]
  return [
    [x, y + 1],
    [x + 1, y + 1],
    [x + 1, y],
    [x, y],
  ].map(([i, j]) => texel(plane, i!, j!))
}

for (const factor of [1, 2]) {
  const copied = VIEW.map((side) => ceilDiv(side, factor)),
    size = TARGETS.map((side) => ceilDiv(side, factor))
  const inCopy = VIEW.map((side) => side / factor)

  test(`every pixel of the image reads its own place in the copy at 1/${factor}, never the margin`, () => {
    for (const axis of [0, 1]) {
      const plane: Plane = { size, filled: copied, axis }
      const low = inCopy.map((side) => GUARD / side)
      const run = shaderRun<{
        waterBehind: (uv: number[], surface: number, slope: number) => Record<string, unknown>
        waterBehindColor: (uv: number[], weights: unknown) => number[]
      }>(WATER_COMMON_WGSL, ['waterBehind', 'waterBehindColor'], {
        water: { scene: [...inCopy, ...size.map((side) => 1 / side)], modes: [0, 0, 0, factor] },
        ...{ waterDepth: plane, waterColor: plane, waterMask: plane, waterPoint: null },
        textureGather: (_: number, from: Plane, __: unknown, uv: number[]) => gather(from, uv),
      })
      for (let pixel = 0; pixel < VIEW[axis]!; pixel++) {
        const uv = VIEW.map((side, i) => {
          const at = (i === axis ? pixel + 0.5 : side / 2) / side
          return Math.min(Math.max(at, low[i]!), 1 - low[i]!)
        })
        const behind = run.waterBehind(uv, 0, 0)
        const want = uv[axis]! * inCopy[axis]! + SHIFT + 0.5
        assert.ok(Math.abs((behind.depth as number) - want) < 1e-6, `${behind.depth} at ${pixel}`)
        for (const channel of run.waterBehindColor(uv, behind.weights))
          assert.ok(Math.abs(channel - want) < 1e-6, `${channel} at ${pixel}`)
      }
    }
  })

  test(`the copy at 1/${factor} of the scene's colour samples the image, held to its last pixel's centre`, () => {
    const places: number[][] = []
    const run = shaderRun<{ fsWaterColorCopy: (position: number[]) => number[] }>(
      waterCopyShader(),
      ['fsWaterColorCopy'],
      {
        water: { modes: [0, 0, 0, factor], tiles: [6, 5, ...VIEW] },
        ...{ sceneColor: null, bilinear: null, textureDimensions: () => TARGETS },
        textureSampleLevel: (_: unknown, __: unknown, uv: number[]) => {
          places.push(uv.map((c, i) => c * TARGETS[i]!))
          return [0, 0, 0, 0]
        },
      },
    )
    for (let k = 0; k < copied[0]!; k++)
      run.fsWaterColorCopy([k + 0.5, Math.min(k, copied[1]! - 1) + 0.5, 0, 1])
    places.forEach(([x, y], k) => {
      assert.ok(Math.abs(x! - Math.min((k + 1) * factor, VIEW[0]! - 0.5)) < 1e-9, `${x} at ${k}`)
      assert.ok(y! <= VIEW[1]! - 0.5)
    })
  })

  test(`the fog behind the water at 1/${factor} reads the surface of the image's own pixel`, () => {
    const read: number[][] = [],
      words = {},
      linear = {}
    const enough = new Error('read')
    const run = shaderRun<{ fogBehindWaterMain: (pixel: number[]) => unknown }>(
      fogBehindWaterWgsl(false),
      ['fogBehindWaterMain'],
      {
        ...{ words, waterLinearDepth: linear, view: { viewport: [...VIEW, 0, 0] } },
        textureDimensions: (of: object) => (of === words ? TARGETS : size),
        textureLoad: (_: object, at: number[]) => {
          read.push(at)
          throw enough
        },
      },
    )
    for (let k = 0; k < copied[0]!; k++)
      assert.throws(() => run.fogBehindWaterMain([k + 0.5, 0.5, 0, 1]), enough)
    read.forEach(([x], k) =>
      assert.equal(x, Math.min(k * factor + factor - 1, VIEW[0]! - 1), `the copy's column ${k}`),
    )
  })
}
