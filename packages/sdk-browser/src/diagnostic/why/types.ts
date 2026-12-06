import type { FrameVerdict, NotDrawnReason } from '../../../../sdk-core/src/contracts/metrics.ts'
import type { VIEW_ROLES } from './names.ts'

/** What a view is to the engine (`WhyImage.role`, `VIEW_ROLES`): the world's main view, a view
 *  the page added (`world.addView`), the engine's own views — a planar reflection, the marked
 *  depth, a face of the sky meshes' cube —, or a view drawn aside, a capture. */
export type WhyViewRole = (typeof VIEW_ROLES)[number]

/** One image of a view, drawn or held, and why (`WhyWindow.images`). */
export interface WhyImage {
  /** Its session's image number (an image held on an answer moves none: it shares the next one's;
   *  a session the world reopens numbers its images from 0 again). */
  frame: number
  /** The same image's number among its view's own images (`run.viewImages`): what the view's
   *  noise's clock counts, its last change among them (`FrameHold.noise.changedAt`); the images
   *  other views drew in between are none of them. */
  viewImage: number
  /** The same image's number in the world, which no session restarts, and its time since the
   *  world started, whole ms (`FrameMetrics.image`, `imageAtMs`). */
  image: number
  /** The time since the world started, in whole milliseconds. */
  atMs: number
  /** The view's place among those of its role: 0 the main view, a page's view its index among the
   *  world's views (`ViewFrameMetrics.index`), an engine view its own (a mirror's among those
   *  drawn, a sky face's face); -1 a view drawn aside. */
  view: number
  /** The role of the view the image belongs to. */
  role: WhyViewRole
  /** What became of the image (`FrameVerdict`). */
  verdict: FrameVerdict
  /** The one reason the hold drew it by, as `FrameMetrics.drawnBecause`; `null` held. */
  because: string | null
  /** The work still unsettled when the hold decided: `texturesPending`, `shadowsPending`, `cutPending`,
   *  `noisePhase` (the establishment's images at the noise's phases), …; empty for an image held
   *  on an answer or on targets, which asks none. */
  reasons: string[]
  /** The term that draws a quiet view every image and drew this one (`clouds`, `taaConverging`,
   *  `frameDifference`, …), its `because` then; `null` when none did or the view was not quiet
   *  enough to ask. */
  term: string | null
  /** What moved a revision or asked an image, by origin: a page's write (`sceneWritten`,
   *  `sceneReshaped`, `materialChanged`, …), a resource (`pageLanded`, `tilesServed`,
   *  `cutAdopted`, `taaRigged`, …) or the world's (`animation`, `physics`, `invalidate`), each
   *  named once by each view, on its first image after it arose; the view's own (`viewMoved`,
   *  `cameraCut`, `viewQuality`, …) on each of its images till it keeps one. Stamped only while a
   *  reader is open: the first image after it opens names what arose since. */
  causes: string[]
  /** The answer the image was held on (`targets in flight`, `lit program`, `pipelines`, …), `null`
   *  none: a drawn image was held on none, a capture's included. */
  answer: string | null
  /** Held on `targets refused`, the whole milliseconds before the refused size is asked again,
   *  rounded up (0 once due); `null` for any other image. */
  retryInMs: number | null
  /** Held on `pipelines`, the label of the compile it waited for — the last asked of those the
   *  frames wait for, its pipeline's label or the name it was asked under (`lit program per
   *  light`, `blend lit program`, …) —: what asked it held; `null` for any other image. */
  compile: string | null
  /** Asked and not drawn (`notDrawn`), why: its cut did not run (`tablesHeld`), a target was missing
   *  (`targets`), its encode failed (`encodeFailed`), the root cover was not resident
   *  (`coverPending`), nothing was submitted (`unsubmitted`), or it was drawn for its slot and
   *  dropped before it (`owedDropped`); `null` for any other image. */
  notDrawn: NotDrawnReason | null
}

/** How many images of a window had each name; names no image had are left out. */
export interface WhyCountsByName {
  /** Images per verdict. */
  verdicts: Record<string, number>
  /** Images per reason. */
  reasons: Record<string, number>
  /** Images per term. */
  terms: Record<string, number>
  /** Images per cause. */
  causes: Record<string, number>
}

/** The main view's temporal convergence, the counts its hold compares: `sinceChange`, the images
 *  since its view last changed (`null` for a view that never changed), must reach `forgetting`,
 *  the images its temporal history takes to forget the view before; the history's `images`
 *  accumulated must reach the `needed` it fills with, at the end of a cycle of the jitter's
 *  phases. */
export interface WhyProgress {
  /** Images since the main view last changed; `null` for a view that never changed. */
  sinceChange: number | null
  /** Images the temporal history takes to forget the view before. */
  forgetting: number
  /** Images the temporal history has accumulated. */
  images: number
  /** Images the temporal history must accumulate, at the end of a cycle of the jitter's phases. */
  needed: number
}

/** `WhyProgress` as the frame path writes it, in place: `Infinity` never changed, which a read
 *  turns into `null`. */
export type WhyProgressCounts = { [K in keyof WhyProgress]: number }

/**
 * Why the images since the last read were drawn or held (`WhyHandle.read`). `frames` spans them all
 * and `counts` covers them all; `images` details the last 512 at most, oldest first.
 */
export interface WhyWindow {
  /** The first and last image recorded, by the record's own numbers, which run on across the
   *  sessions the world opens: all that `counts` covers, detailed or not (`to - from + 1` images,
   *  the last of them `images`); `null` with none recorded. */
  frames: { from: number; to: number } | null
  /** The images of the window, oldest first; at most the last 512 are detailed. */
  images: WhyImage[]
  /** The counts by view role: the main view's apart from the page's views and the engine's own;
   *  a role with no image in the window is left out. */
  counts: Partial<Record<WhyViewRole, WhyCountsByName>>
  /** The main view's temporal convergence at its last image in the window whose hold compared it
   *  (`WhyProgress`): a quiet view its temporal pass runs on; `null` with no such image — a view
   *  moving or unsettled asks none, nor does one with no temporal pass, a session opened with
   *  `drawConverged` (it draws every image) or the noise's final image (it holds the view). */
  progress: WhyProgress | null
}

/** A reader of why each image was drawn or held (`world.diagnostic.why.open()`). */
export interface WhyHandle {
  /** The images since the handle opened or was last read; `null` once closed. */
  read(): WhyWindow | null
  /** Stops reading: the last handle closed, the frame path records nothing more. A handle the page
   *  drops unclosed is closed once collected, but only then: close it. */
  close(): void
}
