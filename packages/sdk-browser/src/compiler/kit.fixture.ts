/** The browser compiler's kit: a world of its own modules whose scene a node may hang under, for
 *  the tests that fit a ragdoll in it, the module's own and those outside it. Test code
 *  (`*.fixture.ts`): only a test, a fixture, `bench/`, `scripts/` or `tests/` may import it
 *  (`check:module-borders`). */
import { Group } from '../../../sdk-core/src/world/object/object3d.ts'
import { registerWorld } from '../session/world/session.ts'
import { createWorldModules } from '../session/world/worldModules.ts'

/** A world of its own modules over a scene of its own (a group: the gate reads its identity
 *  alone), registered as a world's with its modules among its parts, so a node under that scene
 *  names it (`worldOfScene`) and a fit there runs under its compiler's stop; `modules` its page's
 *  words (`world.modules`), `dispose` its modules' disposal (`WorldModules.dispose`), `stop` the
 *  signal its fits run under now (`CompilerLife.signal`). */
export function compilerWorld() {
  const scene = new Group()
  const made = createWorldModules({ canvas: {} as never, changed() {} })
  const modules = made.page
  const parts = { modules: made } as never
  const access = { session: () => null, last: () => null, awaitPages: async () => {}, parts }
  registerWorld({ scene, modules }, access)
  return { scene, modules, dispose: () => made.dispose(), stop: () => made.compiler.signal() }
}
