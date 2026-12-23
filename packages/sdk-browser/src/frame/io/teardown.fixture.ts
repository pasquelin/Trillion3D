// Sessions drawn then torn down on the world's device, for the teardown's tests (`teardown.test.ts`).
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { SHADOW_LIMITS, camera, quadScene } from '../backend/testScenes.fixture.ts'
import { MANIFEST_IDENTITY } from '../../session/engine/pagesEngine.fixture.ts'
import { createWebgpuPagesRuntime } from '../backend/runtime.ts'
import { prepareWebgpuBackend } from '../prepare/prepare.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { flushWebgpuPages } from '../render/flush.ts'
import { disposeWebgpuPages } from './metrics.ts'
import { retireBacklog } from '../../gpu/core/frameRetire.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { installGpuDeviceLedger, type GpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { holdDeviceTenure } from '../../gpu/core/deviceTenure.ts'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { SUN } from '../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import { families } from '../../session/host/families.ts'
import type { SceneEnvironment } from '../../../../sdk-core/src/scene/core/environment.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { stepUntil } from '../../../../../tests/kit/turns.ts'

/** A session of `scene` on `device`, `context` over its own, prepared and drawn `frames` times. */
export async function drawnSession(
  device: GPUDevice,
  frames: number,
  context: Partial<EngineContext> = {},
  scene = quadScene(),
) {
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
export async function drawFrames(rt: WebgpuPagesRuntime, frames: number) {
  for (let k = 0; k < frames; k++) {
    renderWebgpuPages(rt, camera())
    await flushWebgpuPages(rt, { image: false })
  }
}

/** What a lit session draws besides the quad: `context` over its own, the `scene` it draws, the
 *  `environment` it is lit in, and what is `given` it once prepared — its sky. */
type Lit = {
  context?: Partial<EngineContext>
  scene?: ReturnType<typeof quadScene>
  environment?: SceneEnvironment
  given?: (rt: WebgpuPagesRuntime) => void
  /** What the session goes through between its last kind made and its teardown. */
  lived?: (rt: WebgpuPagesRuntime, gpu: ReturnType<typeof fakeDevice>) => Promise<void>
  /** What makes a step of the teardown throw, set on the device and its ledger before the session. */
  rigged?: (device: GPUDevice, ledger: GpuDeviceLedger) => void
}

/**
 * What a lit session leaves once torn down: the sun over its scene — the image lit and finished,
 * so it shows its chain (`effectsShown`), its air and its fog —, drawn until each of `kinds`, a
 * resource named by its label, is made (sixteen images at most, once what the first bound
 * settled), then torn down on the world's device, which holds its tenure across. The kinds it never
 * made, and what the sweep finds its teardown forgot; `rigged`, the error its close was refused
 * with and what it left retired. The effect chain's code, which a frame that draws one waits for,
 * has arrived before prepare asks its kinds.
 */
export async function litTeardown(kinds: readonly string[], lit: Lit = {}) {
  const { context = {}, scene = quadScene(), environment = {}, given, lived, rigged } = lit
  await families.effects.load()
  const gpu = fakeDevice({ limits: SHADOW_LIMITS })
  const ledger = installGpuDeviceLedger(gpu.device)
  const tenure = holdDeviceTenure(gpu.device)
  rigged?.(gpu.device, ledger)
  const sceneLights = createSceneLightStore()
  sceneLights.add(SUN)
  sceneLights.setEnvironment({ exposure: 1, ...environment })
  const { rt } = await drawnSession(gpu.device, 1, { ...context, sceneLights }, scene)
  given?.(rt)
  await rt.gpu.effects?.settled()
  const unmade = () => {
    const made = ledger.snapshot().byLabel
    return kinds.filter((kind) => !(kind in made))
  }
  await stepUntil(() => !unmade().length, 16, drawFrames, rt, 1)
  const never = unmade()
  await lived?.(rt, gpu)
  const refused = await disposeWebgpuPages(rt).then(
    () => undefined,
    (error: Error) => error.message,
  )
  const { retired } = retireBacklog(gpu.device)
  tenure()
  const forgotten = ledger.sweep()
  scene.geometry.dispose()
  scene.material.dispose()
  return { never, forgotten, ...(rigged && { refused, retired }) }
}

/** Nothing a kind never made, nothing a teardown forgot. */
export const CLEAN = { never: [], forgotten: [] }
