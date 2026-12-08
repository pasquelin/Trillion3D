// What a join of blended layers reads of a session, for the tests of the volume's stages compiled
// ahead of a lit glass (`volumePrograms.ts`, `ahead.ts`).
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'

/** What a join reads of a session, on a device of its own whose compiles land a turn later, with
 *  the session's `context` and its `signal`. */
export function session(context: Record<string, unknown> = {}, signal?: AbortSignal) {
  installGpuGlobals()
  const { device } = fakeDevice({ asyncPipelines: true })
  return { device, rt: { gpu: { device }, context, signal } as unknown as WebgpuPagesRuntime }
}

/** The blended layers about to join, one wearing `surface`. */
export const layers = (surface: PageSurface) => [{ surface }] as never
