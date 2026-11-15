/**
 * THE COMPILER MODULE'S WORD ON A RAGDOLL'S FIT (#1527): the one call of the compiler that names a
 * world's object. `ragdoll.refit` and `ragdoll.fitPart` fit the ragdoll of a root, which may hang
 * under a world's scene: there, while that world's `compiler` module is off, the fit is refused
 * (`MODULE_OFF`) before anything is fetched — the ragdolls' family included —, and again as the
 * ragdolls' code and the compiler's arrive, the module switched off meanwhile; a run already under
 * way goes on to its end, its answer data that holds nothing. A root under no world's scene, or
 * under one whose module runs, is fitted: no world's switch reaches it, as none reaches
 * `prepareInBrowser` and `listNodesInBrowser`, which name no world. A world holds nothing of the
 * compiler — its compiled module is the page's, kept by its address (`pageCompile.ts`), each run's
 * workers its call's, ended with it —: the module's stop has nothing to release.
 */
import { moduleOff } from '../../../sdk-core/src/contracts/errorCodes.ts'
import { topOf } from '../../../sdk-core/src/world/object/hangsUnder.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { families } from '../session/host/families.ts'
import { worldOfScene } from '../session/world/session.ts'
import type { World } from '../session/world/world.ts'

/** What a refusal calls a ragdoll's fit, `refit`'s and `fitPart`'s alike. */
const FIT = "A ragdoll's fit"

/** Refuses a ragdoll's fit on `root` while the compiler module of the world whose scene holds it
 *  is off (`MODULE_OFF`), naming how the source that holds it off switches it on; nothing for a
 *  root under no world's scene. */
export function refuseFitOff(root: Object3D) {
  const world = worldOfScene(topOf(root)) as World | undefined
  const state = world?.modules.state('compiler')
  if (state && !state.enabled) throw moduleOff(FIT, 'compiler', state.by)
}

/** The compiler's code for a ragdoll's fit on `root` (`browserCompiler`): refused while the
 *  compiler module of the world whose scene holds `root` is off (`refuseFitOff`), before its family
 *  is asked and again once it has arrived. */
export async function compilerForFit(root: Object3D) {
  refuseFitOff(root)
  const code = await families.browserCompiler.load()
  refuseFitOff(root)
  return code
}
