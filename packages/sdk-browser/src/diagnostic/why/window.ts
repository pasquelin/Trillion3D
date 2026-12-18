import { rowAt } from '../rowRing.ts'
import { openRowWindow, spanFrames, type RowSpan } from '../rowWindow.ts'
import {
  DEVICE_ANSWER,
  DEVICE_ANSWERS,
  DRAWN_BECAUSE,
  EVERY_IMAGE_TERMS,
  FRAME_VERDICTS,
  NOT_DRAWN_REASONS,
  UNSETTLED_REASONS,
  VIEW_ROLES,
  WHY_CAUSES,
} from './names.ts'
import { bitNames, nameAt } from './naming.ts'
import {
  COUNTED,
  heldCompileAt,
  ROLE_COUNTS,
  WHY_WORD,
  type WhyReader,
  type WhyRecord,
} from './record.ts'
import type {
  WhyCountsByName,
  WhyHandle,
  WhyImage,
  WhyProgress,
  WhyProgressCounts,
  WhyWindow,
} from './types.ts'

/** The image recorded at word `at` of `why`'s ring, by name. */
function imageAt(why: WhyRecord, ring: Int32Array, at: number): WhyImage {
  const because = ring[at + WHY_WORD.because],
    retry = ring[at + WHY_WORD.retry],
    answer = ring[at + WHY_WORD.answer]
  return {
    frame: ring[at + WHY_WORD.frame],
    viewImage: ring[at + WHY_WORD.viewImage],
    image: ring[at + WHY_WORD.image],
    atMs: ring[at + WHY_WORD.atMs],
    view: ring[at + WHY_WORD.view],
    role: VIEW_ROLES[ring[at + WHY_WORD.role]],
    verdict: FRAME_VERDICTS[ring[at + WHY_WORD.verdict]],
    because: nameAt(DRAWN_BECAUSE, because),
    reasons: bitNames(UNSETTLED_REASONS, ring, at + WHY_WORD.unsettled),
    // A term that drew the image is its reason: the terms open `DRAWN_BECAUSE`.
    term: nameAt(EVERY_IMAGE_TERMS, because),
    causes: bitNames(WHY_CAUSES, ring, at + WHY_WORD.causes),
    answer: nameAt(DEVICE_ANSWERS, answer),
    retryInMs: retry >= 0 ? retry : null,
    compile: answer === DEVICE_ANSWER.pipelines ? heldCompileAt(why, at) : null,
    notDrawn: nameAt(NOT_DRAWN_REASONS, ring[at + WHY_WORD.notDrawn]),
  }
}

/** The images of `span` still in the ring, oldest first. */
function imagesOf(why: WhyRecord, { first, count }: RowSpan) {
  const { ring } = why,
    images: WhyImage[] = []
  for (let k = 0; k < count; k++) images.push(imageAt(why, ring.rows!, rowAt(ring, first + k)))
  return images
}

/** One role's counts gained since `seen`, by name, from `from`; `null` when it gained none. */
function roleCounts(counts: Uint32Array, seen: Uint32Array, from: number) {
  let any = false
  const named: WhyCountsByName = { verdicts: {}, reasons: {}, terms: {}, causes: {} }
  for (const { name, names, at } of COUNTED)
    for (let k = 0; k < names.length; k++) {
      const i = from + at + k
      if (counts[i] <= seen[i]) continue
      named[name][names[k]] = counts[i] - seen[i]
      any = true
    }
  return any ? named : null
}

/** What `counts` gained since `seen`, by role and name, the roles that gained none left out;
 *  `seen` then catches up. */
function countsSince(counts: Uint32Array, seen: Uint32Array) {
  const byRole: WhyWindow['counts'] = {}
  VIEW_ROLES.forEach((role, at) => {
    const named = roleCounts(counts, seen, at * ROLE_COUNTS)
    if (named) byRole[role] = named
  })
  seen.set(counts)
  return byRole
}

/** The progress the frame path wrote, as a reader reads it: `null` for a view that never changed. */
const progressOf = ({
  sinceChange,
  forgetting,
  images,
  needed,
}: WhyProgressCounts): WhyProgress => ({
  sinceChange: Number.isFinite(sinceChange) ? sinceChange : null,
  forgetting,
  images,
  needed,
})

/** What removes `reader` from `why`'s readers: made apart from the handle, whose window a closure
 *  of its scope would hold, so the window is collected (`openRowWindow`'s `onClose`). */
const leaves = (why: WhyRecord, reader: WhyReader) => () => {
  const at = why.readers.indexOf(reader)
  if (at >= 0) why.readers.splice(at, 1)
}

/**
 * A reader of `why` (`world.diagnostic.why.open()`): the first one open makes the ring, and the
 * frame path records into it from the next image (`recordDrawn`); the last one closed stops it.
 * Each reader reads the images since it opened or last read, its own window (`openRowWindow`):
 * another reader moves nothing of it. The names are built here, on read, never on the frame path.
 */
export function openWhy(why: WhyRecord): WhyHandle {
  const reader = { openedAt: why.ring.filed, seen: why.counts.slice() }
  const { seen } = reader
  // Its reader goes as the window closes, closed or collected unclosed: none counts for a handle gone.
  // The window opened first: one that fails to open leaves no reader behind.
  const window = openRowWindow(why.ring, leaves(why, reader))
  why.readers.push(reader)
  return {
    read() {
      const span = window.take()
      if (!span) return null
      return {
        frames: spanFrames(span),
        images: imagesOf(why, span),
        counts: countsSince(why.counts, seen),
        progress: why.progressAt >= span.from ? progressOf(why.progress) : null,
      }
    },
    close: () => window.close(),
  }
}
