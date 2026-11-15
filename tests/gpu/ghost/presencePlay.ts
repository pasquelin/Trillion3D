// THE PRESENCE LAW (#1598), a chart whose pass carries its mover past its boxes
// (`PassLaw.spreads`), whatever carries its mark: the screen probes' bounce (the indirect light's
// red box), every pass at once (the car's, its mark its presence in each). Such a mover rightly
// reaches the room far past its boxes — the light it bounces, the sky it hides —, which a twin
// whose mark is hidden has none of, and a twin that shows its mark at the stop builds its cards and
// fields then and restarts its noise clock, parting from the moved world: no twin holds it (the
// twin law, `ghostPlay.ts`, reads a pass that keeps its mover inside its boxes). The owner's law of
// light behind a mover: its light and shade follow it as a rough shape of it, nothing stays where
// it was, nothing comes and goes like smoke. So the image a moved world shows at a pose is the
// image of a world that has always stood at that pose, on every smooth surface, to a history's
// residue. One moved world, its mark shown, played on the chart's fixed step (`playWalk.ts`); its
// references, held images of fresh worlds of the chart at the poses it is read at
// (`references.ts`), taken before it opens. In motion, at each instant read, against the reference
// at the pose it shows: the pixels the mover left, by age, past the levels beyond the images its
// pass takes to follow a mover and the motion blur's streak; and the room it never covered, past
// the levels — smoke, or light lagging far from the mover. After the stop, each image till the
// moved world holds, against the reference at the rest: the left pixels by age; from its pass's
// forgetting images on, every pixel by region. Only where the reference is smooth round a pixel
// (`smoothOf`, `SMOOTH_LEVELS`) and off the mover's edges: each reading says how many pixels it
// read and skipped, and a case that read none where the mover left some — at an instant, or of its
// wake after the stop — fails by name (`ghostFailures.ts`).
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { DISPLAY_STEPS } from '../../../packages/sdk-browser/src/lighting/bounce/screen/historyReady.ts'
import { sum } from '../../../packages/math/src/scalar/quantile.ts'
import { grown, NEVER, restRegions, wakeOf } from './wake.ts'
import { apartByRegion, foldAfter, leftOver, levelsHeld, type AfterFold } from './ghostReading.ts'
import { capture, drawFrame, openChart, settle } from './ghostWorld.ts'
import { SMOOTH_LEVELS, type CaseReads, type Reference, type ReferenceStore } from './references.ts'
import {
  allowedIn,
  boundsOf,
  count,
  HOLD_WITHIN,
  mostApart,
  placeAlong,
  playName,
  stepScale,
  walkOf,
  worstOf,
  type Apart,
  type Bounds,
  type Left,
  type PlayAsk,
  type Stop,
  type Walk,
  type WorstKept,
} from './playWalk.ts'

/**
 * The levels a channel of the moved world may stand apart from a world that always stood at its
 * pose, in motion as at rest: the residue of two histories, under one display step each
 * (`levelsHeld`, `DISPLAY_STEPS`). One is the reference's: held (`held`), each of its histories ran
 * its forgetting images since its world opened (`imagesToForget`), so lies under a step of what it
 * converges to. The other is the moved world's: after the stop, from its pass's forgetting images
 * on, the kit's own bound of a history that followed a change; in motion no count the engine states
 * bounds a history that follows a change still going on, and the bound is the owner's law — light
 * follows its mover, nothing lags it — held to the same residue, as the passes state no images to
 * follow a mover (`ghostPasses.ts`, `follows`).
 */
const LEVELS = levelsHeld(2 / DISPLAY_STEPS)

interface PresenceAsk extends PlayAsk {
  /** The run's references (`referenceStore`), and where this play reads them (`readsOf`). */
  references: ReferenceStore
  reads: CaseReads
}

type Opened = Awaited<ReturnType<typeof openChart>>
type Taken = Awaited<ReturnType<typeof takeAll>>
type Box = ReturnType<typeof apartByRegion>['box']

/** A reading in motion: the left pixels by age, the pixels round which the reference is smooth, and
 *  the room's — read, and apart past the levels, in their box. */
type Moving = Left & { smooth: number; room: { read: number; over: number; box: Box } }

/** The pixels a reading skips: on the mover's `edges`, or where the reference is not smooth. */
const unreadOf = (edges: Uint8Array, smooth: Uint8Array) =>
  edges.map((edge, p) => (edge || !smooth[p] ? 1 : 0))

/** The references a play reads, taken from the run's before its world opens, by image and at the
 *  rest; where one never held. */
async function takeAll({ references, reads, cadence }: PresenceAsk) {
  const at = new Map<number, Reference>()
  for (const [j, where] of reads.at) at.set(j, await references.take(where))
  const rest = await references.take(reads.rest)
  const unheld = [...at]
    .filter(([, reference]) => !reference.holds)
    .map(([j]) => `at ${(j / cadence).toFixed(3)} s`)
  if (!rest.holds) unheld.push('at the rest')
  return { at, rest, unheld }
}

export async function playPresence(ask: PresenceAsk) {
  const { chart, motion, cadence, size } = ask
  const taken = await takeAll(ask)
  const live = await openChart(chart, 1000 / cadence, motion.at(0), size)
  // Its runtime: the world opened last.
  const rt = ask.runtime()!
  try {
    return await playAgainst(ask, rt, live, taken)
  } finally {
    live.close()
  }
}

/** The play of the moved world `live`, `rt` its runtime, against the references `taken`: its
 *  reading and its worst image. */
async function playAgainst(ask: PresenceAsk, rt: WebgpuPagesRuntime, live: Opened, taken: Taken) {
  const startHeld = await settle(live)
  const bounds = boundsOf(ask, rt, live.world)
  placeAlong([live], ask.motion)
  const walk = walkOf(ask, live.screen, bounds.forget)
  const worst = worstOf('reference')
  const { moving, stop } = await presenceInMotion(ask, live, walk, bounds, taken, worst)
  const stopped = await presenceAfter(ask, live, walk, bounds, taken.rest, stop, worst)
  walk.written()
  const { scale, forget, streak } = bounds
  return {
    reading: {
      law: 'presence' as const,
      motion: ask.name,
      speed: ask.speed,
      cadence: ask.cadence,
      instants: ask.instants,
      frames: walk.frames,
      scale,
      forget,
      streak,
      restLevels: LEVELS,
      smoothLevels: SMOOTH_LEVELS,
      restSmooth: sum(taken.rest.smooth),
      startHeld,
      unheld: taken.unheld,
      moving,
      ...stopped,
    },
    worst: worst.get(),
  }
}

/** The motion, the moved world drawn each image: at each instant read, against the world that
 *  always stood at the pose it shows, off the mover's edges as far as that image reaches
 *  (`Bounds.reach`), where that world is smooth — the pixels the mover left, by age, past the
 *  levels beyond the images its pass takes to follow it and the motion blur's streak; the room it
 *  never covered, past the levels. Each reference let go once read. What it read, and where it
 *  stopped (`Stop`). */
async function presenceInMotion(
  ask: PresenceAsk,
  live: Opened,
  walk: Walk,
  bounds: Bounds,
  taken: Taken,
  worst: WorstKept,
) {
  const { frames, sheet, ages } = walk
  const { screen } = live
  const allowed = allowedIn(Math.max(bounds.streak, bounds.follows), LEVELS)
  // Every pixel in the room's region (`ROOM`): the room is the mask read.
  const room = new Uint8Array(screen.width * screen.height)
  const moving: Moving[] = []
  // The reach of the image drawn last: the rest's, till the motion draws one.
  const stop: Stop = { covered: new Uint8Array(0), reach: bounds.reach() }
  for (let j = 0; j <= frames; j++) {
    stepScale([live], j, frames, bounds.scale, ask.scaleStep)
    await drawFrame(live)
    stop.reach = bounds.reach()
    const { covered } = walk.coverAt(j)
    stop.covered = covered
    // The stop's image stands at the rest: the first a sheet reads against a reference.
    if (j === frames && sheet?.wants(0))
      sheet.keep(0, walk.rest, await capture(live), taken.rest.image)
    const reference = taken.at.get(j)
    if (!reference) continue
    taken.at.delete(j)
    const image = await capture(live)
    const at = `${(j / ask.cadence).toFixed(3)} s`
    const unread = unreadOf(grown(screen, covered, stop.reach), reference.smooth)
    const left = leftOver(image, reference.image, ages, j, unread, allowed)
    const inRoom = unread.map((skip, p) => (!skip && ages.age(p, j) === NEVER ? 1 : 0))
    const found = apartByRegion(image, reference.image, room, screen.width, LEVELS, inRoom)
    const { box } = found
    const roomRead = { read: sum(inRoom), over: found.counts.room, box }
    const smooth = sum(reference.smooth)
    moving.push({ at, reach: stop.reach, ...left, smooth, room: roomRead })
    worst.keep(left.over + roomRead.over, `${playName(ask)} at ${at}`, image, reference.image)
  }
  return { moving, stop }
}

/** After the stop, each image till the moved world holds, against the world that always stood at
 *  the rest, where it is smooth: the pixels left, off the mover's edges as far as the stop's image
 *  reaches — the scale of every image after it —, by age, past the levels beyond the images its
 *  pass takes to follow a mover; from its pass's forgetting images on, every pixel by region, past
 *  the levels. */
async function presenceAfter(
  ask: PresenceAsk,
  live: Opened,
  walk: Walk,
  bounds: Bounds,
  rest: Reference,
  { covered, reach }: Stop,
  worst: WorstKept,
) {
  const { screen } = live
  const regions = restRegions(screen, walk.ages.swept, covered, reach)
  const unread = unreadOf(grown(screen, covered, reach), rest.smooth)
  const allowed = allowedIn(bounds.follows, LEVELS)
  let after: AfterFold = null
  let apart: Apart | null = null
  let holds = false
  let images = 0
  while (!holds && images < HOLD_WITHIN) {
    holds = !!(await drawFrame(live))?.frameHeld
    images++
    const j = walk.frames + images
    walk.ages.cover(covered, j)
    const image = await capture(live)
    if (walk.sheet?.wants(images)) walk.sheet.keep(images, walk.rest, image, rest.image)
    const left = leftOver(image, rest.image, walk.ages, j, unread, allowed)
    const where = `${playName(ask)}, ${images} images after the stop`
    after = foldAfter(after, images, left)
    worst.keep(left.over, where, image, rest.image)
    if (images < bounds.forget) continue
    const found = apartByRegion(image, rest.image, regions, screen.width, LEVELS, rest.smooth)
    apart = mostApart(apart, images, found)
    worst.keep(count(found.counts), where, image, rest.image)
  }
  // The wake's pixels the reading after the stop reads: where the rest's world is smooth.
  const wake = wakeOf(regions, rest.smooth)
  return {
    reach,
    holds,
    heldAfter: images,
    wakePixels: wake.pixels,
    wakeRead: wake.read,
    after,
    apart,
  }
}
