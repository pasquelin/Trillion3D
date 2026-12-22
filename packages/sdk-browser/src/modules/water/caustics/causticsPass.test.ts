// The caustics' pass over an image (`causticContributor`): nothing made while they are off or have nothing to draw, the map
// drawn when the waves moved and only then, and all of it given back with the setting or the module.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { MaskContributor, PagedShadowProjectionLight } from '../../shadows/engine.ts'
import { commitSubmitted, destroyRetired } from '../../../gpu/core/frameRetire.ts'
import { WATER_CAUSTICS_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { causticContributor, releaseCaustics } from './causticsPass.ts'
import { lookDown, sheet, wavesAt } from './plan.fixture.ts'

installGpuGlobals()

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
  const rt = {
    context,
    gpu: { device, depthView: texture('depth32float', 1), targetSize: [640, 640] },
    run: { gate: { resourcesChanged() {} } },
    blendState: { waterItems: items },
  } as unknown as WebgpuPagesRuntime
  const mask = texture('r32float')
  const ask = (lights = suns()) => causticContributor(rt, device, cam, projection, lights)
  /** The commands of the caustics an image of `contributor` records. */
  const image = (contributor: MaskContributor) => {
    const before = gpu.commands.length
    const encoder = device.createCommandEncoder()
    contributor.sun!(encoder, suns(), 1, mask)
    device.queue.submit([encoder.finish()])
    commitSubmitted(encoder)
    return gpu.commands.slice(before).filter((command) => command.endsWith(WATER_CAUSTICS_PASS))
  }
  /** The contributor once its programs landed. */
  const landed = async () => {
    for (let tries = 0; tries < 50; tries++) {
      const contributor = ask()
      if (contributor) return contributor
      await new Promise((done) => setImmediate(done))
    }
    throw new Error('the programs never landed')
  }
  return { gpu, device, rt, context, waves, ask, image, landed }
}

const DRAWN = [
  `render ${WATER_CAUSTICS_PASS}`,
  `render ${WATER_CAUSTICS_PASS}`,
  `compute ${WATER_CAUSTICS_PASS}`,
]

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

test('the map is drawn when the waves moved, laid at each image, and moves the held projection', async () => {
  const session = sessionOf()
  const contributor = await session.landed()
  const first = contributor.holdKey
  assert.ok(first > 0)
  assert.deepEqual(session.image(contributor), DRAWN)
  assert.equal(session.ask(), contributor)
  assert.equal(contributor.holdKey, first, 'nothing moved: the projection may stay held')
  assert.deepEqual(session.image(contributor), DRAWN.slice(2), 'laid from the map as it stands')
  session.waves.waveModel.phase[0]! += 0.1
  session.ask()
  assert.notEqual(contributor.holdKey, first)
  assert.deepEqual(session.image(contributor), DRAWN)
})

test('turned off, the caustics give back all they made', async () => {
  const session = sessionOf()
  session.image(await session.landed())
  const before = session.gpu.destroyed.length
  session.context.thinWaterCaustics = false
  assert.equal(session.ask(), undefined)
  destroyRetired(session.device)
  // The map, its samples, the two uniforms and the waves.
  assert.equal(session.gpu.destroyed.length - before, 5)
  assert.equal(releaseCaustics(session.rt.gpu), false)
})
