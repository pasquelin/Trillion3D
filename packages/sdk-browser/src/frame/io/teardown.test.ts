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

installGpuGlobals()

/** A session of the quad scene on `device`, prepared and drawn `frames` times. */
async function drawnSession(device: GPUDevice, frames: number) {
  const scene = quadScene()
  const rt = createWebgpuPagesRuntime({
    textureCaches: createTextureCaches(createPageCache()),
    ...scene,
    metadata: { ...scene.metadata, ...MANIFEST_IDENTITY },
    gpuDevice: device,
    maxResidentPages: 2,
    viewport: [64, 64],
  })
  await prepareWebgpuBackend(rt, device)
  for (let k = 0; k < frames; k++) {
    renderWebgpuPages(rt, camera())
    await flushWebgpuPages(rt, { image: false })
  }
  return { rt, scene }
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
 *  words, and the stand-ins its passes make once on its device and keep for its life. Anything else
 *  the sweep finds is a resource a teardown forgot. */
const SWEPT_BY_DESIGN = new Set([
  'Trillion3D zero words',
  'Trillion3D no rect light picture',
  'Trillion3D no modulation',
  'Trillion3D graph frame',
  'Trillion3D scene downsample empty',
  'Trillion3D blue noise',
  'Trillion3D cut pyramid levels',
  'Trillion3D no sky light',
  'Trillion3D no sky light harmonics',
  'Trillion3D no cloud shade',
  'Trillion3D no cloud shade block',
])

test('a session drawn then torn down leaves nothing its teardown forgot', async () => {
  const gpu = fakeDevice({ limits: SHADOW_LIMITS })
  const ledger = installGpuDeviceLedger(gpu.device)
  const { rt, scene } = await drawnSession(gpu.device, 3)
  const made = Object.keys(ledger.snapshot().byLabel)
  for (const label of ['Trillion3D TAA measures view', 'Trillion3D hair velocity rule'])
    assert.ok(made.includes(label), `${label} made`)
  await disposeWebgpuPages(rt)
  const forgotten = ledger.sweep().filter((label) => !SWEPT_BY_DESIGN.has(label))
  assert.deepEqual(forgotten, [])
  scene.geometry.dispose()
  scene.material.dispose()
})
