import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { waited } from '../../../../sdk-core/src/runtime/sharedRead.ts'

/** @internal How long a page stays hidden before its worlds give their GPU back, ms: a glance at another tab
 *  keeps the scene drawn; a page left behind holds none of the GPU's memory. Counted from the moment
 *  the page was hidden, or from the moment nobody waited on the world any more, whichever is later
 *  (`watchPageLeave`). */
export const HIDDEN_RELEASE_MS = 10_000

/** What a person in front of the world waits for (`world.loading`, `loading/state.ts`): whether one
 *  does now, and each change of it heard till the remover is called. */
interface LeavingWait {
  read(): { readonly waiting: boolean }
  listen(hook: () => void): () => void
}

/** What a world gives back as its page leaves: `release` its session while the page is hidden
 *  (opened again once it is shown, `pageShown`), `dispose` all of it once the page is gone; its
 *  `loading` says whether a person waits on it, which keeps its session while hidden. */
export interface LeavingWorld {
  release(): void
  dispose(): void
  loading: LeavingWait
}

/** Whether the page is hidden: a background tab, a minimised window. */
export const pageHidden = () => globalThis.document?.visibilityState === 'hidden'

/** Settles once the page is shown — at once where it is, or where there is no page: a hidden page
 *  opens no session, so a tab opened in the background, or one hidden a while, holds no GPU
 *  memory until it is looked at. Refused with `until`'s reason once it aborts, its listener taken
 *  off: a world disposed while it waits is let go then, not once the page is shown. */
export function pageShown(until?: AbortSignal): Promise<void> {
  const doc = globalThis.document
  if (!pageHidden()) return Promise.resolve()
  const { promise, resolve } = createDeferred<void>()
  const seen = () => {
    if (pageHidden()) return
    doc.removeEventListener('visibilitychange', seen)
    resolve()
  }
  doc.addEventListener('visibilitychange', seen)
  return waited(promise, until, () => doc.removeEventListener('visibilitychange', seen))
}

/**
 * Watches the page of `world`: hidden `HIDDEN_RELEASE_MS` in a row, the world gives its session
 * back (`release`), to open it again once the page is shown — unless a person waits on it then
 * (`world.loading.waiting`: its first image still to come — unless its page told it not to draw
 * (`world.drawing`) once its session is open —, a session opening again, a model loading). That
 * wait is the work a person who looks at another tab comes back for: thrown away, each return would
 * start the opening anew — its programs compiled again, its fields built from naught — and its
 * image would never come. Read as the delay ends, not as the page hides: once
 * nobody waits, its changes heard meanwhile, the delay starts again, so a world whose opening ends
 * while hidden gives its GPU back `HIDDEN_RELEASE_MS` later. Unloaded — left, reloaded, its frame
 * removed from its parent — it is disposed, so its device's memory comes back now, not once the
 * browser collects the page; kept by the browser for a back navigation (`persisted`), it is
 * released, waited on or not. Several tabs of the engine, or a gallery that changes its example,
 * never stack their scenes on one GPU. Returns what stops watching; without a page, nothing is
 * watched.
 */
export function watchPageLeave(world: LeavingWorld): () => void {
  const doc = globalThis.document,
    win = globalThis as unknown as Partial<Window>
  if (!doc || !win.addEventListener || !win.removeEventListener) return () => {}
  const { loading } = world
  let timer: ReturnType<typeof setTimeout> | undefined
  let unhear: (() => void) | undefined
  const stopWaiting = () => {
    clearTimeout(timer)
    unhear?.()
    unhear = undefined
  }
  const countDown = () => (timer = setTimeout(hiddenLong, HIDDEN_RELEASE_MS))
  // Hidden the whole delay: released, or heard till nobody waits on it, then counted down again.
  const hiddenLong = () => {
    if (!loading.read().waiting) return world.release()
    unhear = loading.listen(() => {
      if (loading.read().waiting) return
      stopWaiting()
      countDown()
    })
  }
  const visibility = () => {
    stopWaiting()
    if (pageHidden()) countDown()
  }
  const pagehide = (event: Event) =>
    (event as PageTransitionEvent).persisted ? world.release() : world.dispose()
  doc.addEventListener('visibilitychange', visibility)
  win.addEventListener('pagehide', pagehide)
  visibility()
  return () => {
    stopWaiting()
    doc.removeEventListener('visibilitychange', visibility)
    win.removeEventListener!('pagehide', pagehide)
  }
}
