// The quad's session the tests of the targets made aside share (`targetsAside.test.ts`, `targetsAsideKept.test.ts`).
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { SHADOW_LIMITS, camera, quadScene } from '../backend/testScenes.fixture.ts'
import { MANIFEST_IDENTITY } from '../../session/engine/pagesEngine.fixture.ts'
import { createWebgpuPagesRuntime } from '../backend/runtime.ts'
import { prepareWebgpuBackend } from './prepare.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { flushWebgpuPages } from '../render/flush.ts'
import { disposeWebgpuPages } from '../io/metrics.ts'
import { renderAllocation } from '../scale/renderScaleOption.ts'
import { refusing } from './refusing.fixture.ts'
import { frameTargetsAwaited } from './targetGrant.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import type { EngineDiagnostic } from '../../diagnostic/events/types.ts'

installGpuGlobals()
export const HDR = 'Trillion3D HDR lighting',
  HISTORY = 'Trillion3D TAA history'
export const DISPLAY: [number, number] = [3456, 2234],
  ASKED = renderAllocation(DISPLAY[0], 0.75)

/** The quad at dynamic resolution on the display, its targets first made at the display's size (a
 *  maximum of 1: the default fraction of so dense a display is about half), on a device that
 *  refuses the `HDR` target `ASKED` wide `refusals` times, under a ledger whose limit `box` holds,
 *  `context` added to the session's; `frames` draws and says, at each, whether a grant held it;
 *  `loop` draws as a loop does, till the view is still, and says each frame. */
export async function session(refusals = 0, context: Record<string, unknown> = {}) {
  const gpu = refusing(
    'createTexture',
    HDR,
    (raise, { size }) => {
      if (size?.width === ASKED && refusals-- > 0) raise('Out of memory')
    },
    { limits: { ...SHADOW_LIMITS, maxTextureDimension2D: 16384 } },
  )
  const box = { limit: 1e12 },
    ledger = installGpuDeviceLedger(gpu.device, { limit: () => box.limit })
  const scene = quadScene()
  const events: EngineDiagnostic[] = []
  const rt = createWebgpuPagesRuntime({
    textureCaches: createTextureCaches(createPageCache()),
    ...scene,
    metadata: { ...scene.metadata, ...MANIFEST_IDENTITY },
    gpuDevice: gpu.device,
    maxResidentPages: 2,
    viewport: [...DISPLAY],
    renderScale: { max: 1 },
    onDiagnostic: (event) => events.push(event),
    diagnosticDetail: 'summary',
    ...context,
  })
  const frames = async (count: number, seen: (asked: boolean) => void = () => {}) => {
    for (let k = 0; k < count; k++) {
      renderWebgpuPages(rt, camera())
      seen(frameTargetsAwaited(rt))
      await flushWebgpuPages(rt, { image: false })
    }
  }
  // As a loop asks them: the next frame only while the page is not told the view is still (`frameHeld`).
  const loop = async (count: number) => {
    const seen: { verdict: string; width: number; still: boolean }[] = []
    for (let k = 0; k < count && !seen.at(-1)?.still; k++) {
      renderWebgpuPages(rt, camera())
      const { frameVerdict: verdict, frameHeld: still } = rt.run
      seen.push({ verdict, width: rt.gpu.allocatedSize[0], still })
      await flushWebgpuPages(rt, { image: false })
    }
    return seen
  }
  const live = (label: string) =>
    gpu.textures.filter((t) => !!t.label?.startsWith(label) && !gpu.destroyed.includes(t))
  const dispose = async () => {
    const closing = disposeWebgpuPages(rt)
    scene.geometry.dispose()
    scene.material.dispose()
    await closing
  }
  await prepareWebgpuBackend(rt, gpu.device)
  await frames(2)
  const said = (phase: string) => events.filter((event) => event.phase === phase)
  return { rt, gpu, box, ledger, frames, loop, live, said, dispose }
}
