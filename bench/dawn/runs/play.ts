// One play of a scenario on its page, in this process: the page opened as the browser opens it and
// warmed until its images are timed (`openPlay.ts`), then each segment played and measured alone.
import { CALIBRATION_BYTES } from '../machine/calibration.ts'
import { captureCanvas } from '../capture/capture.ts'
import {
  areaTimes,
  functionTimes,
  startCpuProfile,
  type CpuProfile,
} from '../machine/cpuProfile.ts'
import { countDissect, dissectModules, dissectSpec } from '../passes/dissectHooks.ts'
import { FED, REFRESH_MS, runFrames } from '../capture/frames.ts'
import { takeTruth } from '../truth/shot.ts'
import type { Capture, TruthRefusal } from '../truth/judge.ts'
import { shotName } from '../truth/record.ts'
import { warmUp } from '../capture/warmUp.ts'
import { voidOf } from '../report/voidPairs.ts'
import { gpuBusy, watchGpu } from '../machine/gpuBusy.ts'
import type { BenchOptions } from './options.ts'
import { openPlay } from './openPlay.ts'
import { createPlayer } from './scenario.ts'
import { VARIANT_SETTLE, applyVariant, type Variant } from './variants.ts'
import { runShots } from './trackFrames.ts'
import { depthShots, imagesPlayed, shotFrames, strided } from './shots.ts'
import { readDepth } from '../capture/depth.ts'
import { openInstrument } from '../capture/vanPose.ts'
import { watchGlassPixel } from '../capture/glassPixel.ts'
import { openTaaPixel } from '../capture/taaPixel.ts'
import { openBouncePixel } from '../capture/bouncePixel.ts'
import { cameraRecord } from '../capture/cameraRecord.ts'
import { posesDigest } from '../capture/poses.ts'
import { phaseOf } from '../capture/phase.ts'
import { censusOf, nodesOf, refusalsOf } from '../ghost/census.ts'
import { benchPasses, droppedPasses, passTotals, timerStates } from '../passes/benchPasses.ts'
import { timerDoubts } from '../report/trust.ts'
import { countsPerFrame, passTimes, roundNumbers, spread } from '../report/summary.ts'
import { DrawnSizes, resolvedRun } from './benchQuality.ts'

/** Plays `options.scenario` once; `stem` names its images. Resolves to the play's numbers. */
export async function playScenario(options: BenchOptions, stem: string) {
  const { scenario } = options
  const opened = await openPlay(options, stem)
  const { busyBefore, gpu, page, browser, captures, errors, world, variants, baseline } = opened
  const { clock, rig, device, calibration, machine, readySeconds, dispose } = opened
  let engine: Record<string, unknown> = {}
  // The reflections' census of the segment (`reflectionStatistics`): the last one read back while it plays.
  let census: unknown
  // The programs compiling as the last image ended (`../report/voidPairs.ts`).
  let compiling: readonly string[] = []
  // The internal sizes the segment's images were drawn at: what the page's own scale resolved to.
  const drawnSizes = new DrawnSizes()
  world.onFrame(({ metrics }) => {
    engine = metrics as unknown as Record<string, unknown>
    const read = (engine.reflections as { censusReads?: number } | null | undefined) ?? null
    if (read?.censusReads) census = read
    drawnSizes.add(metrics)
    compiling = gpu.answers.programs.flying()
  })
  const unit: number[] = []
  for (let i = 0; i < 10; i++) unit.push(await calibration.time())
  if (options.cpuProfile) world.diagnostic.debug = true
  // The profile and the engine's CPU steps begin with the first measured segment: a scenario's way
  // in (a game's Play, its film skipped) is not the play's CPU. A segment unmeasured after it is
  // counted, its images too (`profiledImages`).
  let stopProfile: (() => Promise<CpuProfile>) | null = null
  let profiledImages = 0
  const player = createPlayer(browser, world)
  /** The canvas's image now: the frame last drawn's. */
  const canvasNow = () =>
    (browser.canvases[0].getContext('webgpu') as { current: GPUTexture | null }).current
  // What the play reads of the engine beside its images, at the segments it names (`--instrument`).
  const { instrument: asked } = options
  const opens = {
    'bounce-pixel': openBouncePixel,
    'glass-pixel': watchGlassPixel,
    'taa-pixel': openTaaPixel,
    'van-pose': openInstrument,
  }
  const open = opens[asked?.kind ?? 'van-pose']
  const instrument = asked
    ? await open(asked, options.engine.root, { world, gpu, device, canvas: canvasNow })
    : null
  const segments = []
  // Each variant plays every segment, in order; without variants the scenario plays once, as it is.
  const rounds = (variants ?? [null]).flatMap((variant) =>
    scenario.segments.map((segment) => ({ variant, segment })),
  )
  let current: Variant | null = null
  for (const { variant, segment } of rounds) {
    if (variant !== current) {
      // The previous variant's options go back, this one's are written; its frames settle unmeasured (histories, caches), then a warm-up waits for the pipelines it compiles to give timed images.
      const landed = gpu.answers.programs.landed()
      applyVariant(world, baseline, current, variant)
      current = variant
      clock.step = REFRESH_MS
      player.begin(segment)
      rig.log?.segment(`settle ${variant?.name ?? 'baseline'}`)
      await runFrames(rig, clock, VARIANT_SETTLE, () => player.step(segment, 0))
      player.end(segment)
      rig.log?.segment('warm-up')
      await warmUp(rig, clock, options.timeoutS * 500, 8, landed)
    }
    const label = variant ? `${variant.name}:${segment.name}` : segment.name
    if (options.cpuProfile && !stopProfile && segment.measure !== false) {
      world.resetCpuSteps()
      stopProfile = await startCpuProfile()
    }
    player.begin(segment)
    rig.log?.segment(label)
    instrument?.segment(label, segment.name)
    countDissect(segment.measure !== false)
    census = null
    drawnSizes.clear()
    const { track } = segment
    // The frames captured along the segment — a path's shots, a ghost plan's frames, the plan's
    // too where views are asked —, or none but its last; a reference play draws none of a still
    // view, held to no reference.
    // A live play at several display intervals a frame — a ghost's or not — draws every
    // `stride`-th frame of the scenario's, the same instants, and captures those of its plan that
    // fall on them, each named by its instant (`readStride`).
    const stride = track ? 1 : options.stride
    const along = strided(
      shotFrames(segment, options.ghost !== null || options.view !== null),
      stride,
    )
    const played = imagesPlayed(segment.frames, stride)
    const captured = captures && !!segment.capture && !(options.truth && segment.stand)
    // The frames whose reference keeps its depth: a window's first and the one before it.
    const depthAt = options.ghost && segment.shots ? depthShots(segment.shots) : new Set<number>()
    // The camera's image now — its last frame's, or image `frame`'s of a path —, its truth in a truth
    // run; none where the segment is not captured. Each capture is kept under its camera's name
    // (`shotName`), whatever variant plays it: the truth a run is judged against is the camera's.
    const taken: Capture[] = []
    const refused: TruthRefusal[] = [] // truths the engine refused by name: no image, the play goes on
    const shoot = async (frame?: number) => {
      const current = canvasNow()
      if (!captured || !current) return null
      const shot = shotName(segment.name, frame)
      const { width, height } = current
      // The world the image is of, and the phase it is drawn at, read before the capture: a
      // reference takes no step of it.
      const poses = posesDigest(world)
      const phase = phaseOf(world)
      // What the engine drew at that frame (`censusOf`), the last frame's metrics, and what the
      // world could not draw (`refusalsOf`).
      const refusals = refusalsOf(world)
      const drawn = censusOf(engine, nodesOf(poses), refusals.count)
      if (phase) console.error(`[bench] phase ${shot}: ${phase}`)
      // An object whose programs still compiled as this image ended may not be in it (#1710).
      const image = compiling.length ? { compiling } : {}
      if (compiling.length) console.error(`[bench] ${shot} captured, ${voidOf(image)}`)
      const capture = options.truth
        ? await takeTruth(world, current, clock, options, {
            segment: segment.name,
            shot,
            poses,
            census: drawn,
            refusals: refusals.first,
            compiling: gpu.answers.programs.flying,
            ...(options.ghost && {
              camera: cameraRecord(world.camera, width / height, options.reference.factor),
            }),
            depth: depthAt.has(frame!) ? () => readDepth(gpu, device, width, height) : undefined,
          })
        : await captureCanvas(gpu, device, current, `${stem}-${shotName(label, frame)}.png`)
      if ('refused' in capture) return (refused.push({ shot, refused: capture.refused }), null)
      taken.push({
        shot,
        path: capture.path,
        frame,
        poses,
        phase,
        census: drawn,
        refusals: refusals.first,
        ...image,
      })
      return capture
    }
    // A parity path is drawn at its own rate, and its captures are taken among its frames; the
    // world's clock stands through a still view (`stand`).
    clock.step = track ? 1000 / track.fps : REFRESH_MS * stride
    clock.frozen = segment.stand === true
    // The device's GPU use read through the segment, the bench's own frames included (`watchGpu`),
    // each reading begun between two frames.
    const gauge = watchGpu()
    const measured = { ...rig, between: gauge.between }
    const ran = along
      ? await runShots(
          measured,
          clock,
          played,
          captured ? along.map((frame) => frame / stride) : [],
          (i) => player.step(segment, i * stride),
          (i) => shoot(i * stride),
        )
      : null
    const frames =
      ran?.frames ??
      (await runFrames(measured, clock, played, (i) => player.step(segment, i * stride)))
    if (stopProfile) profiledImages += played
    countDissect(false)
    clock.frozen = false
    player.end(segment)
    instrument?.segment(null)
    const busy = gauge.stop()
    if (census) console.error(`[bench] reflection census, ${label}: ${JSON.stringify(census)}`)
    const shots = (ran?.shots ?? []).filter((shot) => shot !== null)
    // A capture the path asked for and the canvas could not give is no silent gap in the comparison;
    // a truth the engine refused by name is said in the report.
    const missed = along && captured ? along.length - shots.length : 0
    if (missed !== refused.length)
      throw new Error(`BENCH_SHOTS: ${label}: ${shots.length} of ${along!.length} captures taken`)
    const image = along ? (shots[0] ?? null) : await shoot()
    const numbers = roundNumbers(frames)
    const bench = benchPasses(frames)
    segments.push({
      name: label,
      measured: segment.measure !== false,
      /** A still view: its captures are held to one another, never to a reference. */
      stand: segment.stand === true,
      gauge: busy,
      numbers,
      passes: passTimes(frames),
      benchPasses: bench,
      passTotals: passTotals(frames),
      dropped: droppedPasses(frames),
      doubts: timerDoubts({ passes: bench, timers: timerStates(frames), numbers }),
      counts: countsPerFrame(frames),
      image,
      shots: shots.map((shot) => shot.path),
      captures: taken,
      refused,
      /** What the engine drew at the segment's last frame (`censusOf`), and what the world could
       *  not draw (`refusalsOf`). */
      census: censusOf(engine, nodesOf(posesDigest(world)), refusalsOf(world).count),
      refusals: refusalsOf(world).first,
      taaFormats: { ...gpu.held.formats },
      /** What the segment ran at as the page resolved it: quality, render scale, internal sizes. */
      resolved: resolvedRun(world, canvasNow(), drawnSizes),
    })
    for (let i = 0; i < 3; i++) unit.push(await calibration.time())
  }
  const functions = stopProfile ? functionTimes(await stopProfile()) : null
  const cpu = functions?.slice(0, 60) ?? null
  // Every function's own time by the engine's area, per image profiled: physics, vehicles, marks,
  // audio, the frame's steps.
  const cpuAreas = functions ? areaTimes(functions, profiledImages) : null
  const cpuSteps = stopProfile ? world.cpuSteps() : null
  await instrument?.done()
  const busyAfter = await gpuBusy()
  calibration.destroy()
  dispose()
  const calibrationMs = spread(unit)!
  return {
    bench: {
      page: options.name,
      title: page.title,
      scenario: scenario.name,
      switches: [
        ...options.switches,
        ...(FED ? ['BENCH_FED: two frames in flight'] : []),
        ...(variants
          ? [
              `BENCH_VARIANTS: ${variants.map((v) => `${v.name} ${JSON.stringify(v.world)}`).join('; ')}`,
            ]
          : []),
      ],
      variants,
      engine: options.engine.root,
      commit: options.engine.commit,
      subject: options.engine.subject,
      dirty: options.engine.dirty.length,
      date: new Date().toISOString(),
      gpu: gpu.held.adapter,
      features: { adapter: gpu.held.adapterFeatures, device: [...device.features].sort() },
      node: process.version,
      profile: options.profileName,
      featuresOff: options.featuresOff,
      display: options.display,
      scale: options.scale,
    },
    gpuBusy: { before: busyBefore, after: busyAfter },
    readySeconds,
    calibration: {
      ...calibrationMs,
      gbPerSecond: (2 * CALIBRATION_BYTES) / calibrationMs.median / 1e6,
    },
    machine,
    dissect: dissectModules(dissectSpec()?.pass ?? '\0'),
    segments,
    cpu,
    cpuAreas,
    cpuSteps,
    engine,
    errors,
  }
}

export type BenchPlay = Awaited<ReturnType<typeof playScenario>>
