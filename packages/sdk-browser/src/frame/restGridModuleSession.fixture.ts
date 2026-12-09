// A session of the rest grid's scene on the kit's device (`restGridScenes.fixture.ts`), for a
// module's pass slot's tests: the scene of `members` under the sun, opened with `settings` over every
// family's default and `context` over its own, not yet prepared — its runtime, engine and context,
// the device's records, its images drawn and flushed under a still camera, and the compiles its
// frames wait for on its own handle of the device. Read by the cube captures', the
// translucent light volume's and the water's sessions.
import { trackSettings } from '../../../sdk-core/src/contracts/settingRules.ts'
import { createSceneLightStore } from '../../../sdk-core/src/scene/light/store.ts'
import { createSceneCubeCaptureStore } from '../../../sdk-core/src/scene/cubeCapture/store.ts'
import { installGpuGlobals } from '../../../../tests/kit/fakeDevice/globals.ts'
// The device first: the kit's device loads the SDK module before any engine module.
import { gridDevice } from './restGridPool.fixture.ts'
import { MEMBERS, SUN, gridScene, type GridMember } from './restGridScenes.fixture.ts'
import { camera } from './backend/testScenes.fixture.ts'
import { drawnUnder } from './slots/passSlot.fixture.ts'
import { createWebgpuPagesRuntime } from './backend/runtime.ts'
import { webgpuPagesEngine } from './backend/pages.ts'
import { resolvedFamilies } from '../session/engine/familySettings.ts'
import type { EngineContext } from '../session/engine/types.ts'
import { createTextureCaches } from '../materials/texture/textureCaches.ts'
import { createPageCache } from '../geometry/streaming/pageCache.ts'
import { heldCompiles } from '../lighting/deferred/compileLedger.ts'
import { gateCompiles } from '../lighting/deferred/gatedDevice.fixture.ts'
import { createExplorerRuleApi } from '../api/ruleApi.ts'

/** The session of the grid's scene of `members`, opened with `settings` and `context` over its own
 *  (a scene's cube captures, a world's word on a module), not prepared; its device's compiles
 *  land a task after they are asked where `later`, as a browser's do (`gateCompiles`, `auto`), at
 *  the call else, as a software adapter's. */
export function gridModuleSession(
  members: readonly GridMember[],
  settings: Record<string, unknown> = {},
  context: Partial<EngineContext> = {},
  later = false,
) {
  installGpuGlobals()
  const scene = gridScene(members)
  const device = gridDevice(scene),
    { gpu } = device
  if (later) gateCompiles(gpu.device, { auto: true })
  const lights = createSceneLightStore()
  lights.add(SUN)
  const made = trackSettings({
    ...resolvedFamilies(settings),
    textureCaches: createTextureCaches(createPageCache()),
    ...{ source: scene.source, metadata: scene.metadata, indices: scene.indices },
    ...{ draws: scene.draws, gpuDevice: gpu.device, maxResidentPages: 16 },
    ...{ viewport: [32, 32] as [number, number], renderScale: 1 },
    sceneLights: lights,
    sceneCubeCapture: createSceneCubeCaptureStore(),
    ...context,
  }) as EngineContext
  const rt = createWebgpuPagesRuntime(made)
  const backend = webgpuPagesEngine(made, rt)
  // The pool's status answered for this world from its first frame (`gridDevice`).
  device.watch({ rt, sides: [] })
  const eye = camera()
  return {
    rt,
    backend,
    gpu,
    /** The context the session was opened with. */
    context: made,
    /** The images composed: one an image drawn (`Trillion3D HDR composition`). */
    drawnImages: () => gpu.commands.filter((command) => command.includes('composition')).length,
    /** The compiles the frames wait for, by label, on the session's own handle of the device. */
    waitedFor: () => heldCompiles(rt.gpu.device),
    /** `count` images drawn and flushed under the main camera. */
    draw: (count: number) => drawnUnder(backend, count, () => eye),
    close: () => backend.dispose(),
  }
}

/** The session of the grid's floor and caster with `member` between them where `present` (a
 *  module's subject, or the same scene without it), opened as `gridModuleSession` opens it, and
 *  the page's writer of its rules over it (`rules`), as `world.image` writes them. */
export function memberSession(
  member: () => GridMember,
  present: boolean,
  settings: Record<string, unknown>,
  context: Partial<EngineContext>,
  later = false,
) {
  const members: GridMember[] = [MEMBERS.floor(), MEMBERS.caster()]
  if (present) members.push(member())
  const session = gridModuleSession(members, settings, context, later)
  const { backend, context: opened } = session
  const rules = createExplorerRuleApi({ check: () => {}, context: opened, engine: backend })
  return { ...session, rules }
}
