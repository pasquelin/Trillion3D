// A session's teardown on the world's device, which outlives it: whatever one of its steps threw,
// every step runs, its encoders settle and what it retired goes; a teardown leaves nothing on the
// device its handle made but what is held by design.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { SHADOW_LIMITS, camera, quadScene } from '../backend/testScenes.fixture.ts'
import { MANIFEST_IDENTITY } from '../../session/engine/pagesEngine.fixture.ts'
import { createWebgpuPagesRuntime } from '../backend/runtime.ts'
import { prepareWebgpuBackend } from '../prepare/prepare.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { flushWebgpuPages } from '../render/flush.ts'
import { disposeWebgpuPages } from './metrics.ts'
import { retire, retireBacklog } from '../../gpu/core/frameRetire.ts'
import { opened } from '../../gpu/core/frameRetire.fixture.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { holdDeviceTenure } from '../../gpu/core/deviceTenure.ts'
import { EffectChain } from '../../../../sdk-core/src/world/effect/chain.ts'
import { Bloom } from '../../../../sdk-core/src/world/effect/bloom.ts'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { SUN } from '../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import { families } from '../../session/host/families.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'

installGpuGlobals()

/** A session of the quad scene on `device`, `context` over its own, prepared and drawn `frames`
 *  times. */
async function drawnSession(
  device: GPUDevice,
  frames: number,
  context: Partial<EngineContext> = {},
) {
  const scene = quadScene()
  const rt = createWebgpuPagesRuntime({
    textureCaches: createTextureCaches(createPageCache()),
    ...scene,
    metadata: { ...scene.metadata, ...MANIFEST_IDENTITY },
    gpuDevice: device,
    maxResidentPages: 2,
    viewport: [64, 64],
    ...context,
  })
  await prepareWebgpuBackend(rt, device)
  await drawFrames(rt, frames)
  return { rt, scene }
}

/** `frames` images of `rt` drawn, each flushed. */
async function drawFrames(rt: WebgpuPagesRuntime, frames: number) {
  for (let k = 0; k < frames; k++) {
    renderWebgpuPages(rt, camera())
    await flushWebgpuPages(rt, { image: false })
  }
}

test('a teardown step that throws leaves no encoder of the session open, nor anything it retired', async () => {
  const gpu = fakeDevice({ limits: SHADOW_LIMITS })
  const { rt, scene } = await drawnSession(gpu.device, 1)
  // An encoder of the session still open, and a table it replaced meanwhile.
  opened(gpu.device)
  const table = gpu.device.createBuffer({
    label: 'Trillion3D replaced table',
    size: 64,
    usage: GPUBufferUsage.STORAGE,
  })
  retire(gpu.device, table)
  rt.services.residency.quietPending = () => {
    throw new Error('a teardown step failed')
  }
  // Refused once every step ran, never at once: the caller's sweep is still attached to it.
  const closing = disposeWebgpuPages(rt)
  assert.ok(closing instanceof Promise)
  assert.deepEqual(retireBacklog(gpu.device), {
    retired: 0,
    open: 0,
    oldestOpenSubmits: null,
    orphaned: 0,
  })
  assert.ok(
    gpu.destroyed.some(({ label }) => label === 'Trillion3D replaced table'),
    'what it retired is destroyed',
  )
  assert.equal(rt.gpu.cache, undefined, 'the steps after the one that threw ran')
  await assert.rejects(closing, /a teardown step failed/)
  scene.geometry.dispose()
  scene.material.dispose()
})

/** What a torn-down session's handle may still hold, swept with it (`sweepSession`): its zero
 *  words. The stand-ins its passes bind are the device's tenure's, destroyed once the last holder
 *  of the device lets it go (`deviceTenure.ts`); anything else the sweep finds is a resource a
 *  teardown forgot. */
const SWEPT_BY_DESIGN = new Set(['Trillion3D zero words'])

test('a session drawn then torn down leaves nothing its teardown forgot', async () => {
  const gpu = fakeDevice({ limits: SHADOW_LIMITS })
  const ledger = installGpuDeviceLedger(gpu.device)
  // The world that holds the device across its sessions: its stand-ins end with it.
  const tenure = holdDeviceTenure(gpu.device)
  const { rt, scene } = await drawnSession(gpu.device, 3)
  const made = Object.keys(ledger.snapshot().byLabel)
  for (const label of ['Trillion3D TAA measures view', 'Trillion3D hair velocity rule'])
    assert.ok(made.includes(label), `${label} made`)
  await disposeWebgpuPages(rt)
  tenure()
  const forgotten = ledger.sweep().filter((label) => !SWEPT_BY_DESIGN.has(label))
  assert.deepEqual(forgotten, [])
  scene.geometry.dispose()
  scene.material.dispose()
})

// Behaviour: a session whose image goes through a bloom (`EffectChain`) leaves nothing its teardown
// forgot either: the bloom's composite gives its look back with the bloom (`createComposite`'s
// `release`), where the uniform it blends the glow by stayed for the handle's sweep at every close.
// The image shows its chain once lit and finished — a lamp in the scene (`effectsShown`) — and the
// chain's code arrived, which a frame that draws it waits for; its kinds are asked at prepare.
test('a session drawn through a bloom then torn down leaves nothing its teardown forgot', async () => {
  await families.effects.load()
  const gpu = fakeDevice({ limits: SHADOW_LIMITS })
  const ledger = installGpuDeviceLedger(gpu.device)
  const tenure = holdDeviceTenure(gpu.device)
  const sceneLights = createSceneLightStore()
  sceneLights.add(SUN)
  const effects = new EffectChain().add(new Bloom())
  const { rt, scene } = await drawnSession(gpu.device, 1, { effects, sceneLights })
  const drew = () => 'Trillion3D bloom' in ledger.snapshot().byLabel
  await rt.gpu.effects?.settled()
  // Its kind landed, the next images draw it: a few, at most, while what they bind lands.
  for (let k = 0; k < 16 && !drew(); k++) await drawFrames(rt, 1)
  assert.ok(drew(), 'the bloom drew')
  await disposeWebgpuPages(rt)
  tenure()
  assert.deepEqual(
    ledger.sweep().filter((label) => !SWEPT_BY_DESIGN.has(label)),
    [],
  )
  scene.geometry.dispose()
  scene.material.dispose()
})
