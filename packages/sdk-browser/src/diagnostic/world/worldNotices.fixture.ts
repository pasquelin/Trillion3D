// What the worlds' notices say, as a page channel hears them (`worldNoticeListeners`).
import { worldNoticeListeners } from './worldNotices.ts'

/** The context of each notice said under `phase` from now until `stop` is called. */
export function heardOn(phase: string) {
  const heard: Record<string, unknown>[] = []
  const stop = worldNoticeListeners.subscribe((notice) => {
    if (notice.phase === phase) heard.push(notice.context ?? {})
  })
  return { heard, stop }
}
