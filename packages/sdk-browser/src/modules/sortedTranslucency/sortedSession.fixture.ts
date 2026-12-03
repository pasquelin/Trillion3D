// A session of the quad drawn as one translucent pane (`clustered-blend`, half opaque), which the
// sorting collects, on the kit's device binding the ten storage buffers and the sampled textures the
// stage that collects asks (`grantsOit`), opened with `sortedTranslucentPixels` on and `context` over it (a
// world's word on the module), not yet prepared — the collect passes its device recorded, what the
// sorting holds on it, the compiles its frames wait for on its own handle of the device, and its
// images drawn and flushed under a camera that slides, so none is a still view's. For the sorted
// translucency module's tests.
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { BLEND_SAMPLED_TEXTURES_ALL } from '../../gpu/core/stageLimits.fixture.ts'
import { disposeQuadRun, quadScene } from '../../frame/backend/testScenes.fixture.ts'
import { cameraAt } from '../../frame/backend/twoPlaces.fixture.ts'
import { createWebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { webgpuPagesEngine } from '../../frame/backend/pages.ts'
import type { EngineContext } from '../../session/engine/types.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import { heldCompiles } from '../../lighting/deferred/compileLedger.ts'
import { HDR_COMPOSITION_PASS, OIT_COLLECT_PASS } from '../../diagnostic/time/stage/passLabels.ts'

/** The kit's device granting the stage that collects: ten storage buffers a fragment stage, and the
 *  blends' sampled textures with every feature, the collect's depth among them. */
const GRANTS = {
  ...BACKEND,
  limits: {
    ...BACKEND.limits,
    maxStorageBuffersPerShaderStage: 10,
    maxSampledTexturesPerShaderStage: BLEND_SAMPLED_TEXTURES_ALL,
  },
}

/** The collect pass as the kit's device records it. */
const COLLECT_COMMAND = `render ${OIT_COLLECT_PASS}`

/** Whether a buffer the device made is one the sorting's code holds, by its label: the head and the
 *  pool, the parameters' uniforms, the demand's and the cursor pixel's staging rings. */
const heldLabel = (label: string | undefined) =>
  !!label && (label.startsWith('Trillion3D sorted translucency') || label.startsWith('oit.'))

/** The pane's session, opened with the sorting asked and `context` over it, not prepared. */
export function sortedSession(context: Partial<EngineContext> = {}) {
  installGpuGlobals()
  const gpu = fakeDevice(GRANTS)
  const fixture = quadScene()
  fixture.metadata.primitives[0].pass = 'clustered-blend'
  fixture.material.transparent = true
  fixture.material.opacity = 0.5
  const made = {
    textureCaches: createTextureCaches(createPageCache()),
    maxResidentPages: 2,
    viewport: [32, 32],
    ...fixture,
    gpuDevice: gpu.device,
    sortedTranslucentPixels: true,
    ...context,
  } as EngineContext
  const rt = createWebgpuPagesRuntime(made)
  const backend = webgpuPagesEngine(made, rt)
  let shown = 0
  return {
    rt,
    gpu,
    backend,
    /** Whether the first image the session composed was sorted: a collect pass recorded before the
     *  first composition. */
    firstImageSorted: () => {
      const at = gpu.commands.indexOf(COLLECT_COMMAND)
      return (
        at >= 0 && at < gpu.commands.findIndex((command) => command.includes(HDR_COMPOSITION_PASS))
      )
    },
    /** The collect passes the device recorded so far: one an image that sorted. */
    collected: () => gpu.commands.filter((command) => command === COLLECT_COMMAND).length,
    /** The sorting's buffers the device made and has not destroyed. */
    alive: () =>
      gpu.buffers.filter((buffer) => heldLabel(buffer.label) && !gpu.destroyed.includes(buffer))
        .length,
    /** Whether the session's blend programs hold the stage that collects. */
    collects: () => !!rt.vis.blendPipelines?.oit,
    /** The compiles the frames wait for, by label, on the session's own handle of the device. */
    waitedFor: () => heldCompiles(rt.gpu.device),
    /** `count` images drawn and flushed, the camera a step further along X at each. */
    async draw(count: number) {
      for (let image = 0; image < count; image++) {
        backend.render(cameraAt(++shown * 0.01, 5))
        await backend.flush()
      }
    },
    close: () => disposeQuadRun(backend, fixture),
  }
}
