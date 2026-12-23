// The caustics of an image (`causticsPass.ts`): nothing made while they are off or have nothing to draw, the map drawn when the
// waves moved and only then, lent to the image that planned it alone, and all of it given back with the setting or the module.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { PagedShadowProjectionLight } from '../../shadows/engine.ts'
import { disposeViewStates, viewStateBytes } from '../../../frame/backend/state/viewState.ts'
import { commitSubmitted, destroyRetired } from '../../../gpu/core/frameRetire.ts'
import {
  WATER_CAUSTICS_PASS,
  WATER_CAUSTICS_REACH_PASS,
} from '../../../diagnostic/time/stage/passLabels.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { madeAlive } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import {
  encodeCaustics,
  imageCaustics,
  planImageCaustics,
  releaseCaustics,
  settleCaustics,
} from './causticsPass.ts'
import { lendWaterCaustics, planWaterCaustics } from './causticsLent.ts'
import { causticKit } from './causticKit.ts'
import { lendWaterRipples } from '../ripples/ripplesLent.ts'
import { ripplesFrontGroup } from '../ripples/ripples.ts'
import { CAUSTIC_DRAW_BINDINGS, CAUSTIC_REACH_AT, CAUSTIC_REACH_KEPT } from './layout.ts'
import { lookDown, sheet, wavesAt } from './plan.fixture.ts'

installGpuGlobals()
lendWaterCaustics(planImageCaustics)
lendWaterRipples(ripplesFrontGroup)

const suns = (type = 'directional') =>
  [{ type, direction: [0.48, -0.8, 0.36] }] as unknown as PagedShadowProjectionLight[]

/** A session on a fresh device whose view shows a pool, and the image drawn of it. */
function sessionOf(settings: Record<string, unknown> = { thinWaterCaustics: true }) {
  const gpu = fakeDevice(),
    device = gpu.device as unknown as GPUDevice
  const waves = wavesAt(0),
    { cam, projection, items } = lookDown([sheet([-3, 0, -3, 3, 0, 3], waves)])
  const texture = (format: GPUTextureFormat, layers?: number) =>
    device
      .createTexture({
        size: [640, 640],
        format,
        usage:
          GPUTextureUsage.TEXTURE_BINDING |
          (format === 'r32float' ? GPUTextureUsage.STORAGE_BINDING : 0),
      })
      .createView({ dimension: layers === undefined ? '2d-array' : '2d' })
  const context: Record<string, unknown> = { ...settings }
  const share = { device, depthView: texture('depth32float', 1), targetSize: [640, 640] },
    main = { gpu: share }
  const rt = {
    context,
    views: { main, active: main, persistent: [] },
    vis: {},
    gpu: share,
    run: { gate: { resourcesChanged() {} }, frame: 0 },
    blendState: { waterItems: items },
  } as unknown as WebgpuPagesRuntime
  /** The next image planned: what its sun's pass reads, none where nothing is drawn. */
  const ask = (lights = suns()) => {
    rt.run.frame++
    planWaterCaustics(rt, device, cam, projection, lights)
    settleCaustics(rt)
    return imageCaustics(rt)
  }
  /** The commands of the caustics the planned image records. */
  const image = () => {
    const before = gpu.commands.length
    const encoder = device.createCommandEncoder()
    encodeCaustics(rt, encoder)
    device.queue.submit([encoder.finish()])
    commitSubmitted(encoder)
    return gpu.commands.slice(before).filter((command) => command.includes(WATER_CAUSTICS_PASS))
  }
  /** What the sun's pass reads once the programs landed. */
  const landed = async () => {
    for (let tries = 0; tries < 50; tries++) {
      const read = ask()
      if (read) return read
      await new Promise((done) => setImmediate(done))
    }
    throw new Error('the programs never landed')
  }
  return { gpu, device, rt, context, waves, ask, image, landed }
}

/** The commands of an image that draws the map: whole, or once what the image shows of it is found. */
const WHOLE = [
  `render ${WATER_CAUSTICS_PASS}`,
  `render ${WATER_CAUSTICS_PASS}`,
  `compute ${WATER_CAUSTICS_PASS} levels`,
]
const DRAWN = [`compute ${WATER_CAUSTICS_PASS} reach`, ...WHOLE]

test('off, the default, the caustics make nothing on the device', () => {
  const session = sessionOf({})
  const made = session.gpu.commands.length
  assert.equal(session.ask(), undefined)
  assert.equal(session.gpu.commands.length, made)
  assert.equal(releaseCaustics(session.rt.gpu), false)
})

test('no sun, no caustics', async () => {
  const session = sessionOf()
  await session.landed()
  assert.equal(session.ask([]), undefined)
  assert.equal(session.ask(suns('spot')), undefined)
})

test('the map is drawn when the waves moved, and only then', async () => {
  const session = sessionOf()
  const read = await session.landed()
  assert.deepEqual(session.image(), DRAWN)
  assert.equal(session.ask(), read, 'one read a view, so that its group is kept')
  assert.deepEqual(session.image(), WHOLE, 'the waves stand still: drawn whole, once')
  session.ask()
  assert.deepEqual(session.image(), [], 'read as it stands')
  session.waves.waveModel.phase[0]! += 0.1
  session.ask()
  assert.deepEqual(session.image(), DRAWN)
})

test('an image that stands still draws every slice, and leaves how long each is kept as it was', async () => {
  const session = sessionOf()
  await session.landed()
  const { data } = session.gpu.buffers.find(({ label }) => label === WATER_CAUSTICS_REACH_PASS)!,
    words = new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4),
    { kept, turn, used } = CAUSTIC_REACH_AT
  assert.deepEqual([...words.subarray(kept, turn)], Array(8).fill(CAUSTIC_REACH_KEPT))
  session.image()
  // The slices no pixel showed for long, as the device leaves them, and its count of images.
  words.fill(0, used, turn)
  words[turn] = 41
  session.ask()
  assert.deepEqual(session.image(), WHOLE)
  assert.deepEqual([...words.subarray(used, kept)], [15, 15])
  assert.deepEqual([...words.subarray(kept)], [...Array(8).fill(0), 41])
})

test('an image that planned none reads none, whatever the image before drew', async () => {
  const session = sessionOf()
  await session.landed()
  session.rt.run.frame++
  assert.equal(imageCaustics(session.rt), undefined)
  assert.deepEqual(session.image(), [])
})

test('turned off, the caustics give back all they made', async () => {
  const session = sessionOf()
  await session.landed()
  session.image()
  const before = session.gpu.destroyed.length
  session.context.thinWaterCaustics = false
  assert.equal(session.ask(), undefined)
  destroyRetired(session.device)
  // The map, its samples, the two uniforms, the waves and what an image draws of the map.
  assert.equal(session.gpu.destroyed.length - before, 6)
  assert.equal(releaseCaustics(session.rt.gpu), false)
})

test('released at the close of its session, the caustics leave nothing on the device', async () => {
  const session = sessionOf()
  await session.landed()
  session.image()
  releaseCaustics(session.rt.gpu)
  destroyRetired(session.device)
  const left = madeAlive(session.gpu, (label) => !!label?.startsWith(WATER_CAUSTICS_PASS))
  assert.deepEqual(left, [])
})

test('its view closed, the caustics leave nothing on the device, nor in the bytes the view counts', async () => {
  const session = sessionOf()
  await session.landed()
  assert.ok(viewStateBytes(session.rt.gpu) > 13e6, 'the map and its samples counted')
  const before = session.gpu.destroyed.length
  disposeViewStates(session.rt.gpu)
  destroyRetired(session.device)
  assert.equal(session.gpu.destroyed.length - before, 6)
  assert.equal(viewStateBytes(session.rt.gpu), 0)
})

test('suns the sampled lighting lights show no pattern: none is planned, what was made is given back', async () => {
  const session = sessionOf()
  await session.landed()
  const before = session.gpu.destroyed.length
  Object.assign(session.context, { sampledLights: true, sampledLightsDirectional: false })
  assert.ok(session.ask(), 'the suns still lit by the pass that reads it')
  session.context.sampledLightsDirectional = true
  assert.equal(session.ask(), undefined)
  destroyRetired(session.device)
  assert.equal(session.gpu.destroyed.length - before, 6)
})

test('a view opened on a water that ripples: the pattern of the waves alone until the programs that add them landed', async () => {
  const session = sessionOf({ thinWaterCaustics: true, thinWaterRipples: true })
  Object.assign(session.rt.vis, { blendPipelines: { world: { ripples: true } } })
  // The programs that add the ripples never land.
  const rippled = causticKit(session.device, true).programs
  Object.defineProperty(rippled, 'ready', { get: () => false })
  assert.ok(await session.landed())
  assert.deepEqual(session.image(), DRAWN)
})

test('the ripples turned on: the pattern of the waves stays until the programs that add them landed', async () => {
  const session = sessionOf()
  await session.landed()
  session.context.thinWaterRipples = true
  Object.assign(session.rt.vis, { blendPipelines: { world: { ripples: true } } })
  const rippled = () =>
    session.gpu.bindGroups.some(({ entries }) => {
      const at = new Map([...entries].map(({ binding, resource }) => [binding, resource]))
      const waves = at.get(CAUSTIC_DRAW_BINDINGS.waves) as { buffer?: GPUBuffer } | undefined
      return (
        !!waves?.buffer?.label?.startsWith(WATER_CAUSTICS_PASS) &&
        at.has(CAUSTIC_DRAW_BINDINGS.sampler)
      )
    })
  for (let image = 0; image < 100 && !rippled(); image++) {
    session.waves.waveModel.phase[0]! += 0.1
    assert.ok(session.ask(), `image ${image}`)
    assert.ok(session.image().length, `image ${image} drawn`)
    await new Promise((done) => setImmediate(done))
  }
  assert.ok(rippled())
})
