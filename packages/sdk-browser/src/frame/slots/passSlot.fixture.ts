// A pass slot's family swapped for a test's own (`families[name]`, which the pass slots read by
// name, `./run.ts`): its code given at once, behind a gate the test opens, refused a number of times
// first, or never; and the session of the lit quad the slots' tests draw it in. For the pass slots'
// tests (`passSlotRun.test.ts`, `passSlotArrival.test.ts`) and each slot module's.
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { SUN } from '../../../../sdk-core/src/scene/light/shadow/lightShadow.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { families } from '../../session/host/families.ts'
import { onDemand } from '../../session/host/onDemand.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { heldCompiles } from '../../lighting/deferred/compileLedger.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { SHADOW_LIMITS, disposeQuadRun, quadScene } from '../backend/testScenes.fixture.ts'
import { cameraAt } from '../backend/twoPlaces.fixture.ts'
import { createWebgpuPagesRuntime } from '../backend/runtime.ts'
import { webgpuPagesEngine } from '../backend/pages.ts'
import type { PassSlotCode, PassSlotFamily } from './passSlot.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'

/** One turn of the event loop. */
export const turn = () => new Promise<void>((done) => setImmediate(done))

/** The family `name` as the test serves it: what `load` resolves to once the gate is open,
 *  `refusals` loads refused first; `open` opens the gate, `restore` puts the engine's family back. */
export function servedFamily(
  name: PassSlotFamily,
  code: () => Promise<{ passSlot: PassSlotCode }>,
  refusals = 0,
) {
  let open = () => {}
  const opened = new Promise<void>((resolve) => (open = resolve))
  let tries = 0,
    asked = 0,
    told = 0
  const table = families as Record<PassSlotFamily, unknown>
  const kept = table[name]
  const demand = onDemand(
    name,
    async () => {
      asked++
      await opened
      if (tries++ < refusals) throw new Error('the code was not served')
      return code()
    },
    () => void told++,
  )
  table[name] = demand
  return {
    demand,
    open,
    /** The loads asked so far, refused ones included. */
    tries: () => tries,
    /** The loads begun, those still behind the gate included. */
    asked: () => asked,
    /** The rounds refused so far, each told once (`onDemand`'s `refused`). */
    refusals: () => told,
    restore: () => void (table[name] = kept),
  }
}

/** The occlusion's family as the test serves it (`servedFamily`). */
export const servedOcclusion = (code: () => Promise<{ passSlot: PassSlotCode }>, refusals = 0) =>
  servedFamily('ambientOcclusion', code, refusals)

/** A session of the lit quad under the sun — wearing `surface` where given, the red one else —, the
 *  bounce off, on a device roomy enough for its shadows, `context` over its own (a row's scene
 *  objects, a world's word on its module): its
 *  runtime, its device's records, the commands its device recorded whose label holds `label`, the
 *  images it composed and rastered, and the compiles its frames wait for on its own handle of the
 *  device (`rt.gpu.device`, made at its preparation). */
export function litSession(context: Partial<EngineContext> = {}, surface?: PageSurface) {
  installGpuGlobals()
  const gpu = fakeDevice({ ...BACKEND, limits: SHADOW_LIMITS })
  const sceneLights = createSceneLightStore()
  sceneLights.add(SUN)
  const fixture = quadScene(surface)
  const made = {
    textureCaches: createTextureCaches(createPageCache()),
    maxResidentPages: 2,
    viewport: [32, 32],
    ...fixture,
    gpuDevice: gpu.device,
    sceneLights,
    bounce: false,
    ...context,
  } as EngineContext
  const rt = createWebgpuPagesRuntime(made)
  const backend = webgpuPagesEngine(made, rt)
  const passes = (label: string) =>
    gpu.commands.filter((command) => command.includes(label)).length
  return {
    rt,
    gpu,
    backend,
    passes,
    /** The images composed: one an image drawn (`Trillion3D HDR composition`). */
    drawnImages: () => passes('composition'),
    /** The images rastered, a capture's included: one a visibility pass. */
    rastered: () => passes('visibility primary'),
    waitedFor: () => heldCompiles(rt.gpu.device),
    close: () => disposeQuadRun(backend, fixture),
  }
}

/** `count` images drawn and flushed, the camera sliding along X: none of them a still view's. */
export async function draw(backend: ReturnType<typeof litSession>['backend'], count: number) {
  for (let image = 0; image < count; image++) {
    backend.render(cameraAt(image * 0.02, 5))
    await backend.flush()
  }
}
