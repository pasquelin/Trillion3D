// THE TWIN LAW (#1598), a chart whose pass keeps its mover's mark inside its boxes
// (`PassLaw.spreads` false) — the image's history, its own chart's and the contact shadow's it
// resolves —:
// one moved world of a chart and its twin, the same chart walking the same motion on the same fixed
// step, image for image, its mover's mark hidden (`Isolation.mark`) till the stop's image, where it
// shows. Both held at the motion's start on one sequence — each came to rest by its own loading,
// the twin's another by the mark, and the two were then set in step (`restInStep`) —, both drawn
// each image, the poses placed ahead of each frame (`playWalk.ts`); before each image both draw
// from the same sequences — the image's number, the noise clock's index, the jitter's rank, the
// history's images (`world.diagnostic.sequences`) —, or the play stops there and says where they
// parted. So the two images differ only by what the past holds of the mark: in motion, read at its
// instants, and after the stop, each image till both hold (`ghostReading.ts`, `ghostPasses.ts`). A
// chart whose pass carries its mover's mark past its boxes — the light it bounces, the tail its
// filters spread a shadow by, the imprints a reflection's rays read, its presence in every pass —
// reaches there, which its twin has none of: it is read by the presence law (`presencePlay.ts`).
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { grown, restRegions, wakeOf } from './wake.ts'
import { apartByRegion, foldAfter, leftOver, type AfterFold } from './ghostReading.ts'
import { toleranceWords } from './tolerance.ts'
import {
  capture,
  drawFrame,
  openChart,
  restInStep,
  sequencesApart,
  sequencesOf,
} from './ghostWorld.ts'
import {
  apartCount,
  boundsOf,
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

type Opened = Awaited<ReturnType<typeof openChart>>

/** The moved world and its twin, and where their sequences parted the first time: the play reads no
 *  further. */
function twinsOf(live: Opened, twin: Opened) {
  let parted: string | null = null
  return {
    live,
    twin,
    pair: [live, twin] as const,
    parted: () => parted,
    part: (where: string) => void (parted ??= where),
    /** Whether the two still draw their next image from one sequence, `when` the parting's
     *  place. */
    inStep(when: string) {
      if (parted === null) {
        const apart = sequencesApart(sequencesOf(live), sequencesOf(twin))
        if (apart) parted = `${when}: ${apart}`
      }
      return parted === null
    },
    /** Both drawn; whether each held. */
    async draw() {
      const [a, b] = [await drawFrame(live), await drawFrame(twin)]
      return { live: !!a?.frameHeld, twin: !!b?.frameHeld }
    },
    capture: async () => [await capture(live), await capture(twin)] as const,
  }
}
type Twins = ReturnType<typeof twinsOf>

export async function play(ask: PlayAsk) {
  const { chart, motion, cadence, size, preset } = ask
  const step = 1000 / cadence
  const live = await openChart(chart, step, motion.at(0), size, { preset })
  // The live world's runtime: the one opened last until the twin opens.
  const rt = ask.runtime()!
  const twin = await openChart(chart, step, motion.at(0), size, { preset, marked: false }).catch(
    (error: unknown) => {
      live.close()
      throw error
    },
  )
  try {
    return await playTwins(ask, rt, twinsOf(live, twin))
  } finally {
    live.close()
    twin.close()
  }
}

/** The play of `twins`, both opened, `rt` the moved world's runtime: its reading and its worst
 *  image. */
async function playTwins(ask: PlayAsk, rt: WebgpuPagesRuntime, twins: Twins) {
  const { live, twin } = twins
  const bothRest = await restInStep(live, twin, ['moved world', 'twin'])
  if (bothRest.parted) twins.part(`before the motion, ${bothRest.parted}`)
  const bounds = boundsOf(ask, rt, live.world)
  placeAlong(twins.pair, ask.motion)
  const walk = walkOf(ask, live.screen, bounds.forget)
  const worst = worstOf('twin')
  const { moving, stop } = await twinsInMotion(ask, twins, walk, bounds, worst)
  const stopped = await twinsAfter(ask, twins, walk, bounds, stop, worst)
  walk.written()
  const { scale, forget, streak } = bounds
  return {
    reading: {
      law: 'twin' as const,
      motion: ask.name,
      speed: ask.speed,
      cadence: ask.cadence,
      instants: ask.instants,
      frames: walk.frames,
      scale,
      forget,
      streak,
      tolerance: toleranceWords(bounds.tolerance),
      startHeld: bothRest.holds,
      parted: twins.parted(),
      moving,
      ...stopped,
    },
    worst: worst.get(),
  }
}

/** The motion, both worlds drawn each image, the twin's mark shown from the stop's: at each instant
 *  read, the pixels the mover left, off its edges as far as that image reaches (`Bounds.reach`),
 *  are the twin's to the play's tolerance (`Bounds.tolerance`: each pixel to two histories'
 *  residue and its store's step, the blocks round them to the residue) past the images its pass
 *  takes to follow it and the motion blur's streak — the bound at rest: one law, one tolerance.
 *  What it read, and where it stopped (`Stop`). */
async function twinsInMotion(
  ask: PlayAsk,
  twins: Twins,
  walk: Walk,
  bounds: Bounds,
  worst: WorstKept,
) {
  const { frames, sheet } = walk
  const { screen } = twins.live
  const within = Math.max(bounds.streak, bounds.follows)
  const held = { within, tolerance: bounds.tolerance, width: screen.width }
  const moving: Left[] = []
  // The reach of the image drawn last: the rest's, till the motion draws one.
  const stop: Stop = { covered: new Uint8Array(0), reach: bounds.reach() }
  for (let j = 0; j <= frames && twins.inStep(`at image ${j} of the motion`); j++) {
    stepScale(twins.pair, j, frames, bounds.scale, ask.scaleStep)
    // The stop's image shows the twin's mark: from it on, both worlds draw it.
    if (j === frames) twins.twin.dressed.isolates.mark(true)
    await twins.draw()
    stop.reach = bounds.reach()
    const { pose, covered } = walk.coverAt(j)
    stop.covered = covered
    if (sheet?.wants(j - frames)) {
      const [image, other] = await twins.capture()
      sheet.keep(j - frames, pose, image, other)
    }
    if (!walk.read.has(j)) continue
    const [image, other] = await twins.capture()
    const at = `${(j / ask.cadence).toFixed(3)} s`
    const edges = grown(screen, covered, stop.reach)
    const left = leftOver(image, other, walk.ages, j, edges, held)
    moving.push({ at, reach: stop.reach, ...left })
    worst.keep(left.over + left.blocks.over, `${playName(ask)} at ${at}`, image, other)
  }
  return { moving, stop }
}

/** After the stop, each image till both hold: the pixels left are the twin's past the images the
 *  pass takes to follow a mover, and from the pass's forgetting images on every pixel is, by region,
 *  both to the play's tolerance (`Bounds.tolerance`) — to the bit for a pass that keeps no history
 *  and an image no store rounds —; the mover's edges as far as the stop's image reaches, the scale
 *  of every image after it. */
async function twinsAfter(
  ask: PlayAsk,
  twins: Twins,
  walk: Walk,
  bounds: Bounds,
  { covered, reach }: Stop,
  worst: WorstKept,
) {
  const { screen } = twins.live
  const regions = restRegions(screen, walk.ages.swept, covered, reach)
  const near = grown(screen, covered, reach)
  const { tolerance } = bounds
  const heldTo = { within: bounds.follows, tolerance, width: screen.width }
  let after: AfterFold = null
  let apart: Apart | null = null
  let held = { live: false, twin: false }
  let images = 0
  while (!(held.live && held.twin) && images < HOLD_WITHIN) {
    if (!twins.inStep(`at image ${images + 1} after the stop`)) break
    held = await twins.draw()
    images++
    if (held.live !== held.twin) {
      const first = held.live ? 'moved world' : 'twin'
      twins.part(`at image ${images} after the stop: the ${first} held, the other drew on`)
      break
    }
    const j = walk.frames + images
    walk.ages.cover(covered, j)
    const [image, other] = await twins.capture()
    if (walk.sheet?.wants(images)) walk.sheet.keep(images, walk.rest, image, other)
    const left = leftOver(image, other, walk.ages, j, near, heldTo)
    const where = `${playName(ask)}, ${images} images after the stop`
    after = foldAfter(after, images, left)
    worst.keep(left.over + left.blocks.over, where, image, other)
    if (images < bounds.forget) continue
    const found = apartByRegion(image, other, regions, screen.width, tolerance)
    apart = mostApart(apart, images, found)
    worst.keep(apartCount(found), where, image, other)
  }
  const holds = held.live && held.twin
  const wakePixels = wakeOf(regions).pixels
  const levels = tolerance.residue
  return { reach, levels, holds, heldAfter: images, wakePixels, after, apart }
}
