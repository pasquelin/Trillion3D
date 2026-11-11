// The resized quad the tests of the frame targets' grant share (`targetGrant.test.ts`, `targetGrantKept.test.ts`).
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { camera, disposeQuadRun, quadBackend, quadScene } from '../backend/testScenes.fixture.ts'
import { collectClusterPages } from '../../geometry/selection/collect.ts'
import { packDagSelection } from '../../geometry/dag/pack/pack.ts'
import { refusing } from './refusing.fixture.ts'
import type { EngineDiagnostic } from '../../diagnostic/events/types.ts'
import { graphDraws } from '../../geometry/selection/drawSource.ts'
import type { AdmitGpuMemory } from '../../session/memory/activeMemory.ts'

/** The label of the Hi-Z pyramid's level 0 (`visibility/hiz/gpu/pyramid.ts`). */
export const HI_Z_LEVEL_0 = 'Trillion3D Hi-Z level 0'

export const COLOR = 'Trillion3D display color'

/** A quad backend drawn once at 32 × 32, on a device that answers the `label` target made at
 *  48 × 48 with `answer`, told whether the Hi-Z pyramid is alive; then resized to 48 × 48. */
export async function resized(
  answer: (raise: (message: string) => void, hizAlive: boolean) => unknown,
  label = COLOR,
  options: Partial<Parameters<typeof quadBackend>[1]> = {},
  to = 48,
) {
  installGpuGlobals()
  const scene = quadScene()
  const gpu = refusing(
    'createTexture',
    label,
    (raise, { size }) => {
      const hizAlive = gpu.textures.some(
        (texture) => texture.label === HI_Z_LEVEL_0 && !gpu.destroyed.includes(texture),
      )
      if (size?.width === to) answer(raise, hizAlive)
    },
    {
      packed: packDagSelection(
        collectClusterPages(
          scene.source,
          graphDraws(scene.source, scene.associations),
          scene.metadata,
          scene.indices,
        ).roots,
      ),
    },
  )
  const viewport: [number, number] = [32, 32]
  const events: EngineDiagnostic[] = []
  // A fixed scale, the display's own: the targets refused are the ones its frames draw in.
  const mounted = quadBackend(gpu.device, {
    viewport,
    renderScale: 1,
    onDiagnostic: (event: EngineDiagnostic) => events.push(event),
    ...options,
  })
  const { fixture } = mounted,
    backend = mounted.backend
  await backend.prepare()
  const cam = camera()
  backend.render(cam)
  await backend.flush()
  viewport[0] = viewport[1] = to
  const said = (phase: string) => events.filter((event) => event.phase === phase)
  const widths = (label: string) =>
    gpu.textures
      .filter((made) => made.label === label && !gpu.destroyed.includes(made))
      .map((made) => made.width)
  const dispose = () => {
    assert.equal(said('gpu-device-lost').length, 0, 'never reported as a lost device')
    disposeQuadRun(backend, scene)
    fixture.geometry.dispose()
    fixture.material.dispose()
  }
  return { gpu, backend, cam, said, widths, dispose }
}

/** A total the page set, which shrinks the geometry pool once the canvas grew (`grown.is`): the
 *  split moves it before the targets are made, never beside them. */
export function poolsMovedOnGrowth() {
  const grown = { is: false }
  const admitGpuMemory: AdmitGpuMemory = (active) => ({
    geometryPoolBytes: active.geometryMinimum + (grown.is ? 1 : 2) * 2 ** 20,
    texturePoolBytes: active.textureMinimum + 2 ** 26,
  })
  return { grown, admitGpuMemory }
}

/** Frames of `s` until it draws into targets `width` wide, each said: its verdict, the widths
 *  drawn into and whether the page was told the view is still. Between two, the device answers and
 *  a task runs (the pools' funding settles). */
export async function framesUntil(s: Awaited<ReturnType<typeof resized>>, width: number) {
  const seen: { verdict: unknown; widths: number[]; still: boolean }[] = []
  for (let k = 0; k < 20 && seen.at(-1)?.widths[0] !== width; k++) {
    s.backend.render(s.cam)
    const { frameVerdict: verdict, frameHeld: still } = s.backend.metrics()
    seen.push({ verdict, widths: s.widths(COLOR), still: still === true })
    await s.backend.pendingFrame()
    await new Promise((settle) => setTimeout(settle))
  }
  return seen
}
