// One moved world of a chart (#1598): held at its motion's start, the motion walked once on the
// world's fixed step — its pose placed ahead of each frame at the world's time since it began, as the
// page's player places it (`ghostPlayer`) —, read at its instants against their references, then
// drawn till its view holds, each image after the stop read against the fresh world's.
import type { Chart, ChartMotion, GhostDressed } from '../../../bench/kit/charts/chart.ts'
import type { Motion, Speed } from '../../../bench/kit/charts/ghost.ts'
import type { WebgpuPagesRuntime } from '../../../packages/sdk-browser/src/frame/backend/runtime.ts'
import { AGES, ages, coverOf, grown, restRegions, WAKE } from './wake.ts'
import {
  BANDS,
  bandsOf,
  differingByRegion,
  excess,
  wakeOver,
  type Band,
  type BandAge,
  type Floor,
} from './ghostReading.ts'
import { capture, drawFrame, openChart, settle } from './ghostWorld.ts'
import type { PassForgets } from './ghostPasses.ts'

/** The most images a moved world is drawn after its stop for its view to hold: `held`'s bound. */
const HOLD_WITHIN = 640

interface PlayAsk {
  chart: Chart
  /** The chart's boxes and signature (`dressedOf`). */
  dressed: GhostDressed
  /** The motion by its name and speed, and as it is walked at that speed (`atSpeed`). */
  name: Motion
  speed: Speed
  motion: ChartMotion
  cadence: number
  /** A fresh world's held image at the final pose, and the largest channel difference two fresh
   *  worlds draw (`drawnOnImage`). */
  fresh: Uint8Array
  floor: number
  /** The references of the motion's instants, by the instant in seconds. */
  references: ReadonlyMap<number, Uint8Array>
  forgets: PassForgets
  runtime: () => WebgpuPagesRuntime | undefined
}

/** A reading's worst image, and its reference: what a failing proof writes. */
export type Worst = { score: number; where: string; live: Uint8Array; reference: Uint8Array }

/** One instant in motion: its bands against its reference and the room's floor. */
type Instant = { at: number; frame: number; bands: Record<BandAge, Band>; floor: Floor }

export async function play(ask: PlayAsk) {
  const { chart, dressed, motion, cadence, fresh, floor, references, forgets } = ask
  const { boxes, signature } = dressed
  const name = `${ask.name} ${ask.speed} ${cadence}/s`
  const live = await openChart(chart, 1000 / cadence, motion.at(0))
  let worst: Worst | null = null
  const keep = (score: number, where: string, image: Uint8Array, reference: Uint8Array) => {
    if (score > (worst?.score ?? 0)) worst = { score, where, live: image, reference }
  }
  try {
    const { screen } = live
    const startHeld = await settle(live)
    const forget = forgets.atRest(ask.runtime()!, live.world)
    let start: number | null = null
    live.world.beforeFrame(({ time }) => {
      start ??= time
      live.dressed.place(motion.at(time - start))
    })
    // The motion: image `j` at `j / cadence` seconds, the last the first at or past its end.
    const frames = Math.ceil(motion.seconds * cadence - 1e-6)
    const instants = new Map([...references.keys()].map((t) => [Math.round(t * cadence), t]))
    const recent: Uint8Array[] = []
    const sweep = new Uint8Array(screen.width * screen.height)
    const moving: Instant[] = []
    for (let j = 0; j <= frames; j++) {
      await drawFrame(live)
      const pose = motion.at(j / cadence)
      const covered = coverOf(screen, pose, boxes(pose))
      for (let p = 0; p < covered.length; p++) sweep[p] ||= covered[p]!
      recent.push(covered)
      if (recent.length > AGES + 1) recent.shift()
      const at = instants.get(j)
      if (at === undefined) continue
      const image = await capture(live)
      const reference = references.get(at)!
      const values = excess(image, reference, signature)
      const read = bandsOf(values, ages(recent), grown(screen, covered), grown(screen, sweep))
      moving.push({ at, frame: j, ...read })
      // What the pass should have forgotten: the bands past the images it needs.
      let over = 0
      for (const age of BANDS)
        if (forgets.moving !== null && age >= forgets.moving) over += read.bands[age].over
      keep(over, `${name} at ${at.toFixed(3)} s`, image, reference)
    }
    // The stop, and each image after it till the view holds: the wake's pixels past the room's
    // signature, image after image.
    const regions = restRegions(screen, sweep, recent.at(-1)!)
    const trail: number[] = []
    let holds = false
    while (!holds && trail.length < HOLD_WITHIN) {
      holds = !!(await drawFrame(live))?.frameHeld
      trail.push(wakeOver(excess(await capture(live), fresh, signature), regions))
    }
    await live.world.awaitPages()
    const image = await capture(live)
    const differing = differingByRegion(image, fresh, regions, floor)
    const apart = differing.room + differing.wake + differing.mover + differing.rim
    keep(apart, `${name} at rest`, image, fresh)
    const cleared = trail.findLastIndex((over) => over > 0) + 1
    return {
      reading: {
        motion: ask.name,
        speed: ask.speed,
        cadence,
        frames,
        startHeld,
        holds,
        wakePixels: regions.filter((region) => region === WAKE).length,
        rest: {
          differing,
          // The images after the stop till the wake reads at the floor for good; null where it
          // never did while the view was drawn.
          trail: trail.at(-1) ? null : cleared,
          forget,
          atForget: trail[Math.min(forget, trail.length) - 1] ?? null,
          heldAfter: trail.length,
        },
        moving,
      },
      worst: worst as Worst | null,
    }
  } finally {
    live.close()
  }
}
