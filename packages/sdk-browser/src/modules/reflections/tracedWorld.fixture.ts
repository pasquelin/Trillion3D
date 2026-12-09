// A world whose traced reflections module a test turns, the lit quad's session it opens, and what
// the session holds of the trace: read by the module's tests (`reflectionsModule.test.ts`,
// `reflectionsStop.test.ts`).
import type { TestContext } from 'node:test'
import { drawnUntil, litSession, servedFamily, turn } from '../../frame/slots/passSlot.fixture.ts'
import { slotWorld } from '../../session/world/slotWorld.fixture.ts'
import { madeAlive } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'

export type Session = ReturnType<typeof litSession>

/** The grids of the opaque surface's trace, by their label (`traceState.ts`). */
export const GRID = 'Trillion3D reflection grid'

/** The program of the trace's kernels, by its label (`reflectionStages.ts`). */
export const TRACE = 'Trillion3D reflection trace (subgroups'

/** The lit quad's session opened with `settings` under a world's gate on its reflections
 *  (`slotWorld`), the family served by the test behind its gate. */
export const tracedWorld = (t: TestContext, settings: Record<string, unknown> = {}) =>
  slotWorld(
    t,
    'reflections',
    servedFamily('reflections', () => import('./reflectionsCode.ts')),
    (gate) => litSession({ ...settings, reflectionsGate: gate }),
  )

/** What `session` holds of the trace: the grids of its view's opaque surface not destroyed, whether
 *  its kernels are made, and whether its reflections' settings trace. */
export function held({ rt, gpu }: Session) {
  const grids = madeAlive(gpu, GRID, gpu.textures).length
  const traces = !!rt.gpu.reflection?.settings(rt.context).enabled
  return { grids, kernels: !!rt.vis.reflectionPipelines, traces }
}

/** Images of `session` drawn, a turn of the event loop after each, so what it asks lands, until
 *  `done` or fifty; the compiles its frames waited for meanwhile. */
export async function until(session: Session, done: () => boolean) {
  const waited: string[] = []
  await drawnUntil(session, done, 50, async () => {
    for (const label of session.waitedFor()) waited.push(label)
    await turn()
  })
  return waited
}

/** The device of `session` made a compiler that refuses the trace's program alone; how many times
 *  that program was made since. */
export function refusingTrace({ gpu }: Session) {
  const { device } = gpu
  const make = device.createShaderModule.bind(device)
  let made = 0
  device.createShaderModule = (descriptor) => {
    const module = make(descriptor)
    if (!descriptor.label?.includes(TRACE)) return module
    made++
    const refused = [{ type: 'error', message: 'refused' }] as unknown as GPUCompilationMessage[]
    return Object.assign(module, { getCompilationInfo: async () => ({ messages: refused }) })
  }
  return () => made
}
