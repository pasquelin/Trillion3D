// What a ghost proof's reading fails on, in words a person reads (#1598, `ghostProof.ts`): the run's
// own failures, then one line a case that says the worst of each thing seen wrong in it — how many
// pixels, of how many read, past what bound, how many blocks past the residue by their mean, the
// most of each, over which ages, at which image —, and never more than `MOST_LINES` lines, the
// count of those left out said. Bounded by construction, whatever the images hold: a red run prints
// its report whole and asserts it, as it prints its reading. A run that would read nothing is
// refused before it declares a test: a regime asked by a name that names none.
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import type { Blocks } from './blocks.ts'
import type { GhostReading } from './ghostPage.ts'

/** The most lines a report holds: a plan's cases — 21 at most —, the run's own and a mirror's
 *  places, with room. */
export const MOST_LINES = 32

type Played = GhostReading['cases'][number]
type Twin = Extract<Played, { law: 'twin' }>
type Presence = Extract<Played, { law: 'presence' }>

/** Whether a run that plays the regime `only` alone (`TRILLION3D_GHOST_REGIME`) skips each regime of
 *  `names`, none where left out. A name that names none is refused by name: the run would skip
 *  every regime and pass having read nothing. */
export function skippedRegimes(names: readonly string[], only: string | undefined) {
  if (only !== undefined && !names.includes(only))
    throw new Error(
      `TRILLION3D_GHOST_REGIME=${only} names no regime of a ghost proof (${names.join(', ')}): a run of none would pass having read nothing`,
    )
  return names.map((name) => only !== undefined && name !== only)
}

/** Whether a run that plays the preset `only` alone (`TRILLION3D_GHOST_PRESET`) skips each preset
 *  of `played`, none where left out. A name of no preset the proof plays or owes a law (`owed`) is
 *  refused by name: the run would play none and pass having read nothing. */
export function skippedPresets(
  played: readonly string[],
  owed: readonly string[],
  only: string | undefined,
) {
  if (only !== undefined && !played.includes(only) && !owed.includes(only))
    throw new Error(
      `TRILLION3D_GHOST_PRESET=${only} names no preset this ghost proof plays (${played.join(', ')}) or owes a law (${owed.join(', ') || 'none'}): a run of none would pass having read nothing`,
    )
  return played.map((name) => only !== undefined && name !== only)
}

/** The first `most` of `lines`, the last of them the count of those left out where more stood. */
export function bounded(lines: readonly string[], most: number) {
  if (lines.length <= most) return [...lines]
  return [...lines.slice(0, most - 1), `and ${lines.length - most + 1} more lines left out`]
}

/** A span of ages, in images since the mover left. */
const agesOf = ([young, old]: readonly [number, number]) =>
  young === old ? `${young} images after it left` : `${young} to ${old} images after it left`

/** The reading among `read` with the most pixels over by `over`; none where none had any. */
function mostOver<T>(read: readonly T[], over: (each: T) => number) {
  const worst = read.reduce<T | null>((a, b) => (a === null || over(b) > over(a) ? b : a), null)
  return worst && over(worst) > 0 ? worst : null
}

/** What every play drawn to its end fails on, whatever it is read against: a view that never held,
 *  or held before its pass forgot the motion — it shows what it held then for good —, a motion
 *  that swept no wake. */
function heldParts({ startHeld, holds, heldAfter, forget, wakePixels }: Played) {
  const parts: string[] = []
  if (!startHeld || !holds) parts.push('the view never held')
  else if (heldAfter < forget)
    parts.push(
      `the view held ${heldAfter} images after the stop, before its pass forgets in ${forget}`,
    )
  if (wakePixels === 0) parts.push('the motion swept no wake')
  return parts
}

/** The instant of the motion that read none of the pixels the mover left, of those with the most
 *  left: every one `masked`, its reading proved nothing. */
function unreadPart(moving: readonly Played['moving'][number][], masked: string) {
  const none = mostOver(
    moving.filter(({ left }) => left === 0),
    (read) => read.skipped,
  )
  return none
    ? [`at ${none.at}, none of the ${none.skipped} pixels it left read, every one ${masked}`]
    : []
}

/** A reading's tolerance, as a play says it (`toleranceWords`). */
type Tolerated = Played['tolerance']
/** What a reading found past its tolerance: its pixels over (a), of those `read`, by the most
 *  levels where it says; its blocks (b). */
type Found = { over: number; read: number; by?: number; blocks: Blocks }

/** What a pixel is held to, in words: the residue, and what is its own — the display's dither, a
 *  step of the history's store. */
function boundWords({ residue, dither, bits }: Tolerated) {
  const own = [dither ? `the dither's ${dither}` : '', bits ? "a step of the history's store" : '']
  return [`past ${residue} levels`, ...own.filter(Boolean)].join(' and ')
}

/** A block's size, in words. */
const sizeOf = ({ block }: Tolerated) => `${block.side} × ${block.side}`

/** The blocks of a reading, in words: how many of those read pass their levels by their mean, by the
 *  most; that none was half read, where blocks are read; nothing where none passed. */
function blockWords(blocks: Blocks, tolerance: Tolerated) {
  const { side, levels } = tolerance.block
  if (side === 0) return []
  if (blocks.read === 0) return [`no block of ${sizeOf(tolerance)} round them half read`]
  if (blocks.over === 0) return []
  return [
    `${blocks.over} of the ${blocks.read} blocks of ${sizeOf(tolerance)} round them past ${levels} levels by their mean (${blocks.most.toFixed(2)} at most)`,
  ]
}

/** What a reading found past `tolerance`, in words: which of its two readings failed — its pixels
 *  past their bound (a), its blocks past the residue (b) —, how many, the most of each. */
function pastWords({ over, read, by, blocks }: Found, tolerance: Tolerated) {
  const most = by === undefined ? '' : ` (by ${by} at most)`
  const pixels = over ? [`${over} of the ${read} ${boundWords(tolerance)}${most}`] : []
  return [...pixels, ...blockWords(blocks, tolerance)].join(', ')
}

/** The pixels left after the stop, folded (`foldAfter`), `what` they are: the images they or their
 *  blocks stood over on, the worst. */
function afterPart({ after, tolerance }: Played, what: string) {
  if (!after) return []
  const { images, first, last, ages, worst } = after
  const span = first === last ? `image ${first}` : `images ${first} to ${last}`
  const found = [
    worst.over ? `${worst.over} of the ${worst.left} read ${boundWords(tolerance)}` : '',
    worst.blocks
      ? `${worst.blocks} blocks round them past ${tolerance.block.levels} levels by their mean`
      : '',
  ]
  return [
    `after the stop, on ${images} images (${span} after it) ${what}, ${agesOf(ages)}; the worst, image ${worst.image}: ${found.filter(Boolean).join(', ')}`,
  ]
}

/** The image after the stop farthest from what it is read against, in words: its pixels past their
 *  bound and its blocks past the residue, by region, in their box. */
function apartWords({ counts, blocks, box }: NonNullable<Played['apart']>, tolerance: Tolerated) {
  const blocked = Object.values(blocks.over).some((n) => n > 0)
    ? `, by the mean of blocks of ${sizeOf(tolerance)} past ${tolerance.block.levels} levels ${JSON.stringify(blocks.over)} (${blocks.most.toFixed(2)} at most)`
    : ''
  return `${boundWords(tolerance)} ${JSON.stringify(counts)}${blocked} in ${JSON.stringify(box)}`
}

/** What a reading of the pixels left counts over: its pixels and its blocks. */
const overOf = (read: { over: number; blocks: Blocks }) => read.over + read.blocks.over

/** A twin's play: where the two parted — the play draws no further, so nothing of what that kept
 *  from it is said: a view that never held, a wake never swept; before the motion, the parting
 *  alone —, or what a play drawn to its end fails on (`heldParts`); an instant that read none of
 *  the pixels left, the worst instant of the motion — its pixels and its blocks past its tolerance,
 *  and beside them its tail: how many differ at all, by how many levels at most —, the images after
 *  the stop, and the image farthest from the twin once its pass forgot the motion. */
function twinParts(played: Twin) {
  const { parted, apart, forget, tolerance } = played
  const parts = parted ? [`the moved world and its twin parted ${parted}`] : heldParts(played)
  appendAll(parts, unreadPart(played.moving, 'on its edges'))
  const left = mostOver(played.moving, overOf)
  if (left?.ages) {
    const past = pastWords({ ...left, read: left.left, by: left.overBy }, tolerance)
    parts.push(
      `at ${left.at}, the pixels left carry the mover: ${past}, ${agesOf(left.ages)} (${left.differ} differ at all, by ${left.most} levels at most)`,
    )
  }
  appendAll(parts, afterPart(played, 'the pixels left carry the mover'))
  if (apart)
    parts.push(
      `${apart.image} images after the stop (forgotten in ${forget}), apart from the twin ${apartWords(apart, tolerance)}`,
    )
  return parts
}

/** A play of presence: what a play drawn to its end fails on (`heldParts`), the references that
 *  never held, what it read none of — the pixels left at an instant, the wake after the stop —,
 *  the worst instant of the motion for the pixels left and for the room, the images after the
 *  stop, and the image farthest from a world that always stood at the rest once its passes forgot
 *  the motion. */
function presenceParts(played: Presence) {
  const { unheld, apart, forget, wakePixels, wakeRead, tolerance } = played
  const always = 'a world that always stood there'
  const parts = heldParts(played)
  const stood = 'the world that always stood there'
  if (unheld.length) parts.push(`${stood} never held ${unheld.join(', ')}`)
  const rough = `where ${stood} is not smooth`
  appendAll(parts, unreadPart(played.moving, `on its edges or ${rough}`))
  if (wakePixels > 0 && wakeRead === 0)
    parts.push(
      `after the stop, none of the ${wakePixels} pixels of its wake read, every one ${rough}`,
    )
  const left = mostOver(played.moving, overOf)
  if (left?.ages) {
    const past = pastWords({ ...left, read: left.left, by: left.overBy }, tolerance)
    parts.push(
      `at ${left.at}, the smooth pixels left differ from ${always}: ${past}, ${agesOf(left.ages)}: its light or shade stayed`,
    )
  }
  const room = mostOver(played.moving, (read) => overOf(read.room))
  if (room)
    parts.push(
      `at ${room.at}, the smooth pixels of the room it never covered differ from ${always}: ${pastWords(room.room, tolerance)}, in ${JSON.stringify(room.room.box)}: smoke, or light lagging far from the mover`,
    )
  appendAll(parts, afterPart(played, `the smooth pixels left differ from ${always}`))
  if (apart)
    parts.push(
      `${apart.image} images after the stop (its passes forget in ${forget}), smooth pixels differ from ${always} ${apartWords(apart, tolerance)}`,
    )
  return parts
}

/** What a run's worlds drew at, in words (`qualityOf`): its preset, what gathered the indirect
 *  light and the screen probes' level, the smoothing's level — a reading is never another level's. */
export function qualityWords({ preset, probes, gather, smoothing }: GhostReading['quality']) {
  const light = probes === 'off' ? 'no indirect light' : `the indirect light by ${gather}`
  return `at the ${preset} preset: ${light}, the screen probes ${probes}, the smoothing ${smoothing}`
}

/** Every failure of `read`, in words, after what its worlds drew at (`qualityWords`): the run's own
 *  — the errors its frames threw, then its page's (`pageErrors`): one a frame throws may be thrown
 *  at every frame —, then a line a failing case — first, a case its plan reads at no instant of its
 *  motion, which proves nothing of it in motion —, bounded (`MOST_LINES`); none where none failed.
 *  Boxes are columns and rows from the bottom left. */
export function failuresOf(
  read: Pick<GhostReading, 'quality' | 'errors' | 'black' | 'signature' | 'cases'>,
  pageErrors: readonly string[],
) {
  const lines: string[] = []
  appendAll(lines, read.errors)
  appendAll(lines, pageErrors)
  for (const [place, pixels] of Object.entries(read.black ?? {}))
    if (pixels > 0)
      lines.push(
        `at rest, ${pixels} pixels of the mirror's ${place} black where the reference is not`,
      )
  if (read.signature.carried === 0) lines.push("the mover's mark shows nowhere where it rests")
  for (const played of read.cases) {
    const parts: string[] = played.instants.length ? [] : ['read at no instant of its motion']
    appendAll(parts, played.law === 'twin' ? twinParts(played) : presenceParts(played))
    if (parts.length)
      lines.push(`${played.motion} ${played.speed} at ${played.cadence}/s: ${parts.join('; ')}`)
  }
  return lines.length ? bounded([qualityWords(read.quality), ...lines], MOST_LINES) : []
}
