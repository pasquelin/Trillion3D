import type { TimeImage } from '../../../../sdk-core/src/diagnostic/frameTime.ts'
import type {
  WhyCountsByName,
  WhyHandle,
  WhyImage,
  WhyProgress,
  WhyViewRole,
  WhyWindow,
} from '../../diagnostic/why/types.ts'
import { lazyReader } from './lazyReader.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'

/** What the stats module reads of why a world's images were drawn or held
 *  (`world.diagnostic.why`), and the sessions the world has opened so far
 *  (`world.diagnostic.sessions`); a build without the instrument has none. */
export interface WhyWorld {
  diagnostic?: { why?: { open(): Promise<WhyHandle> }; readonly sessions?: number }
}

/** The main view's images the strip draws: the last 512, as the record details. */
const STRIP_IMAGES = 512

/** The kinds of names a why window counts, in its order (`WhyCountsByName`). */
export const WHY_COUNTS = ['verdicts', 'reasons', 'terms', 'causes'] as const

/** What the panel holds of the why windows read since the reader last opened (the panel unfolded,
 *  the window reset, the page shown again after the reader closed on its own) or the world opened a
 *  session: their counts summed by view role and name, the frames
 *  they span, the main view's last convergence (`progressOld` when the last window compared none:
 *  a view moving or held), the main view's last images, the frame's time images read beside them
 *  (for an image's own time), and the image the viewer points at. */
export interface WhyTally {
  readonly counts: Partial<Record<WhyViewRole, WhyCountsByName>>
  frames: { from: number; to: number } | null
  progress: WhyProgress | null
  progressOld: boolean
  readonly images: WhyImage[]
  readonly times: TimeImage[]
  selected: WhyImage | null
}

const emptyTally = (): WhyTally => ({
  counts: {},
  frames: null,
  progress: null,
  progressOld: false,
  images: [],
  times: [],
  selected: null,
})

/** Whether `tally` holds nothing read. */
const holdsNothing = (tally: WhyTally) =>
  !tally.frames &&
  !tally.progress &&
  !tally.images.length &&
  !tally.times.length &&
  !tally.selected &&
  !Object.keys(tally.counts).length

/** `list` with `items` added at its end, its oldest dropped past `most`. */
export function keepLast<T>(list: T[], items: readonly T[], most: number) {
  appendAll(list, items)
  if (list.length > most) list.splice(0, list.length - most)
}

/** `window` added to `tally`: its counts role by role and name by name, its frames joined to the
 *  span, its convergence, the main view's images. */
function fold(tally: WhyTally, window: WhyWindow) {
  for (const [role, counts] of Object.entries(window.counts) as [WhyViewRole, WhyCountsByName][]) {
    const sum = (tally.counts[role] ??= { verdicts: {}, reasons: {}, terms: {}, causes: {} })
    for (const kind of WHY_COUNTS)
      for (const [name, n] of Object.entries(counts[kind]))
        sum[kind][name] = (sum[kind][name] ?? 0) + n
  }
  if (window.frames)
    tally.frames = { from: tally.frames?.from ?? window.frames.from, to: window.frames.to }
  tally.progressOld = tally.progress !== null && window.progress === null
  tally.progress = window.progress ?? tally.progress
  keepLast(
    tally.images,
    window.images.filter(({ role }) => role === 'main'),
    STRIP_IMAGES,
  )
}

/**
 * The time image of the main view's image at `at` of `images` (`WhyTally.images`, oldest first)
 * among `times` (`TimeWindow.images`, oldest first), joined by their image number: both number a
 * frame by its main image, within a session. An image held on an answer shares the next one's
 * number, and each image of that number takes its own: the newest are joined first, each to the
 * newest time image of its verdict left, else to the newest left. `null` when the time reader has
 * not read it. Run for the image shown only.
 */
export function timeOf(images: readonly WhyImage[], at: number, times: readonly TimeImage[]) {
  const { frame } = images[at]
  const same = times.filter((time) => time.frame === frame)
  let joined: TimeImage | null = null
  for (let k = images.length - 1; k >= at; k--) {
    if (images[k].frame !== frame) continue
    const found = same.findLastIndex(({ verdict }) => verdict === images[k].verdict)
    joined = same.splice(found < 0 ? same.length - 1 : found, 1)[0] ?? null
  }
  return joined
}

/** The world's sessions as the tally last saw them (`seen`), and whether the next why window and
 *  the next time images read are left out: they may hold two sessions' images, or the window spans
 *  a pause (`skip`). */
interface LeftOut {
  seen: number | undefined
  why: boolean
  times: boolean
}

/** `window` as the tally takes it: `null` when none was read, or when `left` leaves it out (that
 *  leaving spent). */
function admitted(left: LeftOut, window: WhyWindow | null) {
  if (!window || !left.why) return window
  left.why = false
  return null
}

/** Points `tally` at `image` of the strip's (`null`, or one the tally no longer holds, the last);
 *  true when it changed. */
function selectIn(tally: WhyTally, image: object | null) {
  const held = tally.images.find((one) => one === image) ?? null
  if (tally.selected === held) return false
  tally.selected = held
  return true
}

/**
 * The stats module's reader of why a world's images were drawn or held
 * (`world.diagnostic.why`), open only while the panel is open (`keepOpen` at each of its full
 * reports, `release` at a folded one): read once every `periodMs` (`read`), each window folded into
 * the tally beside the frame's time images read meanwhile (for an image's own time); `select` the
 * image the viewer points at. The tally spans one opening of the reader: emptied as it opens again
 * — after a release, a `reset`, or the idle close of a hidden page —, and by a release, so no count,
 * image or frame spans a time the reader did not read. Both number their
 * images within a session: when the world opens one (`diagnostic.sessions`), the tally is emptied
 * and the next why window and time images are left out of it, since they may hold both sessions'
 * images; so is the next why window after a pause (`skip`). A window left out is given to nothing
 * else (`read` returns `null`): the reader alone decides, and what the collector keeps follows. A
 * world with no such instrument reads none (`state` `missing`).
 */
export function whyReader(world: WhyWorld, periodMs: number) {
  const { diagnostic } = world
  const why = diagnostic?.why
  const reader = lazyReader<WhyWindow>(why && (() => why.open()), undefined, periodMs)
  let tally = emptyTally()
  const left: LeftOut = { seen: undefined, why: false, times: false }
  // Released at each folded report: a tally that holds nothing is kept, nothing made.
  const restart = () => {
    if (!holdsNothing(tally)) tally = emptyTally()
  }
  const release = () => {
    reader.release()
    restart()
  }
  // A session opened since the last read: what the tally holds is another session's.
  const follow = () => {
    if (diagnostic?.sessions === left.seen) return
    Object.assign(left, { seen: diagnostic?.sessions, why: true, times: true })
    tally = emptyTally()
  }
  return {
    /** Keeps the reader open; one that opens starts the tally anew, with the world's session as
     *  it stands: its first window spans neither a session's opening nor a pause. */
    keepOpen(now: number) {
      if (reader.state() === 'closed') {
        Object.assign(left, { seen: diagnostic?.sessions, why: false })
        restart()
      }
      reader.keepOpen(now)
    },
    release,
    state: reader.state,
    /** Keeps the time images `times` read beside the why images (twice the strip's: they land
     *  later), then reads the images since the last read, once a period at most: the window read
     *  and folded into the tally, `null` when none was or the one read is left out. */
    read(now: number, times: readonly TimeImage[] | null): WhyWindow | null {
      follow()
      if (times && left.times) left.times = false
      else if (times) keepLast(tally.times, times, 2 * STRIP_IMAGES)
      const window = admitted(left, reader.read(now) ? reader.last() : null)
      if (window) fold(tally, window)
      return window
    },
    /** The next why window spans a time the collector did not read (a pause): left out, as one
     *  read across a session's opening. */
    skip() {
      left.why = true
    },
    tally: () => tally,
    /** Points at `image` of the strip's (`selectIn`); true when it changed. */
    select: (image: object | null) => selectIn(tally, image),
    /** Forgets what was read: the next opening starts the window. */
    reset: release,
    stop: reader.stop,
  }
}
