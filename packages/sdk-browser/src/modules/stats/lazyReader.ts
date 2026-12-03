import { WINDOW_MS } from './frameSeries.ts'

/** A reader stays open this long after the last report that asked for it, ms: a panel that is
 *  hidden, or a page that stopped reading, does not keep the engine filing rows. */
const IDLE_MS = 3000

/** What a lazy reader opens: a reader of the engine's that `read`s since its last read and
 *  `close`s. */
type Reader<V> = { read(): V | null; close(): void }

/** Where a lazy reader stands: none open, loading, open, refused (its family did not load), or
 *  nothing to open (the world's build has no such instrument). */
export type ReaderState = 'closed' | 'opening' | 'reading' | 'failed' | 'missing'

/** Where one lazy reader stands: its reader once open, whether one is loading or was refused,
 *  the count of its openings and closes (an opening overtaken closes what it opened as it lands),
 *  when it was last read, whether it was let go for good, its idle timer, its last value. */
interface Lazy<V> {
  reader: Reader<V> | null
  pending: boolean
  failed: boolean
  asked: number
  readAt: number
  stopped: boolean
  idleTimer: ReturnType<typeof setTimeout> | undefined
  last: V | null
}

/** Opens `lazy`'s reader by `open` at `now`, its window unread till a period has passed: the last
 *  value read stays meanwhile, so a reader opened again shows what it read before till it reads
 *  anew. A reader that could not load reads nothing, and is not asked again until it closes: the
 *  world says the family's refusal. */
function openLazy<V>(lazy: Lazy<V>, open: () => Reader<V> | Promise<Reader<V>>, now: number) {
  lazy.pending = true
  lazy.readAt = now
  const ask = ++lazy.asked
  Promise.resolve()
    .then(open)
    .then(
      (made) => {
        if (ask !== lazy.asked || lazy.stopped) return made.close()
        lazy.pending = false
        lazy.reader = made
      },
      () => {
        if (ask === lazy.asked) lazy.failed = true
      },
    )
}

/** Where `lazy`, opened by `open`, stands (`ReaderState`). */
function stateOf(lazy: Lazy<unknown>, open: unknown): ReaderState {
  if (!open) return 'missing'
  if (lazy.reader) return 'reading'
  if (lazy.failed) return 'failed'
  return lazy.pending ? 'opening' : 'closed'
}

/**
 * A reader of the engine's opened on demand (`keepOpen`: `open` at the first report that wants it,
 * a reader or the promise of one), read once every `periodMs` at most (`read`, its value kept as
 * `last`), closed `IDLE_MS` after the last report that wanted it, or at once by `release`,
 * `onClose` with it — the next report opens it again —, and for good by `stop`. With no `open`,
 * only `onClose` follows the reports.
 */
export function lazyReader<V>(
  open: (() => Reader<V> | Promise<Reader<V>>) | undefined,
  onClose?: () => void,
  periodMs = WINDOW_MS,
) {
  const lazy: Lazy<V> = {
    reader: null,
    pending: false,
    failed: false,
    asked: 0,
    readAt: Number.NEGATIVE_INFINITY,
    stopped: false,
    idleTimer: undefined,
    last: null,
  }
  const close = () => {
    clearTimeout(lazy.idleTimer)
    // A reader still loading is closed as it comes.
    lazy.asked++
    lazy.pending = lazy.failed = false
    lazy.reader?.close()
    lazy.reader = null
    onClose?.()
  }
  return {
    /** Keeps the reader open for a report that wants it: opened by the first one (unread until a
     *  period has passed), closed when none asked for `IDLE_MS`. */
    keepOpen(now: number) {
      if (lazy.stopped || (!open && !onClose)) return
      clearTimeout(lazy.idleTimer)
      lazy.idleTimer = setTimeout(close, IDLE_MS)
      if (open && !lazy.reader && !lazy.pending) openLazy(lazy, open, now)
    },
    /** Reads the reader once a period at most; true when it read. */
    read(now: number) {
      if (!lazy.reader || now - lazy.readAt < periodMs) return false
      lazy.readAt = now
      lazy.last = lazy.reader.read()
      return true
    },
    /** What the last read returned, kept across a closing and an opening again; `null` before
     *  one. */
    last: () => lazy.last,
    /** Closes the reader now: the engine records nothing more for it until a report wants it
     *  again, and its next opening starts its window. */
    release() {
      if (lazy.reader || lazy.pending) close()
    },
    /** Where the reader stands (`ReaderState`). */
    state: () => stateOf(lazy, open),
    /** Lets the reader go for good. */
    stop() {
      lazy.stopped = true
      close()
    },
  }
}
