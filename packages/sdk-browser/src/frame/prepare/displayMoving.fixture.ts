import type { TestContext } from 'node:test'
import { drawnQuad } from '../backend/drawnQuad.fixture.ts'
import { camera, quadScene } from '../backend/testScenes.fixture.ts'
import { renderWebgpuPages } from '../render/render.ts'
import { flushWebgpuPages } from '../render/flush.ts'
import { webgpuPagesEngine } from '../backend/pages.ts'
import { createWebgpuPagesRuntime } from '../backend/runtime.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { createTextureCaches } from '../../materials/texture/textureCaches.ts'
import { createPageCache } from '../../geometry/streaming/pageCache.ts'

/** The quad on its targets of 32 × 32 and the clock in hand, a size asked and a frame drawn at a
 *  time; the textures made so far. */
export async function moving(t: TestContext) {
  const { rt, gpu } = await drawnQuad({ ownLoop: true })
  let clock = 1_000_000
  t.mock.method(performance, 'now', () => clock)
  const frame = async (width: number, height: number, ms = 16) => {
    clock += ms
    rt.setup.viewport[0] = width
    rt.setup.viewport[1] = height
    renderWebgpuPages(rt, camera())
    await flushWebgpuPages(rt, { image: false })
  }
  const shown = () => [...rt.gpu.displaySize]
  const tick = () => void (clock += 16)
  const draw = t.mock.fn((seen: Parameters<typeof renderWebgpuPages>[1]) =>
    renderWebgpuPages(rt, seen),
  )
  return { rt, frame, shown, tick, draw, made: () => gpu.textures.length }
}

/** The quad behind the whole backend, under its own loop, at a size asked and a frame at a time. */
export async function movingBackend(t: TestContext) {
  const { device } = fakeDevice(BACKEND)
  const context = {
    textureCaches: createTextureCaches(createPageCache()),
    ...quadScene(),
    gpuDevice: device,
    maxResidentPages: 2,
    viewport: [32, 32] as [number, number],
    ownLoop: true,
  }
  const rt = createWebgpuPagesRuntime(context),
    backend = webgpuPagesEngine(context, rt)
  let clock = 1_000_000
  t.mock.method(performance, 'now', () => clock)
  await backend.prepare()
  const view = camera()
  const frame = async (width: number, height: number) => {
    clock += 16
    rt.setup.viewport[0] = width
    rt.setup.viewport[1] = height
    backend.render(view)
    await backend.flush({ image: false })
  }
  await frame(32, 32)
  return { rt, backend, frame, shown: () => [...rt.gpu.displaySize] }
}
