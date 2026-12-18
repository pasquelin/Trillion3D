import { createRowRing, type RowRing } from '../rowRing.ts'
import { bitWords } from '../../../../math/src/scalar/integers.ts'
import { ranksOf } from '../../../../math/src/sequence/ranks.ts'
import {
  EVERY_IMAGE_TERMS,
  FRAME_VERDICTS,
  UNSETTLED_REASONS,
  VIEW_ROLES,
  WHY_CAUSES,
} from './names.ts'
import type { WhyCountsByName, WhyProgressCounts } from './types.ts'

/** The images the record keeps, the most recent ones: a reader that reads less often than every
 *  512 images keeps its counts whole and loses the oldest images' details. */
const WHY_IMAGES = 512

/** The words of the cause set of one image, one bit a cause (`WHY_CAUSES`). */
export const CAUSE_WORDS = bitWords(WHY_CAUSES.length)

/** The words of one image's record in the ring, by name: its image number in its session
 *  (`run.frame`), its view's own image number (`run.viewImages`), its number in the world and its
 *  time since the world started, whole ms (`ImageClock`), its view's index (`WebgpuView.index`) and role (`VIEW_ROLES`), its verdict
 *  (`FRAME_VERDICTS`), why it was drawn (`DRAWN_BECAUSE`, -1 held: a term's index when a term drew
 *  it), its unsettled bits (`UNSETTLED_REASONS`), the answer it was held on (`DEVICE_ANSWERS`, -1
 *  none: a drawn image was held on none), the whole milliseconds before targets the device refused
 *  are asked again (-1 none: an image held on `targets refused` alone has some), why an image
 *  asked was not drawn (`NOT_DRAWN_REASONS`, -1 none: a `notDrawn` image alone has one), then its
 *  cause set (`CAUSE_WORDS` words). */
export const WHY_WORD = ranksOf([
  'frame',
  'viewImage',
  'image',
  'atMs',
  'view',
  'role',
  'verdict',
  'because',
  'unsettled',
  'answer',
  'retry',
  'notDrawn',
  'causes',
])
const WHY_WORDS = WHY_WORD.causes + CAUSE_WORDS

/** A table an image is counted by: its name among a window's counts, its names, and where its
 *  run starts among a role's counts. */
type CountedTable = { name: keyof WhyCountsByName; names: readonly string[]; at: number }

/** `tables` end to end, each run starting where the one before it ends. */
function runsOf(tables: readonly (readonly [keyof WhyCountsByName, readonly string[]])[]) {
  let at = 0
  return tables.map(([name, names]): CountedTable => {
    const table = { name, names, at }
    at += names.length
    return table
  })
}

/** The tables an image is counted by, in the order of a role's run of counts (`WhyRecord.counts`). */
export const COUNTED = runsOf([
  ['verdicts', FRAME_VERDICTS],
  ['reasons', UNSETTLED_REASONS],
  ['terms', EVERY_IMAGE_TERMS],
  ['causes', WHY_CAUSES],
])
/** Each table of `COUNTED`, which the frame path counts into. */
export const [VERDICT_COUNTS, REASON_COUNTS, TERM_COUNTS, CAUSE_COUNTS] = COUNTED
/** How many counts a role has: its tables' runs end to end. */
export const ROLE_COUNTS = CAUSE_COUNTS.at + CAUSE_COUNTS.names.length

/**
 * Why each image of a world was drawn or held, kept only while a reader is open
 * (`world.diagnostic.why.open()`): with none, nothing is written, the ring is not even made, and
 * a cause arising is one integer test (`stampCause`). The first reader makes the ring and keeps it
 * (`openWhy`, `window.ts`); the frame path writes it (`recordDrawn`, `image.ts`). Its images are
 * numbered by the ring (`RowRing.filed`), across the sessions the world opens.
 */
export type WhyRecord = {
  /** `WHY_IMAGES` records of `WHY_WORDS` words; its open windows are the readers. */
  ring: RowRing<Int32Array>
  /** How many images had each verdict, reason, term and cause since the record was made, a run
   *  of `ROLE_COUNTS` per role (`VIEW_ROLES`), each table where `COUNTED` places it. */
  counts: Uint32Array
  /** The causes of every view stamped while a reader was open, counted: each cause's last stamp
   *  is `stamps[cause]`. A view's hold keeps the count at its last image recorded or its frame
   *  kept (`FrameHold.seenAt`), and an image's causes are those stamped after it, each named once
   *  by each view, with its view's own (`FrameHold.causes`). */
  bumps: number
  stamps: Float64Array
  /** The main view's temporal convergence at its last image whose hold compared it, the counts
   *  `taaConverging` compares (`noteProgress`); `progressAt`, the ring's index of that image, -1
   *  none. */
  progress: WhyProgressCounts
  progressAt: number
  /** Beside each row of the ring, by its slot, the label of the compile an image held on
   *  `pipelines` waited for (`noteHeldCompile`), the ledger's own string; read only for such an
   *  image. Made at the first one, `null` before. */
  compiles: (string | null)[] | null
  /** The open readers (`openWhy`): each the ring's index of the next image when it opened — an
   *  image filed before it is in no window of that reader — and the counts it reads from (`seen`),
   *  which an image settled since but filed before it moves alike, so that the reader never counts
   *  it (`settleImage`). */
  readers: WhyReader[]
}

/** An open reader of a record (`WhyRecord.readers`). */
export type WhyReader = { readonly openedAt: number; readonly seen: Uint32Array }

/** A world's record of why each image was drawn or held, nothing open: its ring is made at the
 *  first reader (`WhyRecord`). */
export const createWhyRecord = (): WhyRecord => ({
  ring: createRowRing((length) => new Int32Array(length), WHY_WORDS, WHY_IMAGES),
  counts: new Uint32Array(VIEW_ROLES.length * ROLE_COUNTS),
  bumps: 0,
  stamps: new Float64Array(WHY_CAUSES.length),
  progress: { sinceChange: NaN, forgetting: NaN, images: NaN, needed: NaN },
  progressAt: -1,
  compiles: null,
  readers: [],
})

/** The image filed at word `at` of `why`'s ring waited for the compile `label`: kept by its slot,
 *  the slots made at the first such image. */
export function noteHeldCompile(why: WhyRecord, at: number, label: string | null) {
  ;(why.compiles ??= new Array<string | null>(WHY_IMAGES).fill(null))[at / WHY_WORDS] = label
}

/** The label `noteHeldCompile` kept for the image at word `at` of `why`'s ring, `null` none. */
export const heldCompileAt = (why: WhyRecord, at: number) => why.compiles?.[at / WHY_WORDS] ?? null

/** `cause` (`CAUSE`) arose for every view: stamped while a reader is open, one integer test
 *  otherwise. */
export function stampCause(why: WhyRecord | undefined, cause: number) {
  if (why?.ring.starts.length) why.stamps[cause] = ++why.bumps
}

/** `cause` (`CAUSE`) arose for one view alone, into its hold's own causes (`FrameHold.cause`),
 *  which its next kept image clears: set while a reader is open, one integer test otherwise. */
export function stampViewCause(
  why: WhyRecord | undefined,
  hold: { cause(cause: number): void },
  cause: number,
) {
  if (why?.ring.starts.length) hold.cause(cause)
}
