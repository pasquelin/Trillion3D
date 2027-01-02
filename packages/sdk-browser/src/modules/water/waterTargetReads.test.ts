// What the water's programs read of the copy of the scene, and of the image it is made from, where the image lies in
// the corner of larger targets: the shipped WGSL run over textures whose margin holds no number, so that a read which
// touches it shows. Each pixel of the image reads its own place in the copy, whatever the copy's downsample.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { floats } from '../../../../../tests/kit/fakeDevice/fakeBuffers.ts'
import type { FakeBuffer } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { Mat } from '../../materials/texture/shaderRunMatrix.fixture.ts'
import { invertMatrix4 } from '../../../../math/src/matrix/matrix4Inverse.ts'
import { createDeferredView, ZERO_DIRECT } from '../../lighting/deferred/view.ts'
import { VIEW_LAYOUT } from '../../lighting/deferred/worldAtWgsl.ts'
import { encodePreLight } from '../../frame/render/preLight.ts'
import { viewProj } from '../../frame/backend/helpers.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { waterFogCopyShader } from './passes/waterFogCopyWgsl.ts'
import { WATER_COMMON_WGSL } from './waterCommonWgsl.ts'
import { waterCopyShader, waterMaskShader } from './kit.fixture.ts'
import { blendShader } from '../../blend/shader.ts'
import { waterWgsl } from './waterStageWgsl.ts'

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

/** The eye of the fog's test, over a floor at height zero, looking straight down. */
const EYE = [0, 8, 0]

/** The words of the lighting's view uniform as a frame leaves them, for the camera at `EYE` in a scene where nothing casts
 *  a contact shadow: the pre-light step stages the view, then the lighting writes it. */
function framedView() {
  const { device } = fakeDevice()
  const view = createDeferredView(device)
  viewProj.set([1.5, 0, 0, 0, 0, 0, 0, -1, 0, -2, 0, 0, 0, 0, 0.1, EYE[1]!])
  const staged = new Error('the view is staged')
  const rt = {
    gpu: { deferred: { setProjection: view.writeProjection } },
    lights: { store: { contacts: 0 } },
    // The depth's pyramid, the step after the view.
    vis: {
      get gpuHiz() {
        throw staged
      },
    },
  }
  const cam = { world: new Float64Array(16).fill(1), projection: viewProj, perspective: 1 }
  assert.throws(
    () => encodePreLight(rt as never, device, {} as never, cam as never, [], {} as never),
    staged,
  )
  const direct: number[] = [...ZERO_DIRECT]
  EYE.forEach((at, i) => (direct[5 + i] = at))
  const inverse = invertMatrix4(new Float64Array(16), viewProj)
  const clear = { r: 0, g: 0, b: 0, a: 0 }
  view.write(inverse, [...EYE, 1], VIEW[0]!, VIEW[1]!, clear, false, direct)
  const uniform = floats((view.buffer as unknown as FakeBuffer).data)
  const at = (word: number, count: number) => [...uniform.subarray(word, word + count)]
  return {
    inverseViewProjection: new Mat(at(VIEW_LAYOUT.at.inverseViewProjection, 16)),
    viewProjection: new Mat(at(VIEW_LAYOUT.at.viewProjection, 16)),
    viewport: at(VIEW_LAYOUT.at.viewport, 4),
    display: at(VIEW_LAYOUT.at.display, 4),
  }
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
    // The plane below rises by a metre a texel of the copy: a 45° slope where a texel covers a metre (an orthographic view), whatever
    // the water's; or four times the water's own slope, given a pixel of the image, where a texel covers nothing.
    for (const [axis, slope, refraction] of [0, 1].flatMap((axis) => [
      [axis, 0, [0, 0, 1, 0]] as const,
      [axis, 0.25 / factor, [0, 0, 0, 0]] as const,
    ])) {
      const plane: Plane = { size, filled: copied, axis }
      const low = inCopy.map((side) => GUARD / side)
      const run = shaderRun<{
        waterBehind: (uv: number[], surface: number, slope: number) => Record<string, unknown>
        waterBehindColor: (uv: number[], weights: unknown) => number[]
      }>(WATER_COMMON_WGSL, ['waterBehind', 'waterBehindColor'], {
        water: {
          scene: [...inCopy, ...size.map((side) => 1 / side)],
          ...{ modes: [0, 0, 0, factor], eye: [0, 1, 0, 0], refraction, filters: [0, 0, 0, 0] },
        },
        ...{ waterDepth: plane, waterColor: plane, waterMask: plane, waterPoint: null },
        textureGather: (_: number, from: Plane, __: unknown, uv: number[]) => gather(from, uv),
      })
      for (let pixel = 0; pixel < VIEW[axis]!; pixel++) {
        const uv = VIEW.map((side, i) => {
          const at = (i === axis ? pixel + 0.5 : side / 2) / side
          return Math.min(Math.max(at, low[i]!), 1 - low[i]!)
        })
        const behind = run.waterBehind(uv, 0, slope)
        const want = uv[axis]! * inCopy[axis]! + SHIFT + 0.5
        assert.ok(Math.abs((behind.depth as number) - want) < 1e-6, `${behind.depth} at ${pixel}`)
        for (const channel of run.waterBehindColor(uv, behind.weights))
          assert.ok(Math.abs(channel - want) < 1e-6, `${channel} at ${pixel}`)
      }
    }
  })

  test(`a pixel of the copy at 1/${factor} of the scene's colour is the mean of its own block of the image`, () => {
    // A sampler's bilinear read of an image whose colour curves across and down: no other
    // block, no other weight gives the mean.
    const colour = (x: number, y: number) =>
      x < 0 || y < 0 || x >= VIEW[0]! || y >= VIEW[1]! ? NaN : x * x + 100 * y * y
    const sampled = (uv: number[]) => {
      const at = uv.map((c, i) => c * TARGETS[i]! - 0.5),
        first = at.map((c) => Math.floor(c + 1e-9)),
        t = at.map((c, i) => Math.max(c - first[i]!, 0))
      let sum = 0
      for (const j of [0, 1])
        for (const i of [0, 1]) {
          const weight = (i ? t[0]! : 1 - t[0]!) * (j ? t[1]! : 1 - t[1]!)
          if (weight > 1e-9) sum += weight * colour(first[0]! + i, first[1]! + j)
        }
      return [sum, sum, sum, 1]
    }
    const run = shaderRun<{ fsWaterColorCopy: (position: number[]) => number[] }>(
      waterCopyShader(),
      ['fsWaterColorCopy'],
      {
        water: { modes: [0, 0, 0, factor], tiles: [6, 5, ...VIEW] },
        ...{ sceneColor: null, bilinear: null, textureDimensions: () => TARGETS },
        textureSampleLevel: (_: unknown, __: unknown, uv: number[]) => sampled(uv),
      },
    )
    for (let y = 0; y < copied[1]!; y++)
      for (let x = 0; x < copied[0]!; x++) {
        // The block's pixels the image holds: one column or one row of it at an odd side's end.
        const across = Array.from({ length: factor }, (_, i) => x * factor + i),
          down = Array.from({ length: factor }, (_, j) => y * factor + j)
        const block = down.flatMap((j) => across.map((i) => colour(i, j))).filter(Number.isFinite)
        const want = block.reduce((sum, value) => sum + value, 0) / block.length
        const [got] = run.fsWaterColorCopy([x + 0.5, y + 0.5, 0, 1])
        assert.ok(Math.abs(got! - want) < 1e-6 * (1 + want), `${got} for ${want} at ${x}, ${y}`)
      }
  })

  test(`the fog behind the water at 1/${factor} reads the surface of the image's own pixel`, () => {
    const read: number[][] = [],
      words = {},
      linear = {}
    const enough = new Error('read')
    const run = shaderRun<{ fsWaterFogCopy: (pixel: number[]) => unknown }>(
      waterFogCopyShader(false),
      ['fsWaterFogCopy'],
      {
        ...{ words, sceneLinear: linear, view: { viewport: [...VIEW, 0, 0] } },
        water: { fogs: [0, 1, 0, 1], filters: [0, 0, 0, 0] },
        textureDimensions: (of: object) => (of === words ? TARGETS : size),
        textureLoad: (of: object, at: number[]) => {
          if (of === linear) return [1]
          read.push(at)
          throw enough
        },
      },
    )
    for (let k = 0; k < copied[0]!; k++)
      assert.throws(() => run.fsWaterFogCopy([k + 0.5, 0.5, 0, 1]), enough)
    read.forEach(([x], k) =>
      assert.equal(x, Math.min(k * factor + factor - 1, VIEW[0]! - 1), `the copy's column ${k}`),
    )
  })

  test(`the fog behind the water at 1/${factor} is laid at the surface the copy holds`, () => {
    const words = {},
      view = framedView(),
      laid: number[][] = []
    const run = shaderRun<{ fsWaterFogCopy: (pixel: number[]) => unknown }>(
      waterFogCopyShader(false),
      ['fsWaterFogCopy'],
      {
        ...{ words, sceneLinear: {}, view, discard: undefined },
        water: { fogs: [0, 1, 0, 1], filters: [0, 0, 0, 0] },
        textureDimensions: (of: object) => (of === words ? TARGETS : size),
        // A lit surface, on the floor: the clip w of a point is its depth under the eye.
        textureLoad: (of: object) => (of === words ? [1, 0, 0, 0] : [EYE[1]!, 0, 0, 0]),
        fogOpaque: (point: number[], eye: number[]) => {
          laid.push(point)
          assert.deepEqual([...eye], EYE)
          return [0, 0, 0, 1]
        },
        preExposed: (light: number[]) => light,
      },
    )
    const [across, down] = copied as [number, number]
    for (let k = 0; k < across; k++) run.fsWaterFogCopy([k + 0.5, down - 0.5, 0, 1])
    assert.equal(laid.length, across)
    laid.forEach(([x, y, z], k) => {
      const [px, py] = [k, down - 1].map((at, i) => Math.min((at + 1) * factor, VIEW[i]!) - 0.5)
      const want = [
        (((px! / VIEW[0]!) * 2 - 1) * EYE[1]!) / 1.5,
        0,
        (((py! / VIEW[1]!) * 2 - 1) * EYE[1]!) / 2,
      ]
      ;[x, y, z].forEach((c, i) =>
        assert.ok(Math.abs(c! - want[i]!) < 1e-3, `${[x, y, z]} for ${want} at ${k}`),
      )
    })
  })
}

test("the refraction's mask is read at the pixel's own place, in targets of odd sides under a halved copy", () => {
  const view = [42, 35],
    size = [45, 37],
    maskAt: number[][] = []
  const waterMask = {},
    halved = size.map((side) => ceilDiv(side, 2))
  const { waterBehind } = shaderRun<{
    waterBehind: (uv: number[], d: number, s: number) => object
  }>(WATER_COMMON_WGSL, ['waterBehind'], {
    water: {
      scene: [...view.map((side) => side / 2), ...halved.map((side) => 1 / side)],
      ...{ modes: [0, 1, 0, 2], eye: [0, 0, 0, 1] },
      ...{ refraction: [0, 0, 0, 0], filters: [0, 0, 0, 0] },
    },
    ...{ waterDepth: {}, waterMask, waterPoint: null },
    textureDimensions: () => size,
    textureGather: (_: number, from: object, __: unknown, uv: number[]) => {
      if (from === waterMask) maskAt.push(uv)
      return [1, 1, 1, 1]
    },
  })
  for (let pixel = 1; pixel < view[0]! - 1; pixel++) {
    const place = [pixel + 0.5, 17.5]
    waterBehind(
      place.map((at, i) => at / view[i]!),
      0,
      0,
    )
    maskAt.at(-1)!.forEach((at, i) => {
      const read = at * size[i]!
      assert.ok(Math.abs(read - place[i]! - 2 * SHIFT) < 1e-6, `${read} for ${place[i]}`)
    })
  }
})

for (const [entry, text] of [
  ['fsWaterMask', waterMaskShader()],
  ['fsWaterComposite', blendShader({}, { water: waterWgsl({}) })],
] as const)
  test(`${entry} reads the image's last pixel for a derivative taken past it, never the margin`, () => {
    let read: number[] = []
    const enough = new Error('read')
    const run = shaderRun<Record<string, (position: number[]) => unknown>>(text, [entry], {
      water: { tiles: [6, 5, ...VIEW], modes: [0, 0, 0, 1] },
      uni: { viewport: VIEW },
      ...{ waterDepthTexture: null, discard: undefined },
      dpdxFine: () => [0, 0, 0],
      dpdyFine: () => [0, 0, 0],
      textureLoad: (_: unknown, at: number[]) => {
        read = at
        throw enough
      },
    })
    for (const [at, want] of [
      [
        [3.5, 7.5],
        [3, 7],
      ],
      [
        [45.5, 37.5],
        [44, 36],
      ],
    ] as const) {
      assert.throws(() => run[entry]!([...at, 0, 1]), enough)
      assert.deepEqual([...read], want)
    }
  })
