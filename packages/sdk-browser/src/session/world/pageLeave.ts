/** @internal How long a page stays hidden before its worlds give their GPU back, ms: a glance at another tab
 *  keeps the scene drawn; a page left behind holds none of the GPU's memory. */
export const HIDDEN_RELEASE_MS = 10_000

/** What a world gives back as its page leaves: `release` its session while the page is hidden
 *  (opened again once it is shown, `pageShown`), `dispose` all of it once the page is gone. */
export interface LeavingWorld {
  release(): void
  dispose(): void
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
  if (until?.aborted) return Promise.reject(until.reason)
  return new Promise((done, fail) => {
    const stop = () => {
      doc.removeEventListener('visibilitychange', seen)
      until?.removeEventListener('abort', given)
    }
    const seen = () => {
      if (pageHidden()) return
      stop()
      done()
    }
    const given = () => (stop(), fail(until!.reason))
    doc.addEventListener('visibilitychange', seen)
    until?.addEventListener('abort', given, { once: true })
  })
}

/**
 * Watches the page of `world`: hidden `HIDDEN_RELEASE_MS` in a row, the world gives its session
 * back (`release`), to open it again once the page is shown; unloaded — left, reloaded, its frame
 * removed from its parent — it is disposed, so its device's memory comes back now, not once the
 * browser collects the page; kept by the browser for a back navigation (`persisted`), it is
 * released. Several tabs of the engine, or a gallery that changes its example, never stack their
 * scenes on one GPU. Returns what stops watching; without a page, nothing is watched.
 */
export function watchPageLeave(world: LeavingWorld): () => void {
  const doc = globalThis.document,
    win = globalThis as unknown as Partial<Window>
  if (!doc || !win.addEventListener || !win.removeEventListener) return () => {}
  let timer: ReturnType<typeof setTimeout> | undefined
  const visibility = () => {
    clearTimeout(timer)
    if (pageHidden()) timer = setTimeout(() => world.release(), HIDDEN_RELEASE_MS)
  }
  const pagehide = (event: Event) =>
    (event as PageTransitionEvent).persisted ? world.release() : world.dispose()
  doc.addEventListener('visibilitychange', visibility)
  win.addEventListener('pagehide', pagehide)
  visibility()
  return () => {
    clearTimeout(timer)
    doc.removeEventListener('visibilitychange', visibility)
    win.removeEventListener!('pagehide', pagehide)
  }
}
