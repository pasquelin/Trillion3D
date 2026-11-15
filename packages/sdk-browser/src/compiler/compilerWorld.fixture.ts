// What the compiler module's tests share: a world of its own modules over a scene of its own,
// registered so a node under that scene names it (`worldOfScene`). A fixture: no test of its own.
import { Group } from '../../../sdk-core/src/world/object/object3d.ts'
import { registerWorld } from '../session/world/session.ts'
import { createWorldModules } from '../session/world/worldModules.ts'

/** A world of its own modules over a scene of its own (a group: the gate reads its identity
 *  alone), registered as a world's; `modules` its page's words (`world.modules`). */
export function compilerWorld() {
  const scene = new Group()
  const modules = createWorldModules({ canvas: {} as never, changed() {} }).page
  const access = { session: () => null, last: () => null, awaitPages: async () => {} }
  registerWorld({ scene, modules }, access)
  return { scene, modules }
}
