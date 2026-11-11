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
 *  refuses the `HDR` target `ASKED` wide `refusals` times, under a ledger whose limit `box` holds;
 *  `frames` draws and says, at each, whether a grant held it. */
export async function session(refusals = 0) {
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
  })
  const frames = async (count: number, seen: (asked: boolean) => void = () => {}) => {
    for (let k = 0; k < count; k++) {
      renderWebgpuPages(rt, camera())
      seen(frameTargetsAwaited(rt))
      await flushWebgpuPages(rt, { image: false })
    }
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
  return { rt, gpu, box, ledger, frames, live, said, dispose }
}
