/**
 * THE BYTES OF THE CASTERS' SHADOW DATA, and the layouts they are sized by: the placements' buffer
 * (`rootWords.ts`, read by `rootWordsWgsl.ts`), what the diff remembers of each placement
 * (`castChanges.ts`) and the casters' feed (`casterFeed.ts`). The buffers are made at these sizes, and
 * the shadows reserve them before the first frame a light casts (`pagedShadowReserveBytes`) without loading
 * a pass.
 */
import { DECODE_ARGS_BYTES, DEFORM } from '../../../visibility/decode/contract.ts'
import { PAGE_INFO_STRIDE } from '../../../visibility/types.ts'
import { visibleBytes } from '../../../geometry/dag/visible/layout.ts'

/** The sections of the placements' buffer (`rootWords.ts`), a word a placement each, in the order
 *  they lie: the mobility words, the instances' state per view (`castDiffWgsl.ts`,
 *  `castInstanceState`), the squares of the offsets' distances, the reach of the deformations and
 *  the box a skin lies in this frame and the last, in its palette's space (`posedBoxOf`), an axis a
 *  section, its low corner then its high one — zeros, an empty box, where none bounds it.
 *  Each holds the room the buffer was made with, past the placements; their count is the word
 *  after them, as the reference's scene buffers are sized apart from the primitives they hold. */
export const ROOT_SECTION = {
  word: 0,
  state: 1,
  distance: 2,
  reach: 3,
  posedLoX: 4,
  posedLoY: 5,
  posedLoZ: 6,
  posedHiX: 7,
  posedHiY: 8,
  posedHiZ: 9,
} as const
// The word section lies first: a placement's word is `rootWords[w]`.
export const ROOT_SECTIONS = Object.keys(ROOT_SECTION).length

/** The words of a buffer with room for `room` placements: their sections, then their count. */
export const rootWordsLength = (room: number) => ROOT_SECTIONS * room + 1

/** Words of a placement's remembered state: its oriented box as it was (centre, half axes), its word,
 *  whether it was seen (`CAST_SEEN`), had a box (`CAST_BOXED`) and holds a swept box (`CAST_SWEPT`), a
 *  digest of its world as it was, its cache state in each view, and the swept box (the bounds, minimum
 *  then maximum, of every place it was cached as dynamic in since it last was cached as static). */
export const CAST_STATE_WORDS = 23

/** @internal Bytes the shadows' per-placement data takes, made for `roots` placements: the words and their
 *  count (`rootWordsLength`), and what the diff remembers of each (`CAST_STATE_WORDS`). */
export const shadowRootBytes = (roots: number) =>
  (rootWordsLength(Math.max(1, roots)) + Math.max(1, roots) * CAST_STATE_WORDS) * 4

/** Bytes of the work buffer the decode keeps its lists in for `cap` clusters (its ranges, its
 *  deformation's list and dispatch); a decoded cluster takes a page-table row (`PAGE_INFO_STRIDE`). */
export const workBytes = (cap: number) => 4 * (DEFORM.at + DEFORM.list + cap)

/** @internal Bytes the casters hold for `cap` candidates: their list, their decoded clusters, the decode's
 *  work buffer and arguments. */
export const casterFeedBytes = (cap: number) =>
  visibleBytes(cap) + cap * PAGE_INFO_STRIDE + workBytes(cap) + DECODE_ARGS_BYTES

/** GPU bytes the casters' shadow data takes at `roots` placements and `cap` candidates — the
 *  placements' words and what the diff remembers of them, the casters' list and decoded clusters —,
 *  as their buffers are sized: what the first frame a light casts makes, and what the shadows
 *  reserve for it before (`pagedShadowReserveBytes`). */
export const shadowRowBytes = (roots: number, cap: number) =>
  shadowRootBytes(roots) + casterFeedBytes(cap)
