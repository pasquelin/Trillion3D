/**
 * THE COMPILER MODULE'S WORD ON A RAGDOLL'S FIT (#1527): the one call of the compiler that names a
 * world's object. `ragdoll.refit` and `ragdoll.fitPart` fit the ragdoll of a root, which may hang
 * under a world's scene: there, while that world's `compiler` module is off, the fit is refused
 * (`MODULE_OFF`) before anything is fetched — the ragdolls' family included —, and again as the
 * ragdolls' code and the compiler's arrive; then its run goes under the world's stop
 * (`CompilerLife`): the module switched off while the compiler's WebAssembly is fetched and compiled,
 * or while its workers run, refuses the fit at once with that refusal, its run cancelled as a
 * page's own signal cancels it — no host started, or the host told to stop and ended in the
 * background, past its grace at most (`runHost`); a fit the page stopped first keeps its own end. A root under no world's scene, or under one whose module runs, is fitted: no world's switch
 * reaches it, as none reaches `prepareInBrowser` and `listNodesInBrowser`, which name no world. A
 * world holds nothing else of the compiler: its compiled module is the page's, kept by its address
 * once compiled (`pageCompile.ts`), and each run's workers are its call's, ended with it.
 */
import { moduleOff } from '../../../sdk-core/src/contracts/errorCodes.ts'
import type { ModuleReason, ModuleState } from '../../../sdk-core/src/modules/descriptor.ts'
import { followSignal } from '../../../sdk-core/src/runtime/followSignal.ts'
import { topOf } from '../../../sdk-core/src/world/object/hangsUnder.ts'
import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import { families } from '../session/host/families.ts'
import { loadModuleFamily, refuseModuleOff } from '../session/world/liveModuleState.ts'
import { worldOfScene, worldPartsOf } from '../session/world/session.ts'
import type { World } from '../session/world/world.ts'
import type { CompilerLife } from '../session/world/worldModules.ts'
import type { BrowserListOptions, BrowserSource } from './browserCompile.ts'

/** What a refusal calls a ragdoll's fit, `refit`'s and `fitPart`'s alike. */
const FIT = "A ragdoll's fit"

/** What a compiler module's stop aborts the world's fits with: who switched it off. A marker, no
 *  error: each fit it stops is refused by an error of its own (`moduleOff`), never one shared. */
interface FitsStopped {
  readonly by: ModuleReason
}

/** The world whose scene holds `root`, none under no world's scene or a disposed world's. */
const worldOf = (root: Object3D) => worldOfScene(topOf(root)) as World | undefined

/** Refuses a ragdoll's fit on `root` while the compiler module of the world whose scene holds it
 *  is off, or that world is disposed (`MODULE_OFF`), naming how the source that holds it off
 *  switches it on; nothing for a root under no world's scene. */
export const refuseFitOff = (root: Object3D) =>
  refuseModuleOff(FIT, 'compiler', worldOf(root)?.modules)

/**
 * The compiler module's life in a world (`CompilerLife`), its state read by `state`
 * (`world.modules.state('compiler')`): `signal` gives the stop the world's fits run under now;
 * `stop`, the module's, aborts it with who switched the module off (`FitsStopped`), each fit then
 * refused by its own error (`MODULE_OFF`, naming how that source switches it on), and `start` makes a new one for the fits from then on. A world
 * being disposed (`disposed`) stops its modules: that stop aborts nothing — its scene names no world
 * from then on, and a fit under way goes on as one under no world's scene.
 */
export function createCompilerLife(
  state: () => ModuleState,
  disposed: () => boolean,
): CompilerLife {
  let runs = new AbortController()
  return {
    start() {
      runs = new AbortController()
    },
    stop() {
      if (!disposed()) runs.abort({ by: state().by } satisfies FitsStopped)
    },
    signal: () => runs.signal,
  }
}

/** The compiler's fit for a ragdoll on `root` (`browserCompiler`): refused while the compiler
 *  module of the world whose scene holds `root` is off (`refuseFitOff`), before its family is asked
 *  and again once it has arrived; its run under a signal of its own following that world's stop
 *  and the page's own signal, both let go as it ends; the module switched off meanwhile refuses it
 *  at once with its own error — never told as a cancelled fit. */
export async function compilerForFit(root: Object3D) {
  const refuse = () => refuseFitOff(root)
  const { fitRagdollInPage } = await loadModuleFamily(families.browserCompiler, refuse)
  const world = worldOf(root)
  const stop = world && worldPartsOf(world)?.modules.compiler.signal()
  return {
    async fitRagdollInPage(
      source: BrowserSource,
      job: BrowserListOptions,
      forced: readonly number[],
    ) {
      if (!stop) return fitRagdollInPage(source, job, forced)
      // A signal of the fit's own, following the page's and the world's: both let go as it ends,
      // so the world's long-lived stop holds nothing of a fit past it.
      const own = new AbortController()
      const leaves = [followSignal(own, job.signal), followSignal(own, stop)]
      // The module's stop refuses the fit at once, its run told to stop and ended in the background
      // (`runHost`); only where that stop is what aborted the fit's signal: a page that stopped its
      // own fit first keeps its own end, whatever the module does meanwhile.
      const refused = new Promise<never>((_, reject) => {
        const refuse = () => {
          if (own.signal.reason === stop.reason)
            reject(moduleOff(FIT, 'compiler', (stop.reason as FitsStopped).by))
        }
        if (own.signal.aborted) refuse()
        else {
          own.signal.addEventListener('abort', refuse, { once: true })
          leaves.push(() => own.signal.removeEventListener('abort', refuse))
        }
      })
      try {
        const run = fitRagdollInPage(source, { ...job, signal: own.signal }, forced)
        return await Promise.race([run, refused])
      } finally {
        for (const leave of leaves) leave()
      }
    },
  }
}
