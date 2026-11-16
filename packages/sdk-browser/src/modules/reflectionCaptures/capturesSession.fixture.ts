// A session of the rest grid's scene on the kit's device (`restGridScenes.fixture.ts`): the floor and
// the caster under the sun and, unless left out, one reflection capture in its scene's store,
// opened with `settings` over every family's default and `context` over its own (a world's word on
// the module), not yet prepared — how many captures its runtime made, what they hold on its device,
// the compiles its frames wait for on its own handle of the device, its images drawn and flushed
// under a still camera. For the reflection captures' pass slot's and module's tests.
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
import { heldReflectionCaptures } from '../../frame/render/reflectionCaptureState.ts'
import { resolvedFamilies } from '../../session/engine/familySettings.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { heldCompiles } from '../../lighting/deferred/compileLedger.ts'

/** The capture the scene holds: a sphere of 5 m around the origin. */
export const HALL = { id: 'hall', influenceRadius: 5 }

/** Whether a resource the device made is one the captures hold, by its label: their cube array and
 *  scratch cubes, records, blocks, harmonics and depth stand-in — not the read side's stand-in of
 *  no capture, which the lighting binds whatever they do. */
const heldLabel = (label: string | undefined) =>
  !!label && label.startsWith('Trillion3D reflection capture') && !label.includes('stand-in')

/** The session of the grid's scene holding one capture (none where `capture` is false), opened
 *  with `settings` and `context` over its own, not prepared. */
export function capturesSession(
  settings: Record<string, unknown> = {},
  capture = true,
  context: Partial<EngineContext> = {},
) {
  installGpuGlobals()
  const scene = gridScene([MEMBERS.floor(), MEMBERS.caster()])
  const device = gridDevice(scene),
    { gpu } = device
  const lights = createSceneLightStore()
  lights.add(SUN)
  const captures = createSceneReflectionCaptureStore()
  if (capture) captures.add(HALL)
  const made = trackSettings({
    ...resolvedFamilies(settings),
    textureCaches: createTextureCaches(createPageCache()),
    ...{ source: scene.source, metadata: scene.metadata, indices: scene.indices },
    ...{ draws: scene.draws, gpuDevice: gpu.device, maxResidentPages: 16 },
    ...{ viewport: [32, 32] as [number, number], renderScale: 1 },
    sceneLights: lights,
    sceneReflectionCapture: captures,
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
    captures,
    /** How many captures the runtime made and the lighting reads. */
    made: () => heldReflectionCaptures.get(rt)?.made ?? 0,
    /** The captures' buffers and textures the device made and has not destroyed. */
    alive: () =>
      [...gpu.buffers, ...gpu.textures].filter(
        (resource) => heldLabel(resource.label) && !gpu.destroyed.includes(resource),
      ).length,
    /** The images composed: one an image drawn (`Trillion3D HDR composition`). */
    drawnImages: () => gpu.commands.filter((command) => command.includes('composition')).length,
    /** The compiles the frames wait for, by label, on the session's own handle of the device. */
    waitedFor: () => heldCompiles(rt.gpu.device),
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

/** Images of `session` drawn a millisecond apart, so what its captures draw aside lands, until
 *  `done` or fifty of them. */
export async function drawnUntil(session: ReturnType<typeof capturesSession>, done: () => boolean) {
  for (let image = 0; image < 50 && !done(); image++) {
    await session.draw(1)
    await new Promise((land) => setTimeout(land, 1))
  }
}
