// One moved world of a chart and its twin (#1598): the same chart walking the same motion on the same
// fixed step, image for image, its mover's mark hidden (`Isolation.mark`) till the stop's image,
// where it shows. Both held at the motion's start on one sequence — each came to rest by its own
// loading, the twin's another by the mark, and the two were then set in step (`restInStep`) —,
// both drawn each image, the poses placed ahead of each frame at the world's time since it began,
// as the page's player places them (`ghostPlayer`);
// before each image both draw from the same sequences — the image's number, the noise clock's
// index, the jitter's rank, the history's images (`world.diagnostic.sequences`) —, or the play
// stops there and says where they parted. So the two images differ only by what the past holds of
// the mark: in motion, read at its instants, and after the stop, each image till both hold
// (`ghostReading.ts`, `ghostPasses.ts`). In a page's regime the render scale of both steps down at
// the motion's middle and back at its stop, as a page's automatic resolution moves while the mover
// does.
import type { Chart, ChartMotion, GhostDressed } from '../../../bench/kit/charts/chart.ts'
import type { Motion } from '../../../bench/kit/charts/ghost.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { DISPLAY_STEPS } from '../../../packages/sdk-browser/src/lighting/bounce/screen/historyReady.ts'
import { sum } from '../../../packages/math/src/scalar/quantile.ts'
import { coverAges, coverOf, grown, restRegions, WAKE } from './wake.ts'
import { apartByRegion, leftOver, levelsHeld } from './ghostReading.ts'
import {
  capture,
  drawFrame,
  openChart,
  restInStep,
  sequencesApart,
  sequencesOf,
  type Size,
} from './ghostWorld.ts'
import { edgeReach, streakImages, type PassLaw } from './ghostPasses.ts'
import { playSheet, type Sheets } from './ghostSheet.ts'

/** The most images a world is drawn after its stop for its view to hold: `held`'s bound. */
const HOLD_WITHIN = 640
/** The histories that differ at rest, each a history that followed a change at the stop: the moved
 *  world's, which forgets its motion, and the twin's, which forgets the mark it had hidden. */
const HISTORIES = 2

interface PlayAsk {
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
  /** The instants of the motion read, seconds, each an image at this cadence. */
  instants: readonly number[]
  law: PassLaw
  runtime: () => WebgpuPagesRuntime | undefined
  /** The contact sheets the run asks (`sheetFiles.ts`); none: no image kept for one. */
  sheets: Sheets | null
}

/** A reading's worst image, and its twin's: what a failing proof writes. */
export type Worst = { score: number; where: string; live: Uint8Array; twin: Uint8Array }

/** Pixels the mover left that carry more of it than the pass allows, by age. */
type Left = { at: string; left: number; over: Record<number, number> }

export async function play(ask: PlayAsk) {
  const { chart, dressed, motion, cadence, law, scaleStep } = ask
  const { boxes } = dressed
  const name = `${ask.name} ${ask.speed} ${cadence}/s`
  const step = 1000 / cadence
  const live = await openChart(chart, step, motion.at(0), ask.size)
  // The live world's runtime: the one opened last until the twin opens.
  const rt = ask.runtime()!
  const twin = await openChart(chart, step, motion.at(0), ask.size, { marked: false }).catch(
    (error: unknown) => {
      live.close()
      throw error
    },
  )
  const pair = [live, twin]
  let worst: Worst | null = null
  const keep = (score: number, where: string, image: Uint8Array, other: Uint8Array) => {
    if (score > (worst?.score ?? 0)) worst = { score, where, live: image, twin: other }
  }
  // Where the two worlds' sequences parted, the first time: the play reads no further.
  let parted: string | null = null
  const inStep = (when: string) => {
    if (parted === null) {
      const apart = sequencesApart(sequencesOf(live), sequencesOf(twin))
      if (apart) parted = `${when}: ${apart}`
    }
    return parted === null
  }
  const drawBoth = async () => {
    const [a, b] = [await drawFrame(live), await drawFrame(twin)]
    return { live: !!a?.frameHeld, twin: !!b?.frameHeld }
  }
  const captureBoth = async () => [await capture(live), await capture(twin)] as const
  try {
    const { screen } = live
    const bothRest = await restInStep(live, twin, ['moved world', 'twin'])
    const startHeld = bothRest.holds
    if (bothRest.parted) parted = `before the motion, ${bothRest.parted}`
    const forget = law.forgets(rt, live.world)
    const reach = edgeReach(rt, live.world)
    const streak = streakImages(live.world, cadence)
    // The scale the engine drew the held view at: below 1, the temporal chain upscales.
    const scale = live.world.renderScale
    for (const { world, dressed: own } of pair) {
      let start: number | null = null
      world.beforeFrame(({ time }) => {
        start ??= time
        own.place(motion.at(time - start))
      })
    }
    // The motion: image `j` at `j / cadence` seconds, the last the first at or past its end.
    const frames = Math.ceil(motion.seconds * cadence - 1e-6)
    const read = new Set(ask.instants.map((t) => Math.round(t * cadence)))
    const sheetName = `${ask.name}-${ask.speed}-${cadence}`
    const sheet = ask.sheets?.asks(sheetName)
      ? playSheet(screen, motion, cadence, frames, forget, boxes)
      : null
    const ages = coverAges(screen.width * screen.height)
    // A left pixel may hold the mover the images its pass takes to follow it; in motion, within the
    // motion blur's streak too. None after.
    const follows = law.follows(rt, live.world)
    const allowedIn = (images: number) => (age: number) => (age <= images ? Infinity : 0)
    const moving: Left[] = []
    const rest = motion.at(motion.seconds)
    let covered: Uint8Array = new Uint8Array(0)
    for (let j = 0; j <= frames && inStep(`image ${j} of the motion`); j++) {
      for (const { world } of pair) {
        if (scaleStep !== null && j === Math.floor(frames / 2))
          world.renderScale = scale * scaleStep
        if (scaleStep !== null && j === frames) world.renderScale = scale
      }
      // The stop's image shows the twin's mark: from it on, both worlds draw it.
      if (j === frames) twin.dressed.isolates.mark(true)
      await drawBoth()
      const pose = motion.at(j / cadence)
      covered = coverOf(screen, pose, boxes(pose))
      ages.cover(covered, j)
      if (sheet?.wants(j - frames)) {
        const [image, other] = await captureBoth()
        sheet.keep(j - frames, pose, image, other)
      }
      if (!read.has(j)) continue
      const [image, other] = await captureBoth()
      const at = `${(j / cadence).toFixed(3)} s`
      const edges = grown(screen, covered, reach)
      const left = leftOver(image, other, ages, j, edges, allowedIn(Math.max(streak, follows)))
      moving.push({ at, ...left })
      keep(count(left.over), `${name} at ${at}`, image, other)
    }
    // After the stop, each image till both hold: the pixels left hold none the pass may not keep,
    // and from the pass's forgetting images on, every pixel is the twin's to what the two
    // histories may still hold, by region.
    const regions = restRegions(screen, ages.swept, covered, reach)
    const near = grown(screen, covered, reach)
    const restLevels = forget > 0 ? levelsHeld(HISTORIES / DISPLAY_STEPS) : 0
    const after: Left[] = []
    let apart: ({ image: number } & ReturnType<typeof apartByRegion>) | null = null
    let held = { live: false, twin: false }
    let images = 0
    while (parted === null && !(held.live && held.twin) && images < HOLD_WITHIN) {
      if (!inStep(`image ${images + 1} after the stop`)) break
      held = await drawBoth()
      images++
      if (held.live !== held.twin) {
        parted = `image ${images} after the stop: the ${held.live ? 'moved world' : 'twin'} held, the other drew on`
        break
      }
      const j = frames + images
      ages.cover(covered, j)
      const [image, other] = await captureBoth()
      if (sheet?.wants(images)) sheet.keep(images, rest, image, other)
      const left = leftOver(image, other, ages, j, near, allowedIn(follows))
      if (count(left.over)) after.push({ at: `${images} images after the stop`, ...left })
      keep(count(left.over), `${name}, ${images} images after the stop`, image, other)
      if (images < forget) continue
      const found = apartByRegion(image, other, regions, screen.width, restLevels)
      const total = count(found.counts)
      if (total > count(apart?.counts ?? {})) apart = { image: images, ...found }
      keep(total, `${name}, ${images} images after the stop`, image, other)
    }
    if (sheet) ask.sheets!.write(sheetName, sheet.sheet())
    return {
      reading: {
        motion: ask.name,
        speed: ask.speed,
        cadence,
        frames,
        scale,
        forget,
        reach,
        streak,
        restLevels,
        startHeld,
        holds: held.live && held.twin,
        heldAfter: images,
        parted,
        wakePixels: regions.filter((region) => region === WAKE).length,
        moving,
        after,
        apart,
      },
      worst: worst as Worst | null,
    }
  } finally {
    for (const opened of pair) opened.close()
  }
}

/** The sum of a record's counts. */
const count = (counts: Readonly<Record<string | number, number>>) => sum(Object.values(counts))
