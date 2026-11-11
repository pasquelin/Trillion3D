// `run.ts <page> --ab <setting>[=<A>,<B>] [--ab-rounds 2]`: one setting flipped inside one play
// (`abSwitch.ts`). The page loads once; each side plays one untimed lap of the scenario's moving
// segments, then the timed laps go A B B A, `--ab-rounds` times, each begun once the engine says the
// view has settled at the lap's start on its side; then, at each captured segment's pose, each side's
// view is held still and read back, and the two images compared pixel by pixel. The verdict weighs
// B − A against the noise the laps of one side show (`../report/abLaps.ts`).
import { mkdirSync, writeFileSync } from 'node:fs'
import { loadavg } from 'node:os'
import { join } from 'node:path'
import { EVERY_IMAGE_TERMS } from '../../../packages/sdk-browser/src/diagnostic/why/names.ts'
import { READER_EVERY } from '../../../packages/sdk-browser/src/diagnostic/time/gpu/cadence.ts'
import type { FrameMetrics } from '../../../packages/sdk-core/src/contracts/metrics.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { measureOutput } from '../../core/paths.ts'
import { readRgba } from '../capture/capture.ts'
import {
  REFRESH_MS,
  runFrames,
  settleLoading,
  type BenchClock,
  type FrameRecord,
  type FrameRig,
} from '../capture/frames.ts'
import { benchPasses } from '../passes/benchPasses.ts'
import {
  abPlayText,
  lapOrder,
  verdictRows,
  type AbHeader,
  type Lap,
  type LapSegment,
  type PoseImage,
} from '../report/abLaps.ts'
import { roundNumbers, spread } from '../report/summary.ts'
import { installCostPlant } from './abPlants.ts'
import { abSides, PLANT_COST, readAbAsk, type AbSide } from './abSwitch.ts'
import { stamp, type BenchOptions } from './options.ts'
import { openPlay } from './play.ts'
import { playChild } from './playChild.ts'
import { createPlayer, type Scenario, type Segment } from './scenario.ts'
import { applyVariant, baselineOf } from './variants.ts'

/** The images in a row the engine must call settled before a lap is timed or an image read. */
const SETTLED_IMAGES = 4
/** Past so many images, a view the engine never holds still — a term draws it every image — is read
 *  as soon as it is settled. */
const HOLD_IMAGES = 600

/** A lap the calibration's copy, read at its start and its end, finds this much off the play's opening
 *  reads is played again: the GPU's state (its clock, another program on it), not the side, would
 *  weigh in it. */
const STEADY = 0.1
/** The tries a lap gets to run on a steady GPU; the last is kept, said unsteady. */
const LAP_TRIES = 3

const EVERY_IMAGE: ReadonlySet<string | null | undefined> = new Set(EVERY_IMAGE_TERMS)

/** Whether the engine says the main view is settled on this image: held still, or drawn again only by
 *  a term that draws a settled view every image (`EVERY_IMAGE_TERMS`: nothing is unsettled then). */
export const settledImage = (metrics: Pick<FrameMetrics, 'frameVerdict' | 'drawnBecause'>) =>
  metrics.frameVerdict === 'still' || EVERY_IMAGE.has(metrics.drawnBecause)

/** Whether a measured segment moves the view: a camera path, an orbit, a drag, keys held, the wheel
 *  or a recording. */
export const movesView = (segment: Segment) =>
  segment.measure !== false &&
  Boolean(
    segment.camera?.to ||
    segment.orbit ||
    segment.drag ||
    segment.hold?.length ||
    segment.wheel ||
    segment.events?.length,
  )

/** The poses the scenario captures at: each captured segment's last camera pose, once each, under the
 *  name of the first segment that ends there. */
export function capturedPoses(scenario: Scenario) {
  const seen = new Map<string, { name: string; pose: NonNullable<Segment['camera']>['from'] }>()
  for (const { name, capture, camera } of scenario.segments)
    if (capture && camera) {
      const pose = camera.to ?? camera.from
      if (!seen.has(JSON.stringify(pose))) seen.set(JSON.stringify(pose), { name, pose })
    }
  return [...seen.values()]
}

/**
 * Draws frames, `pose` played before each, until the pages have landed (`settleLoading`) and the
 * engine calls the view settled `SETTLED_IMAGES` images in a row — held still where `held` asks it,
 * unless the engine never holds it in `HOLD_IMAGES` images. Resolves to whether it was held still;
 * throws past `timeoutMs`.
 */
async function settleView(
  rig: FrameRig,
  clock: BenchClock,
  timeoutMs: number,
  pose: () => void,
  held: boolean,
) {
  pose()
  await settleLoading(rig, clock, timeoutMs)
  let last = { settled: false, still: false }
  const off = rig.world.onFrame(({ metrics }) => {
    last = { settled: settledImage(metrics), still: metrics.frameVerdict === 'still' }
  })
  const time = await rig.world.diagnostic.time.open({ every: READER_EVERY })
  const start = performance.now()
  let [settled, still] = [0, 0]
  try {
    for (let image = 1; ; image++) {
      if (performance.now() - start > timeoutMs)
        throw new Error(`BENCH_AB: the view not settled after ${(timeoutMs / 1000).toFixed(0)} s`)
      last = { settled: false, still: false }
      await runFrames(rig, clock, 1, pose, time)
      settled = last.settled ? settled + 1 : 0
      still = last.still ? still + 1 : 0
      if (still >= SETTLED_IMAGES) return true
      if (settled >= SETTLED_IMAGES && (!held || image >= HOLD_IMAGES)) return false
    }
  } finally {
    off()
    time.close()
  }
}

/** One segment of a lap, from its frames: the frame's GPU and CPU time and each pass's own time. */
function lapSegment(name: string, frames: readonly FrameRecord[]): LapSegment {
  const { gpuMs, cpuMs } = roundNumbers(frames)
  return {
    name,
    gpuP50: gpuMs?.median ?? Number.NaN,
    gpuP95: gpuMs?.p95 ?? Number.NaN,
    cpuP50: cpuMs?.median ?? Number.NaN,
    cpuP95: cpuMs?.p95 ?? Number.NaN,
    passes: Object.fromEntries(benchPasses(frames).map((pass) => [pass.name, pass.mean])),
  }
}

/** The A/B, played in this process: its header, its timed laps, its images and the GPU's errors. */
export async function abPlay(options: BenchOptions) {
  const began = performance.now()
  const opened = await openPlay(options)
  const { world, rig, clock, browser, gpu, device, calibration } = opened
  const ask = readAbAsk(options.abSwitch!)
  const sides = abSides(ask, (accessor, setting) => {
    const family = (world as unknown as Record<string, Record<string, unknown> | undefined>)[
      accessor
    ]
    return family?.[setting]
  })
  const baseline = baselineOf(
    world,
    sides.flatMap((side) => side.variant ?? []),
  )
  const plant = ask.name === PLANT_COST ? installCostPlant(gpu, calibration) : null
  const unit: number[] = []
  for (let i = 0; i < 10; i++) unit.push(await calibration.time())
  const reference = spread(unit)!.median
  /** The calibration's copy now, ms: the median of three reads. */
  const unitNow = async () => {
    const reads: number[] = []
    for (let i = 0; i < 3; i++) reads.push(await calibration.time())
    return spread(reads)!.median
  }
  const moving = options.scenario.segments.filter(movesView)
  if (!moving.length)
    throw new Error(
      `BENCH_AB: the scenario ${options.scenario.name} moves the view in no measured segment`,
    )
  const player = createPlayer(browser, world)
  const timeoutMs = options.timeoutS * 500
  let current: AbSide | null = null
  /** Puts the world, or the bench's switch, on `side`. */
  const apply = (side: AbSide) => {
    if (side === current) return
    if (plant) plant.plant(side.value)
    else applyVariant(world, baseline, current?.variant ?? null, side.variant)
    current = side
  }
  /** Poses the camera where `camera` starts, if the segment has one. */
  const posedAt = (camera: Segment['camera']) => () => {
    if (camera) player.step({ name: 'pose', frames: 1, camera: { from: camera.from } }, 0)
  }
  /** One lap of the moving segments on `side`, from the view settled at their start, the GPU's speed
   *  read at both ends. */
  const lapOnce = async (side: AbSide, tries = 1): Promise<Lap> => {
    apply(side)
    await settleView(rig, clock, timeoutMs, posedAt(moving[0].camera), false)
    const unitStart = await unitNow()
    const start = loadavg()[0]
    const segments: LapSegment[] = []
    for (const segment of moving) {
      player.begin(segment)
      clock.step = REFRESH_MS
      const frames = await runFrames(rig, clock, segment.frames, (i) => player.step(segment, i))
      player.end(segment)
      segments.push(lapSegment(segment.name, frames))
    }
    const loads: [number, number] = [start, loadavg()[0]]
    return { side: side.name, loads, units: [unitStart, await unitNow()], tries, segments }
  }
  /** A timed lap on `side`: played again while the GPU's speed at either end is off its opening. */
  const lap = async (side: AbSide) => {
    for (let tries = 1; ; tries++) {
      const done = await lapOnce(side, tries)
      const steady = done.units.every((ms) => Math.abs(ms / reference - 1) <= STEADY)
      if (steady || tries >= LAP_TRIES) return done
    }
  }
  // One untimed lap a side: its programs compiled, its caches filled.
  for (const side of sides) await lapOnce(side)
  const laps: Lap[] = []
  for (const name of lapOrder(options.abRounds))
    laps.push(await lap(sides.find((side) => side.name === name)!))
  const images: PoseImage[] = []
  const canvas = browser.canvases[0].getContext('webgpu') as { current: GPUTexture | null }
  for (const { name, pose } of opened.captures ? capturedPoses(options.scenario) : []) {
    const read = []
    for (const side of sides) {
      apply(side)
      const held = await settleView(rig, clock, timeoutMs, posedAt({ from: pose }), true)
      if (!canvas.current) throw new Error('BENCH_AB: the canvas holds no image to read')
      read.push({ held, ...(await readRgba(gpu, device, canvas.current)) })
    }
    const diff = compareImages(read[0].rgba, read[1].rgba, { alpha: false })
    images.push({
      pose: name,
      pixels: read[0].width * read[0].height,
      differing: diff.differentPixels,
      largestStep: diff.maxChannelError,
      held: [read[0].held, read[1].held],
    })
  }
  calibration.destroy()
  opened.dispose()
  const header: AbHeader = {
    page: options.name,
    scenario: options.scenario.name,
    commit: options.engine.commit,
    setting: ask.name,
    values: [sides[0].value, sides[1].value],
    rounds: options.abRounds,
    readySeconds: opened.readySeconds,
    calibrationMs: reference,
    seconds: (performance.now() - began) / 1000,
  }
  return { header, laps, images, errors: opened.errors }
}
export type AbPlay = Awaited<ReturnType<typeof abPlay>>

/** The run of `--ab <setting>`: its one play in a process of its own (the lock lent on, `--timeout`
 *  its bound), its report written beside the bench's others. Resolves to its text and path. */
export async function abSwitchRun(options: BenchOptions) {
  const out = measureOutput('bench-gpu')
  mkdirSync(out, { recursive: true })
  const stem = join(out, `${stamp()}-ab-play-${options.name}`)
  const play = (await playChild(
    process.argv.slice(2),
    {},
    `${stem}-play.json`,
    'BENCH_AB: the play',
    options.timeoutS,
  )) as unknown as AbPlay
  const text = abPlayText(play.header, play.laps, play.images)
  writeFileSync(`${stem}.md`, text)
  writeFileSync(
    `${stem}.json`,
    JSON.stringify({ ...play, verdict: verdictRows(play.laps) }, null, 1),
  )
  return { stem, text, errors: play.errors }
}
