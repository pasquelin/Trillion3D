// A session of the rest grid's pane scene on the kit's device (`restGridScenes.fixture.ts`): the
// floor, the caster and, unless left out, a translucent pane lit from the translucency lighting
// volume (a material made in code is, `volumetricNonDirectional`), under the sun, opened with
// `settings` over every family's default and not yet prepared — the volume's passes its device
// recorded, what the volume holds on it, the compiles its frames wait for on its own handle of the
// device, its images drawn and flushed under a still camera, and the page's writer of the volume's
// setting. For the volume's pass slot's tests.
import { trackSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { createSceneReflectionCaptureStore } from '../../../../sdk-core/src/scene/reflectionCapture/store.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
// The device first: the kit's device loads the SDK module before any engine module.
import { gridDevice } from '../../frame/restGridPool.fixture.ts'
import { MEMBERS, SUN, gridScene } from '../../frame/restGridScenes.fixture.ts'
import { camera } from '../../frame/backend/testScenes.fixture.ts'
import { createWebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { webgpuPagesEngine } from '../../frame/backend/pages.ts'
import { resolvedFamilies } from '../../session/engine/familySettings.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { heldCompiles } from '../../lighting/deferred/compileLedger.ts'
import { createExplorerRuleApi } from '../../api/ruleApi.ts'
import { gateCompiles } from '../../lighting/deferred/gatedDevice.fixture.ts'

/** The volume's own compute pass as the kit's device records it (`TRANSLUCENCY_VOLUME_PASS`). */
const VOLUME_COMMAND = 'compute Trillion3D translucency volume'

/** Whether a resource the device made is one the volume's code holds, by its label: its textures,
 *  its frame, its lights' ranks, its marks' stand-ins, its spheres' viewers. */
const heldLabel = (label: string | undefined) =>
  !!label && label.startsWith('Trillion3D translucency volume')

/** The session of the grid's pane scene (or of the same scene without its pane, `pane` false),
 *  opened with `settings` and `context` over its own (a world's word on the module), not
 *  prepared; its device's compiles land a task after they are asked where `later`, as a browser's
 *  do (`gateCompiles`, `auto`), at the call else, as a software adapter's. */
export function volumeSession(
  settings: Record<string, unknown> = {},
  pane = true,
  context: Partial<EngineContext> = {},
  later = false,
) {
  installGpuGlobals()
  const members = [MEMBERS.floor(), MEMBERS.caster()]
  if (pane) members.push(MEMBERS.pane())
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
    sceneReflectionCapture: createSceneReflectionCaptureStore(),
    ...context,
  }) as EngineContext
  const rt = createWebgpuPagesRuntime(made)
  const backend = webgpuPagesEngine(made, rt)
  // The pool's status answered for this world from its first frame (`gridDevice`).
  device.watch({ rt, sides: [] })
  const rules = createExplorerRuleApi({ check: () => {}, context: made, engine: backend })
  const eye = camera()
  return {
    rt,
    backend,
    gpu,
    /** The volume's passes the device recorded so far. */
    volumeCommands: () => gpu.commands.filter((command) => command === VOLUME_COMMAND).length,
    /** The volume's buffers and textures the device made and has not destroyed. */
    alive: () =>
      [...gpu.buffers, ...gpu.textures].filter(
        (resource) => heldLabel(resource.label) && !gpu.destroyed.includes(resource),
      ).length,
    /** The dispatches of the entry point `entry` the device recorded so far. */
    dispatched: (entry: string) =>
      gpu.dispatches.filter(({ entryPoint }) => entryPoint === entry).length,
    /** The images composed: one an image drawn (`Trillion3D HDR composition`). */
    drawnImages: () => gpu.commands.filter((command) => command.includes('composition')).length,
    /** The compiles the frames wait for, by label, on the session's own handle of the device. */
    waitedFor: () => heldCompiles(rt.gpu.device),
    /** The page's word on the volume's setting (`translucencyVolume`), as `world.image` writes it. */
    switchVolume: (on: boolean) => rules.setTranslucencyVolume('translucencyVolume', on),
    /** The page's word on whether the volume shares the fog's samples (`sampledLightsVolumeUnified`). */
    shareSamples: (on: boolean) => rules.setSampledLights('sampledLightsVolumeUnified', on),
    /** `count` images drawn and flushed under the main camera. */
    async draw(count: number) {
      for (let image = 0; image < count; image++) {
        backend.render(eye)
        await backend.flush()
      }
    },
    close: () => backend.dispose(),
  }
}
