// A world whose traced reflections module a test turns, the lit quad's session it opens, and what
// the session holds of the trace: read by the module's tests (`reflectionsModule.test.ts`,
// `reflectionsStop.test.ts`).
import type { TestContext } from 'node:test'
import { createWorldModules } from '../../session/world/worldModules.ts'
import { createSlotLife } from '../../session/world/slotLife.ts'
import { draw, litSession, servedFamily, turn } from '../../frame/slots/passSlot.fixture.ts'
import { createReflectionsGate } from './world/engine.ts'

export type Session = ReturnType<typeof litSession>

/** The grids of the opaque surface's trace, by their label (`traceState.ts`). */
export const GRID = 'Trillion3D reflection grid'

/** The program of the trace's kernels, by its label (`reflectionStages.ts`). */
export const TRACE = 'Trillion3D reflection trace (subgroups'

/** The lit quad's session opened with `settings` under a world's gate on its reflections, its
 *  modules over the trace's life (`createSlotLife`) told as a world tells its open session —
 *  `session`, once opened: on, its views drawn again; off, what it holds given back —, the family
 *  served by the test behind its gate. */
export function tracedWorld(t: TestContext, settings: Record<string, unknown> = {}) {
  const served = servedFamily('reflections', () => import('./reflectionsCode.ts'))
  const gate = createReflectionsGate()
  const released: boolean[] = []
  let session: Session | undefined
  const life = createSlotLife(gate, (on) => {
    if (on) session?.backend.passSlotStarted()
    else if (session) released.push(session.backend.releasePassSlot('reflections'))
  })
  const modules = createWorldModules({
    canvas: {} as never,
    changed: () => {},
    lives: { reflections: life },
  })
  t.after(() => {
    modules.dispose()
    session?.close()
    served.restore()
  })
  /** The session the world opens now, told it opened (`WorldModules.opened`). */
  const open = () => {
    const opened = (session = litSession({ ...settings, reflectionsGate: gate }))
    modules.opened()
    return opened
  }
  return { served, gate, released, modules, open }
}

/** What `session` holds of the trace: the grids of its view's opaque surface not destroyed, whether
 *  its kernels are made, and whether its reflections' settings trace. */
export function held({ rt, gpu }: Session) {
  const grids = gpu.textures.filter(
    (texture) => texture.label === GRID && !gpu.destroyed.includes(texture),
  ).length
  const traces = !!rt.gpu.reflection?.settings(rt.context).enabled
  return { grids, kernels: !!rt.vis.reflectionPipelines, traces }
}

/** Images of `session` drawn, a turn of the event loop after each, so what it asks lands, until
 *  `done` or fifty; the compiles its frames waited for meanwhile. */
export async function until(session: Session, done: () => boolean) {
  const waited: string[] = []
  for (let image = 0; image < 50 && !done(); image++) {
    await draw(session.backend, 1)
    for (const label of session.waitedFor()) waited.push(label)
    await turn()
  }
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
