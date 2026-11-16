// A session of the rest grid's water scene on the kit's device (`restGridScenes.fixture.ts`): the
// floor, the caster and, unless left out, a single-layer water surface between them, under the sun,
// opened with `settings` over every family's default and not yet prepared — what its device recorded
// of the water's passes, the compiles its frames wait for on its own handle of the device, its images
// drawn and flushed under a still camera, and the page's writer of the water's switch. For the
// water's pass slot's tests (`waterArrival.test.ts`, `waterWanted.test.ts`).
import { trackSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { createSceneLightStore } from '../../../../sdk-core/src/scene/light/store.ts'
import { createSceneReflectionCaptureStore } from '../../../../sdk-core/src/scene/reflectionCapture/store.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
// The device first: the kit's device loads the SDK module before any engine module.
import { gridDevice } from '../../frame/restGridPool.fixture.ts'
import { MEMBERS, SUN, gridScene } from '../../frame/restGridScenes.fixture.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { camera } from '../../frame/backend/testScenes.fixture.ts'
import { createWebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { webgpuPagesEngine } from '../../frame/backend/pages.ts'
import { resolvedFamilies } from '../../session/engine/familySettings.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { heldCompiles } from '../../lighting/deferred/compileLedger.ts'
import { createExplorerRuleApi } from '../../api/ruleApi.ts'
import type { SlotGate } from '../../session/world/worldModules.ts'

/** A command of the water's passes as the kit's device records it (`render <label>`,
 *  `compute <label>`): every label of theirs begins with the shading's (`WATER_PASS`). */
const WATER_COMMAND = /^(render|compute) Trillion3D water/

/** The grid's water member made single-layer water: a surface is water only where its graph wires
 *  a water output (`isWaterGraph`), which the model's name alone does not — the member's own
 *  surface is drawn as a plain translucent layer, which no water item asks. A colour and the
 *  scattering of its volume wired, as the engine's shader texts' water is
 *  (`engineShaders.blend.fixture.ts`). */
function waterMember() {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(0.1, 0.3, 0.5))
  g.output('scatteringCoefficients', g.constant(0.01, 0.02, 0.03))
  const surface = G.standardSurface({ graph: g, transparent: true, opacity: 0.8 })
  return { ...MEMBERS.water(), surface }
}

/** The session of the grid's water scene (or of the same scene without its water, `water` false),
 *  opened with `settings` and, where given, a world's word on its water (`gate`), not prepared. */
export function waterSession(
  settings: Record<string, unknown> = {},
  water = true,
  gate?: SlotGate,
) {
  installGpuGlobals()
  const members = [MEMBERS.floor(), MEMBERS.caster()]
  if (water) members.push(waterMember())
  const scene = gridScene(members)
  const device = gridDevice(scene),
    { gpu } = device
  const lights = createSceneLightStore()
  lights.add(SUN)
  const context = trackSettings({
    ...resolvedFamilies(settings),
    textureCaches: createTextureCaches(createPageCache()),
    ...{ source: scene.source, metadata: scene.metadata, indices: scene.indices },
    ...{ draws: scene.draws, gpuDevice: gpu.device, maxResidentPages: 16 },
    ...{ viewport: [32, 32] as [number, number], renderScale: 1 },
    sceneLights: lights,
    sceneReflectionCapture: createSceneReflectionCaptureStore(),
    waterGate: gate,
  }) as EngineContext
  const rt = createWebgpuPagesRuntime(context)
  const backend = webgpuPagesEngine(context, rt)
  // The pool's status answered for this world from its first frame (`gridDevice`).
  device.watch({ rt, sides: [] })
  const rules = createExplorerRuleApi({ check: () => {}, context, engine: backend })
  const eye = camera()
  return {
    rt,
    backend,
    gpu,
    /** The commands of the water's passes the device recorded so far. */
    waterCommands: () => gpu.commands.filter((command) => WATER_COMMAND.test(command)).length,
    /** The images composed: one an image drawn (`Trillion3D HDR composition`). */
    drawnImages: () => gpu.commands.filter((command) => command.includes('composition')).length,
    /** The compiles the frames wait for, by label, on the session's own handle of the device. */
    waitedFor: () => heldCompiles(rt.gpu.device),
    /** The page's word on the water's switch (`singleLayerWater`), as `world.image` writes it. */
    switchWater: (on: boolean) => rules.setSingleLayerWater('singleLayerWater', on),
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
