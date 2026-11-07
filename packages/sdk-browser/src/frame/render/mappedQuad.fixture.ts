import type { Texture } from '../../../../sdk-core/src/world/texture/texture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { backendOf, camera, quadScene } from '../backend/testScenes.fixture.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import type { EngineContext } from '../../session/engine/types.ts'

/** A pages backend on the mock device drawing the quad scene with `map` on its surface: prepared,
 *  one image drawn and flushed — the state a change made after it is measured from. */
export async function mappedQuadRun(
  map: Texture,
  options: Pick<Partial<EngineContext>, 'onDiagnostic' | 'onContentRefused'> = {},
  limits: Record<string, number> = {},
) {
  installGpuGlobals()
  const gpu = fakeDevice({ ...BACKEND, limits: { ...BACKEND.limits, ...limits } })
  map.needsUpdate = true
  const fixture = quadScene()
  const surface = fixture.material as PageSurface
  surface.map = map
  const backend = backendOf({
    ...fixture,
    gpuDevice: gpu.device,
    ...options,
  })
  await backend.prepare()
  const cam = camera()
  backend.render(cam)
  await backend.flush()
  /** The picture at another size, `first` in every byte, seen by the next image. */
  const resize = (side: number, first = 0) => {
    map.image = { data: new Uint8Array(side * side * 4).fill(first), width: side, height: side }
    map.needsUpdate = true
    surfaceWritten(surface)
    backend.render(cam)
  }
  return { gpu, fixture, surface, backend, cam, resize }
}
