import { WINDOW_MS } from './frameSeries.ts'

/** A reader stays open this long after the last report that asked for it, ms: a panel that is
 *  hidden, or a page that stopped reading, does not keep the engine filing rows. */
const IDLE_MS = 3000

/** What a lazy reader opens: a reader of the engine's that `read`s since its last read and
 *  `close`s. */
type Reader<V> = { read(): V | null; close(): void }

/**
 * A reader of the engine's opened on demand (`keepOpen`: `open` at the first report that wants it,
 * a reader or the promise of one), read once a second at most (`read`, its value kept as `last`),
 * closed `IDLE_MS` after the last report that wanted it, `onClose` with it — the next report opens
 * it again —, and for good by `stop`. With no `open`, only `onClose` follows the reports.
 */
export function lazyReader<V>(
  open: (() => Reader<V> | Promise<Reader<V>>) | undefined,
  onClose?: () => void,
) {
  let reader: Reader<V> | null = null,
    pending = false,
    asked = 0,
    readAt = Number.NEGATIVE_INFINITY,
    stopped = false,
    idleTimer: ReturnType<typeof setTimeout> | undefined,
    last: V | null = null
  const close = () => {
    clearTimeout(idleTimer)
    // A reader still loading is closed as it comes.
    asked++
    pending = false
    reader?.close()
    reader = null
    onClose?.()
  }
  return {
    /** Keeps the reader open for a report that wants it: opened by the first one (unread until a
     *  second has passed), closed when none asked for `IDLE_MS`. */
    keepOpen(now: number) {
      if (stopped || (!open && !onClose)) return
      clearTimeout(idleTimer)
      idleTimer = setTimeout(close, IDLE_MS)
      if (!open || reader || pending) return
      pending = true
      readAt = now
      last = null
      const ask = ++asked
      // A reader that could not load reads nothing: the world says the family's refusal.
      Promise.resolve()
        .then(open)
        .then(
          (made) => {
            if (ask !== asked || stopped) return made.close()
            pending = false
            reader = made
          },
          () => {},
        )
    },
    /** Reads the reader once a second at most; true when it read. */
    read(now: number) {
      if (!reader || now - readAt < WINDOW_MS) return false
      readAt = now
      last = reader.read()
      return true
    },
    /** What the last read returned, `null` before one. */
    last: () => last,
    /** Lets the reader go for good. */
    stop() {
      stopped = true
      close()
    },
  }
}
