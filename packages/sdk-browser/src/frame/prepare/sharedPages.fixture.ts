// Worlds on one fake device wearing one texture, as the tests of the shared texture pages read them
// (`sharedPages.test.ts`, `sharedPagesHeld.test.ts`, `sharedPagesClosed.test.ts`).
import * as G from '../../scene/host/graph/graph.fixture.ts'
import type { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { camera, quadScene } from '../backend/testScenes.fixture.ts'
import { createWebgpuPagesRuntime, type WebgpuPagesRuntime } from '../backend/runtime.ts'
import { webgpuPagesEngine } from '../backend/pages.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import type { EngineDiagnostic } from '../../diagnostic/events/types.ts'

export type Gpu = ReturnType<typeof fakeDevice>

/** A 256² host picture: its tail is sent from a working texture of its whole size. */
export const SIDE = 256
export const picture = () => G.dataTexture(new Uint8Array(SIDE * SIDE * 4).fill(180), SIDE, SIDE)

/** A world's session on `gpu` drawing the quad in `surface`; `opening` is told its runtime and
 *  engine before it prepares. Its prepare is awaited by the caller (`world`). */
export function openWorld(
  gpu: Gpu,
  surface: PageSurface,
  opening?: (rt: WebgpuPagesRuntime, backend: ReturnType<typeof webgpuPagesEngine>) => void,
) {
  const scene = quadScene(surface)
  const diagnostics: EngineDiagnostic[] = []
  const context = {
    textureCaches: createTextureCaches(createPageCache()),
    maxResidentPages: 2,
    viewport: [32, 32] as [number, number],
    ...scene,
    gpuDevice: gpu.device,
    onDiagnostic: (diagnostic: EngineDiagnostic) => diagnostics.push(diagnostic),
  }
  const rt = createWebgpuPagesRuntime(context)
  const backend = webgpuPagesEngine(context, rt)
  opening?.(rt, backend)
  const draw = async (images = 2) => {
    for (let image = 0; image < images; image++) {
      backend.render(camera())
      await backend.flush()
    }
  }
  const said = (phase: string) => diagnostics.filter((diagnostic) => diagnostic.phase === phase)
  const close = async () => {
    await backend.dispose()
    scene.geometry.dispose()
  }
  const slot = (map: object) => rt.vis.mapLayer.get(map as never)
  return { rt, backend, draw, said, close, slot }
}

/** A world opened on `gpu` (`openWorld`), prepared and drawn twice. */
export async function world(gpu: Gpu, surface: PageSurface) {
  const opened = openWorld(gpu, surface)
  await opened.backend.prepare()
  await opened.draw()
  return opened
}

/** Bytes the queue sent into the texture pages and the working textures of the host pictures. */
export const sent = (gpu: Gpu) =>
  gpu.textureWrites
    .filter(({ destination }) =>
      /texture (scratch|raw texels|pool)/.test(
        (destination.texture as { label?: string }).label ?? '',
      ),
    )
    .reduce((bytes, { data }) => bytes + (data as unknown as Uint8Array).byteLength, 0)

/** The texture pages alive on the device: pools, page tables, places' words. */
export function pages(gpu: Gpu) {
  const dead = new Set<object>(gpu.destroyed)
  return [...gpu.textures, ...gpu.buffers].filter(
    (made) => !dead.has(made) && /texture (pool|pages|place use)/.test(made.label ?? ''),
  )
}

/** What a world failed: a tile its pages refused, a device it lost. */
export const failures = (w: Pick<ReturnType<typeof openWorld>, 'said' | 'backend'>) =>
  w.said('texture-tile-failed').length + Number(w.backend.metrics().gpuDeviceLost != null)
