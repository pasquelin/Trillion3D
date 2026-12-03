import { createDeferred } from '../../../../sdk-core/src/runtime/deferred.ts'
import { waited } from '../../../../sdk-core/src/runtime/sharedRead.ts'

/** @internal How long a page stays hidden before its worlds give their GPU back, ms: a glance at another tab
 *  keeps the scene drawn; a page left behind holds none of the GPU's memory. Counted from the moment
 *  the page was hidden, or from the moment nobody waited on the world any more, whichever is later
 *  (`watchPageLeave`). */
export const HIDDEN_RELEASE_MS = 10_000

/** @internal How long at most, ms, an operation in flight on a world (`SessionLeases`) keeps its
 *  session while its page is hidden, counted from the moment the page was hidden: past it, the
 *  world gives its session back all the same — a page left hidden for good holds none of the GPU's
 *  memory — and the operation carries on with the session opened once the page is shown
 *  (`pose.runPath`). */
export const HIDDEN_LEASE_MS = 60_000

/** What a person in front of the world waits for (`world.loading`, `loading/state.ts`): whether one
 *  does now, and each change of it heard till the remover is called. */
interface LeavingWait {
  read(): { readonly waiting: boolean }
  listen(hook: () => void): () => void
}

/**
 * The leases on a world's session: an operation that draws through the session over many frames —
 * a camera path (`pose.runPath`), a capture — takes one as it starts (`take`) and ends it as it
 * ends, once, whatever its outcome. A hidden page keeps its world's session while one is held, at
 * most `HIDDEN_LEASE_MS` (`watchPageLeave`), so a page covered for a while finds its operation
 * where it left it; `listen` hears each lease end till its remover is called.
 */
export function sessionLeases() {
  let count = 0
  const hooks = new Set<() => void>()
  return {
    /** Whether an operation in flight holds the session. */
    get held() {
      return count > 0
    },
    /** A lease taken: returns its end, which ends it once. */
    take() {
      count++
      let ended = false
      return () => {
        if (ended) return
        ended = true
        count--
        for (const hook of [...hooks]) hook()
      }
    },
    listen(hook: () => void) {
      hooks.add(hook)
      return () => void hooks.delete(hook)
    },
  }
}

/** The leases on a world's session (`sessionLeases`). */
export type SessionLeases = ReturnType<typeof sessionLeases>

/** What a world gives back as its page leaves: `release` its session while the page is hidden
 *  (opened again once it is shown, `pageShown`), `dispose` all of it once the page is gone; its
 *  `loading` says whether a person waits on it, which keeps its session while hidden, and its
 *  `leases` whether an operation in flight draws through it, which keeps it a while. */
export interface LeavingWorld {
  release(): void
  dispose(): void
  loading: LeavingWait
  leases: Pick<SessionLeases, 'held' | 'listen'>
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
 * image would never come. An operation in flight on the world (`leases`: a camera path, a
 * capture) keeps it as well, at most `HIDDEN_LEASE_MS` from the moment the page was hidden: past
 * that bound, nobody waiting on it, the world is released at once, and the operation carries on
 * with the session opened once the page is shown. Read as the delay ends, not as the page hides:
 * once nobody waits and no lease holds it, its changes heard meanwhile, the delay starts again, so
 * a world whose opening ends while hidden gives its GPU back `HIDDEN_RELEASE_MS` later. Unloaded
 * — left, reloaded, its frame removed from its parent — it is disposed, so its device's memory comes back now, not once the
 * browser collects the page; kept by the browser for a back navigation (`persisted`), it is
 * released, waited on or not. Several tabs of the engine, or a gallery that changes its example,
 * never stack their scenes on one GPU. Returns what stops watching; without a page, nothing is
 * watched.
 */
export function watchPageLeave(world: LeavingWorld): () => void {
  const doc = globalThis.document,
    win = globalThis as unknown as Partial<Window>
  if (!doc || !win.addEventListener || !win.removeEventListener) return () => {}
  const { loading, leases } = world
  let timer: ReturnType<typeof setTimeout> | undefined
  let bound: ReturnType<typeof setTimeout> | undefined
  let unhear: (() => void) | undefined
  let leaseOver = false
  // What keeps a hidden world's session: a person waiting on it, or a lease till its bound.
  const kept = () => loading.read().waiting || (leases.held && !leaseOver)
  const stopWaiting = () => {
    clearTimeout(timer)
    unhear?.()
    unhear = undefined
  }
  const countDown = () => (timer = setTimeout(hiddenLong, HIDDEN_RELEASE_MS))
  const heard = () => {
    if (kept()) return
    stopWaiting()
    countDown()
  }
  // Hidden the whole delay: released, or heard till nobody keeps it, then counted down again.
  const hiddenLong = () => {
    if (!kept()) return world.release()
    const unwait = loading.listen(heard),
      unlease = leases.listen(heard)
    unhear = () => (unwait(), unlease())
  }
  // Hidden past the bound: a lease keeps it no longer; kept by it alone, released now.
  const leaseEnds = () => {
    leaseOver = true
    if (!unhear || kept()) return
    stopWaiting()
    world.release()
  }
  const visibility = () => {
    stopWaiting()
    clearTimeout(bound)
    leaseOver = false
    if (!pageHidden()) return
    countDown()
    bound = setTimeout(leaseEnds, HIDDEN_LEASE_MS)
  }
  const pagehide = (event: Event) =>
    (event as PageTransitionEvent).persisted ? world.release() : world.dispose()
  doc.addEventListener('visibilitychange', visibility)
  win.addEventListener('pagehide', pagehide)
  visibility()
  return () => {
    stopWaiting()
    clearTimeout(bound)
    doc.removeEventListener('visibilitychange', visibility)
    win.removeEventListener!('pagehide', pagehide)
  }
}
