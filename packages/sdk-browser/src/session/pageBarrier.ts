import { createDeferred } from '../../../sdk-core/src/runtime/deferred.ts'

/**
 * THE BARRIER OF A WAIT FOR PAGES, which the world's frames wait out: while a wait for pages draws
 * its images of the pose (`awaitEnginePages`, a render and its flush), no frame of the world is
 * drawn nor stepped — no clip, body or particle moves, neither the session's loop nor
 * `world.render` interleaves an image —, as Unreal's game thread ticks nothing while it flushes
 * (`FlushAsyncLoading`, `IStreamingManager::BlockTillAllRequestsFinished`). Motion is no pending
 * work: a pose moved under the barrier stales the shadow pages and asks the texture tiles the
 * barrier converges on, which then draws to its bounds at every flush, a clip playing as long as
 * the wait. Its reads hold nothing: the world moves while the pages travel, and the barrier's next
 * image draws the pose as it stands.
 */
export function createPageBarrier() {
  let holding = 0,
    through: ReturnType<typeof createDeferred<void>> | undefined
  return {
    /** Settles once no barrier draws; none while none does. */
    get running(): Promise<void> | undefined {
      return through?.promise
    },
    /** `draw`, the images of a wait, behind the barrier: the frames wait until the last is through,
     *  whether it settles or fails. */
    async hold<T>(draw: () => Promise<T>): Promise<T> {
      if (holding++ === 0) through = createDeferred<void>()
      try {
        return await draw()
      } finally {
        if (--holding === 0) {
          through!.resolve()
          through = undefined
        }
      }
    },
  }
}

export type PageBarrier = ReturnType<typeof createPageBarrier>
