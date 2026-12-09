// A world of a module's tests that holds no session: its modules registered as a world's, over a
// scene of the test's, so a call made on that scene or a node under it reads the world's word.
import type { TestContext } from 'node:test'
import { registerWorld } from './session.ts'
import { createWorldModules } from './worldModules.ts'
import type { WorldParts } from './worldParts.ts'

/** The modules of a world over `scene`, made over the lives `lives` gives and disposed after the
 *  test, registered as a world is with `parts` and no session open: its scene names it, and its
 *  word is its modules' (`world.modules`). */
export function registeredWorld(
  t: TestContext,
  scene: object,
  {
    lives,
    parts = {},
  }: { lives?: Parameters<typeof createWorldModules>[0]['lives']; parts?: object } = {},
) {
  const modules = createWorldModules({ canvas: {} as never, changed: () => {}, lives })
  t.after(() => modules.dispose())
  const access = { session: () => null, last: () => null, awaitPages: async () => {} }
  registerWorld({ scene, modules: modules.page }, { ...access, parts: parts as WorldParts })
  return modules
}
