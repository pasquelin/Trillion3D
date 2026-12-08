// What the two laws of a ghost play share (#1598): a moved world of a chart walking a motion on the
// chart's fixed step, its poses placed ahead of each frame at the world's time since it began, as
// the page's player places them (`ghostPlayer`, `bench/kit/charts/ghost.ts`); its render scale
// stepped down at the motion's middle and back at its stop in a page's regime (`shareAt`); the
// bounds read of it once it held (`ghostPasses.ts`); the screen its boxes cover, image by image
// (`wake.ts`); the worst image read. The twin law plays it beside its twin (`ghostPlay.ts`); the
// presence law against worlds that always stood at its poses (`presencePlay.ts`).
import type { Chart, ChartMotion, GhostDressed } from '../../../bench/kit/charts/chart.ts'
import type { Motion } from '../../../bench/kit/charts/ghost.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import type { QualityPreset } from '../../../packages/sdk-core/src/runtime/qualityNames.ts'
import type { World } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { toleranceWords } from './tolerance.ts'
import { sum } from '../../../packages/math/src/scalar/quantile.ts'
import type { apartByRegion, leftOver } from './ghostReading.ts'
import { coverAges, coverOf, framesOf, imageAt, shareAt, type Screen } from './wake.ts'
import { edgeReach, storeBits, streakImages, type PassLaw } from './ghostPasses.ts'
import { DITHER_LEVELS, residueLevels, toleranceOf } from './tolerance.ts'
import { playSheet, type Sheets } from './ghostSheet.ts'
import type { Size } from './ghostWorld.ts'

/** The most images a world is drawn after its stop for its view to hold. */
export const HOLD_WITHIN = 640

export interface PlayAsk {
  chart: Chart
  /** The chart as dressed (`dressedOf`): its boxes. */
  dressed: GhostDressed
  /** The motion by its name and the name of its speed, and as it is walked at that speed
   *  (`atSpeed`). */
  name: Motion
  speed: string
  motion: ChartMotion
  cadence: number
  /** The canvas, and the share the render scale steps by at the motion's middle and back at its
   *  stop — a page's automatic resolution moving while the mover does —, none for a fixed one. */
  size: Size
  scaleStep: number | null
  /** The quality preset every world of the play opens at (`ghostWorld.ts`). */
  preset: QualityPreset
  /** The instants of the motion read, seconds, each an image at this cadence. */
  instants: readonly number[]
  law: PassLaw
  runtime: () => WebgpuPagesRuntime | undefined
  /** The contact sheets the run asks (`sheetFiles.ts`); none: no image kept for one. */
  sheets: Sheets | null
}

/** What a law reads a moved world's image against: its twin's, or a reference's. */
type Against = 'twin' | 'reference'

/** A reading's worst image, and the image it was read against: what a failing proof writes. */
export type Worst = {
  score: number
  where: string
  live: Uint8Array
  against: Uint8Array
  of: Against
}

/** A reading at the instant `at` of the pixels the mover left (`leftOver`), off its edges `reach`
 *  pixels wide there (`Bounds.reach`): those read and skipped, those that differ from what they are
 *  read against past what their age allows, the span of their ages. */
export type Left = { at: string; reach: number } & ReturnType<typeof leftOver>

/** The image after the stop the most pixels and blocks stood apart on, and their counts by
 *  region. */
export type Apart = { image: number } & ReturnType<typeof apartByRegion>

/** The sum of a record's counts. */
const count = (counts: Readonly<Record<string | number, number>>) => sum(Object.values(counts))

/** A play's name in a reading's words. */
export const playName = ({ name, speed, cadence }: PlayAsk) => `${name} ${speed} ${cadence}/s`

/** How many pixels and blocks `found` stands apart on. */
export const apartCount = ({ counts, blocks }: ReturnType<typeof apartByRegion>) =>
  count(counts) + count(blocks.over)

/** `apart`, or the image `image` after the stop where `found` stands apart on more pixels and
 *  blocks. */
export const mostApart = (
  apart: Apart | null,
  image: number,
  found: ReturnType<typeof apartByRegion>,
): Apart | null =>
  apartCount(found) > (apart ? apartCount(apart) : 0) ? { image, ...found } : apart

/** A world a play draws, as `openChart` opens it. */
type Drawn = { world: World; dressed: Pick<GhostDressed, 'place'> }

/** Each world of `drawn` placed at `motion`'s pose ahead of each frame, at its time since its first
 *  frame of the motion. */
export function placeAlong(drawn: readonly Drawn[], motion: ChartMotion) {
  for (const { world, dressed } of drawn) {
    let start: number | null = null
    world.beforeFrame(({ time }) => {
      start ??= time
      dressed.place(motion.at(time - start))
    })
  }
}

/** Each world of `drawn` set to draw image `j` of `frames` at its share of `scale` (`shareAt`),
 *  where the share changes. */
export function stepScale(
  drawn: readonly Drawn[],
  j: number,
  frames: number,
  scale: number,
  scaleStep: number | null,
) {
  const share = shareAt(j, frames, scaleStep)
  if (share !== shareAt(j - 1, frames, scaleStep))
    for (const { world } of drawn) world.renderScale = scale * share
}

/** What a play is held to, read of its moved world once it held: the images its pass takes to
 *  forget a change and to follow a mover (`PassLaw`), how many images back the motion blur streaks
 *  it (`streakImages`), and the scale it drew the held view at — below 1, the temporal chain
 *  upscales. And how far past the mover's silhouette the image it drew last draws it (`edgeReach`,
 *  of the size that image was drawn at, `rt.gpu.targetSize`), read right after each image is drawn:
 *  an image drawn at a stepped scale reaches further than one at the whole — on a page's canvas, 5
 *  display pixels where the whole scale's reach is 4 —, so a reach read once at the whole scale
 *  read the ring between at no level, where the bound is the edge. And the tolerance a pixel and a
 *  block are read to (`toleranceOf`): the residue of the pass's histories, the display's dither
 *  where the law reads worlds that drew it at other images — the presence law's references, its
 *  pass spreading —, the store the image's history rounds it into. */
export function boundsOf(
  { law, cadence }: Pick<PlayAsk, 'law' | 'cadence'>,
  rt: WebgpuPagesRuntime,
  world: World,
) {
  const forget = law.forgets(rt, world)
  const dither = law.spreads ? DITHER_LEVELS : 0
  return {
    forget,
    follows: law.follows(rt, world),
    reach: () => edgeReach(rt, world),
    streak: streakImages(world, cadence),
    scale: world.renderScale,
    tolerance: toleranceOf(residueLevels(forget), dither, storeBits(forget, rt, world)),
  }
}
export type Bounds = ReturnType<typeof boundsOf>

/** What every play's reading opens with: its motion, speed, cadence and instants, its images, and its
 *  bounds — the scale, the images its pass forgets in, the streak, the tolerance in words. */
export const readingHead = (
  ask: PlayAsk,
  walk: Walk,
  { scale, forget, streak, tolerance }: Bounds,
) => ({
  motion: ask.name,
  speed: ask.speed,
  cadence: ask.cadence,
  instants: ask.instants,
  frames: walk.frames,
  scale,
  forget,
  streak,
  tolerance: toleranceWords(tolerance),
})

/** Where a motion stopped: the screen the mover's boxes cover there, and the reach of the stop's
 *  image (`Bounds.reach`), the scale every image after it is drawn at. */
export type Stop = { covered: Uint8Array; reach: number }

/** The motion's walk as a play reads it on `screen`, its pass forgetting in `forget` images: its
 *  images, those read at its instants, the pose it stops at, the ages of the screen its boxes swept
 *  (`coverAges`) — noted image by image (`coverAt`) —, and its contact sheet where the run asks it
 *  (`ghostSheet.ts`), handed to the run's writer once the play ends (`written`). */
export function walkOf(ask: PlayAsk, screen: Screen, forget: number) {
  const { motion, cadence, dressed } = ask
  const frames = framesOf(motion, cadence)
  const ages = coverAges(screen.width * screen.height)
  const sheetName = `${ask.name}-${ask.speed}-${cadence}`
  const sheet = ask.sheets?.asks(sheetName)
    ? playSheet(screen, motion, cadence, frames, forget, dressed.boxes)
    : null
  return {
    frames,
    read: new Set(ask.instants.map((t) => imageAt(t, cadence))),
    rest: motion.at(motion.seconds),
    ages,
    sheet,
    /** The pose of image `j` of the motion and the screen its boxes cover there, noted. */
    coverAt(j: number) {
      const pose = motion.at(j / cadence)
      const covered = coverOf(screen, pose, dressed.boxes(pose))
      ages.cover(covered, j)
      return { pose, covered }
    },
    written: () => sheet && ask.sheets!.write(sheetName, sheet.sheet()),
  }
}
export type Walk = ReturnType<typeof walkOf>

/** The worst image a play reads against `of`'s, kept as it reads: the one a failing proof writes. */
export function worstOf(of: Against) {
  let worst: Worst | null = null
  return {
    keep(score: number, where: string, live: Uint8Array, against: Uint8Array) {
      if (score > (worst?.score ?? 0)) worst = { score, where, live, against, of }
    },
    get: () => worst,
  }
}
export type WorstKept = ReturnType<typeof worstOf>
