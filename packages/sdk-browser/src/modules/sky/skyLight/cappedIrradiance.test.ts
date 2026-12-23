// The sky's diffuse light held as a view probe holds a ray (`cappedIrradiance.ts`, #1740), summed and read by the shipped text run in JavaScript: under a sky whose
// picture holds a sun five times as strong as the sky, a probe whose rays miss the disk meets the open sky's light, and the held sum says the same; the
// light the lighting reads keeps the sun. Mutants, each red: the texel not held, held by a channel but the strongest, held without the light's colour.
import test from 'node:test'
import assert from 'node:assert/strict'
import { wgslModule } from '../../../../../math/src/wgsl/assemble.ts'
import { stepUntil } from '../../../../../../tests/kit/turns.ts'
import { shaderRun } from '../../../materials/texture/shaderRun.fixture.ts'
import { CAPPED_IRRADIANCE_CODE, CAPPED_IRRADIANCE_ENTRY } from './cappedIrradiance.ts'
import { capturing } from './captureParked.fixture.ts'
import { IRRADIANCE_CODE, IRRADIANCE_ENTRIES } from './irradianceWgsl.ts'
import { HARMONICS_SET_VECTORS } from './layout.ts'
import { skyLightCappedWgsl } from './read.ts'

const THREADS = 64
const SKY = 0.5
/** A light's intensity: the cube holds its radiance over it. */
const COLOUR = 4
/** The most a probe's ray holds, `viewProbeMaxRayIntensity` by default. */
const MOST = 10

/** A light whose cube is given, or the backdrop's picture. */
const SPECIFIED = {
  sourceType: 'specifiedCubemap',
  realTimeCapture: false,
  skyDistanceThreshold: 150000,
  sourceCubemapAngle: 0,
}

/** The set `code` writes from a sky of `SKY` with a sun over one texel of the grid, straight up, of `sun` times the open sky's irradiance. */
function summed(code: string, entry: string, sun: number, vectors: number[][]) {
  const sums: number[][][] = [],
    weights: number[] = []
  // The texel of the grid beside the axis, and the share of the sphere it stands for.
  const inSun = (d: number[]) => d[1]! > 0.998 && d[0]! > 0 && d[2]! > 0
  const strong = (sun * Math.PI * SKY) / (4 / (32 * 32))
  const run = shaderRun<Record<string, (id: number[]) => void>>(code, [entry], {
    ...{ sums, weights, irradiance: vectors, source: 0, cubeSampler: 0 },
    block: { mip: 0, cap: [COLOUR / MOST, COLOUR / MOST, COLOUR / MOST] },
    textureSampleLevel: (_: number, __: number, d: number[]) => {
      const light = (SKY + (inSun(d) ? strong : 0)) / COLOUR
      return [light, light, light, 1]
    },
    sumThreads(at: number) {
      if (at > 0) return
      for (let other = 1; other < THREADS; other++) {
        sums[other]!.forEach((term, k) => term.forEach((c, i) => (sums[0]![k]![i]! += c)))
        weights[0]! += weights[other]!
      }
    },
  })
  for (let at = THREADS - 1; at >= 0; at--) run[entry]!([at % 8, Math.floor(at / 8), 0])
}

/** The irradiance of a surface that looks along `n`, held and as the lighting reads it. */
function irradiance(sun: number, n: number[]) {
  const vectors = Array.from({ length: HARMONICS_SET_VECTORS }, () => [0, 0, 0, 0])
  summed(IRRADIANCE_CODE, IRRADIANCE_ENTRIES.captured, sun, vectors)
  summed(CAPPED_IRRADIANCE_CODE, CAPPED_IRRADIANCE_ENTRY, sun, vectors)
  const text = wgslModule(skyLightCappedWgsl({ group: 0, harmonics: 0, params: 1 }))
  const read = shaderRun<
    Record<'skyLightCappedIrradiance' | 'skyLightIrradiance', (n: number[]) => number[]>
  >(text, ['skyLightCappedIrradiance', 'skyLightIrradiance'], {
    skyHarmonics: vectors,
    sceneToCube: (d: number[]) => d,
    skyLight: { colour: [COLOUR, COLOUR, COLOUR, 1], levels: [1, 0, 0, 0] },
  })
  return { held: read.skyLightCappedIrradiance(n)[0]!, lit: read.skyLightIrradiance(n)[0]! }
}

test('a strong sun in the sky’s picture weighs in the held sum as little as in the probes’ rays', () => {
  const open = Math.PI * SKY
  for (const n of [
    [0, 1, 0],
    [0.6, 0.8, 0],
    [1, 0, 0],
  ]) {
    const { held, lit } = irradiance(5, n)
    assert.ok(held / open < 1.03, `${n}: ${held / open} of the open sky`)
    assert.ok(held / open > 0.99, `${n}: ${held / open} of the open sky`)
  }
  assert.ok(irradiance(5, [0, 1, 0]).lit / open > 4, 'the lighting keeps the sun')
})

test('a sky under the held intensity is the same in both sums', () => {
  const { held, lit } = irradiance(0, [0, 1, 0])
  assert.ok(
    Math.abs(held - lit) < 1e-6 && Math.abs(lit / (Math.PI * SKY) - 1) < 1e-3,
    `${held} ${lit}`,
  )
})

// A real-time capture over the backdrop, the backdrop's picture taken by a specified cubemap, sliced or whole: the four that keep a cube at rest.
for (const realTime of [true, false])
  for (const sliced of [true, false])
    test(`the held sum is made for a mirror alone, and again as the cap moves alone: real time ${realTime}, sliced ${sliced}`, async () => {
      let told = 0
      const { kit, capture, frame, work } = capturing(
        realTime ? { realTimeCapture: true } : SPECIFIED,
        { sliced, landed: () => told++ },
      )
      await stepUntil(() => capture.ready, 40, frame)
      const sums = () =>
        kit.dispatches.filter(({ entryPoint }) => entryPoint === CAPPED_IRRADIANCE_ENTRY).length
      const rest = async (rayCap?: [number, number, number]) => {
        for (let image = 0; image < 80; image++) await frame(undefined, { rayCap })
        const done = work()
        await frame(undefined, { rayCap })
        assert.equal(work(), done, 'at rest')
      }
      await rest()
      assert.ok(work() > 0, 'the cube made')
      assert.equal(sums(), 0, 'no mirror')
      await rest([0.1, 0.1, 0.1])
      const first = sums()
      assert.ok(first > 0, 'a first mirror')
      const [before, heard] = [work(), told]
      await rest([0.2, 0.2, 0.2])
      assert.equal(sums() - first, 1, 'the cap moved')
      assert.equal(work() - before, 1, 'the sum alone, no face, mip nor filter')
      assert.equal(told - heard, 1, 'told once')
    })

test('the host’s cube and the one it blends to are both summed again under a cap that moved', async () => {
  const { kit, capture, frame } = capturing(SPECIFIED)
  const cube = () =>
    kit.device.createTexture({
      size: [16, 16, 6],
      format: 'rgba16float',
      usage: GPUTextureUsage.TEXTURE_BINDING,
    })
  const given = {
    backdrop: undefined,
    cubemap: cube(),
    blend: { destination: cube(), fraction: 0.5 },
  }
  const sums = () =>
    kit.dispatches.filter(({ entryPoint }) => entryPoint === CAPPED_IRRADIANCE_ENTRY).length
  const rest = async (cap: number) => {
    for (let image = 0; image < 30; image++)
      await frame(undefined, { ...given, rayCap: [cap, cap, cap] })
  }
  await stepUntil(
    () => capture.ready,
    40,
    () => rest(0.1),
  )
  await rest(0.1)
  const before = sums()
  await rest(0.1)
  assert.equal(sums(), before, 'at rest')
  await rest(0.2)
  assert.equal(sums() - before, 2, 'the source, then the destination')
})

test('a captured scene keeps its faces as the cap moves: its sum alone is made again', async () => {
  const { kit, capture, frame, work, base, part } = capturing({
    ...SPECIFIED,
    sourceType: 'capturedScene',
  })
  const over = (cap: number) => ({ backdrop: undefined, rayCap: [cap, cap, cap] as const })
  await stepUntil(
    () => capture.ready,
    40,
    () => frame(undefined, over(0.1)),
  )
  const input = { ...base, width: 16, position: [0, 0, 0], atmosphere: true, part, lit: 1 }
  const host = { captureHdrViews: async () => {} }
  await stepUntil(
    () => capture.sceneDue({ ...input } as never),
    40,
    () => frame(undefined, over(0.1)),
  )
  await capture.captureScene(host, input as never)
  assert.ok(capture.read(), 'captured')
  await frame(undefined, over(0.1))
  const before = work()
  await frame(undefined, over(0.2))
  await frame(undefined, over(0.2))
  assert.equal(work() - before, 1)
  assert.equal(kit.dispatches.at(-1)!.entryPoint, CAPPED_IRRADIANCE_ENTRY)
})
