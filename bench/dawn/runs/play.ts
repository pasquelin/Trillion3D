// One play of a scenario on its page, in this process: the page opened as the browser opens it,
// warmed until its images are timed, then each segment played and measured on its own.
import { mkdirSync } from 'node:fs'
import { createCalibration, CALIBRATION_BYTES } from '../machine/calibration.ts'
import { captureCanvas } from '../capture/capture.ts'
import { functionTimes, startCpuProfile } from '../machine/cpuProfile.ts'
import { installGpu } from '../machine/device.ts'
import { dissectModules, dissectSpec } from '../passes/dissectHooks.ts'
import { installBrowser } from '../page/dom.ts'
import { machineFor } from '../machine/machine.ts'
import { FED, REFRESH_MS, createClock, runFrames, settleLoading } from '../capture/frames.ts'
import { takeTruth } from '../truth/shot.ts'
import type { Capture, TruthRefusal } from '../truth/judge.ts'
import { shotName } from '../truth/record.ts'
import { truthEnvironment } from '../truth/settings.ts'
import { warmUp } from '../capture/warmUp.ts'
import { gpuBusy } from '../machine/gpuBusy.ts'
import { sessionFailure } from '../capture/sessionFailure.ts'
import type { BenchOptions } from './options.ts'
import { pageAddress, readPage, runPage } from '../page/page.ts'
import { createPlayer } from './scenario.ts'
import { VARIANT_SETTLE, applyVariant, baselineOf, readVariants, type Variant } from './variants.ts'
import { runTrack } from './trackFrames.ts'
import { benchPasses } from '../passes/benchPasses.ts'
import { timerDoubts } from '../report/trust.ts'
import { countsPerFrame, passTimes, roundNumbers, spread } from '../report/summary.ts'

/** Why the world's session did not open or ended, as the engine names it: its code, its message and the cause beneath it (a device destroyed is the effect, this the reason). */
export function worldFailure(world: object) {
  const error = (world as { error?: unknown }).error as
    | {
        code?: string
        message?: string
        details?: { cause?: unknown }
        cause?: unknown
        stack?: string
      }
    | null
    | undefined
  if (!error) return 'BENCH_WORLD: the world reports no error'
  const cause = (error.details?.cause ?? error.cause) as
    { stack?: string; message?: string } | undefined
  return [
    `BENCH_WORLD: ${error.code ?? 'ERROR'} ${error.message ?? ''}`.trim(),
    cause ? `cause: ${(cause.stack ?? cause.message ?? String(cause)).slice(0, 1500)}` : '',
  ]
    .filter(Boolean)
    .join('\n')
}

/** The page opened as a browser opens it, its device found and its calibration made, warmed until
 *  its images are timed and its pages have landed: what a play measures on. */
export async function openPlay(options: BenchOptions) {
  const { scenario } = options
  const busyBefore = await gpuBusy()
  const gpu = installGpu({ limits: options.profile.limits, featuresOff: options.featuresOff })
  const page = readPage(options.file)
  const address = pageAddress(options.file, options.search)
  const browser = installBrowser(options.display, address, page.canvasIds, page.elementIds)
  // The profiled play times the CPU alone: it captures nothing, its encoding would be profiled.
  const captures =
    !options.cpuProfile &&
    !options.noCapture &&
    scenario.segments.some((segment) => segment.capture)
  for (const canvas of browser.canvases) canvas.readable = captures
  const errors: string[] = []
  // A truth is drawn by a world in reference mode at the truth's preset and maxima (`truth/settings.ts`).
  if (options.truth) {
    mkdirSync(options.truthDir, { recursive: true })
    truthEnvironment(process.env)
  }
  const opened = performance.now()
  const [world] = await runPage(options.file, options.engine.root, page.scripts)
  if (!world) throw new Error(`BENCH_PAGE: ${options.name} made no world`)
  if (options.scale !== 'page') world.renderScale = Number(options.scale)
  // The quality the page runs at. Under 'auto' a browser runs the hardware benchmark before the first image where none is kept for the
  // adapter; the bench does the same, so it measures the levels the machine is given, and says them.
  type Hardware = { groups?: unknown; gpu?: unknown } | null
  const quality = (
    world as unknown as {
      quality?: { preset?: unknown; hardware?: Hardware; benchmark?: () => Promise<Hardware> }
    }
  ).quality
  // A comparison with another engine pins the preset its reference runs at (`BENCH_QUALITY`, e.g. `max`), over the page's and the benchmark's.
  if (quality && process.env.BENCH_QUALITY) quality.preset = process.env.BENCH_QUALITY
  const found =
    quality?.preset === 'auto' && !quality.hardware && quality.benchmark
      ? await quality.benchmark()
      : (quality?.hardware ?? null)
  console.error(
    `[bench] quality: preset ${JSON.stringify(quality?.preset)}, benchmark ${JSON.stringify(found ? { groups: found.groups, gpu: found.gpu } : null)}`,
  )
  // Option variants played in this one load (`BENCH_VARIANTS`): every family and option checked, written and read back before any frame.
  const variants = readVariants()
  const baseline = variants ? baselineOf(world, variants) : {}
  if (variants) {
    let previous: Variant | null = null
    for (const variant of variants) applyVariant(world, baseline, previous, (previous = variant))
    applyVariant(world, baseline, previous, null)
  }
  const clock = createClock()
  const rig = { browser, gpu, world }
  // The device is the engine's own, asked when its session opens: frames run until it submits.
  const deadline = performance.now() + options.timeoutS * 500
  const held = {}
  while (!gpu.held.device) {
    if (performance.now() > deadline || sessionFailure(world, held))
      throw new Error(
        `BENCH_DEVICE: the engine submitted nothing to a GPU device\n${worldFailure(world)}`,
      )
    browser.frame(clock.time)
    await new Promise((done) => setTimeout(done, 1))
  }
  const device = gpu.held.device
  device.addEventListener('uncapturederror', (event) => {
    errors.push(String((event as GPUUncapturedErrorEvent).error.message).slice(0, 400))
    // A shader that does not compile never will: the play ends at the first such error.
    if (errors.at(-1)!.includes('Error while parsing WGSL')) {
      console.error(`BENCH_WGSL: ${errors.at(-1)}`)
      process.exit(4)
    }
    if (errors.length > 20) {
      console.error(`BENCH_GPU_ERRORS: ${errors.length} errors, the first:\n${errors[0]}`)
      process.exit(4)
    }
  })
  let closing = false
  void device.lost.then((lost) => {
    if (closing) return // the bench's own dispose
    // A lost device draws nothing more: the run stops rather than measure an empty queue.
    console.error(`BENCH_DEVICE_LOST: ${lost.reason} ${lost.message.slice(0, 400)}`)
    if ((world as { error?: unknown }).error) console.error(worldFailure(world))
    process.exit(4)
  })
  const calibration = await createCalibration(gpu, device)
  // The world's time stands still until its pages have arrived: every play starts its clip, its vehicles, its sun and its exposure from the same instant.
  clock.frozen = true
  await warmUp(rig, clock, options.timeoutS * 500, 8)
  await settleLoading(rig, clock, options.timeoutS * 500)
  await runFrames(rig, clock, options.warm)
  const machine = await machineFor(
    gpu,
    device,
    gpu.held.adapter,
    options.recalibrate,
    !busyBefore?.busy,
  )
  const readySeconds = (performance.now() - opened) / 1000
  return {
    busyBefore,
    gpu,
    page,
    browser,
    captures,
    errors,
    world,
    variants,
    baseline,
    clock,
    rig,
    device,
    calibration,
    machine,
    readySeconds,
    /** Disposes of the world: the device it loses then is the bench's own doing. */
    dispose() {
      closing = true
      world.dispose()
    },
  }
}

/** Plays `options.scenario` once; `stem` names its images. Resolves to the play's numbers. */
export async function playScenario(options: BenchOptions, stem: string) {
  const { scenario } = options
  const opened = await openPlay(options)
  const { busyBefore, gpu, page, browser, captures, errors, world, variants, baseline } = opened
  const { clock, rig, device, calibration, machine, readySeconds, dispose } = opened
  let engine: Record<string, unknown> = {}
  // The reflections' census of the segment (`reflectionStatistics`): the last one read back while it plays.
  let census: unknown
  world.onFrame(({ metrics }) => {
    engine = metrics as unknown as Record<string, unknown>
    const read = (engine.reflections as { censusReads?: number } | null | undefined) ?? null
    if (read?.censusReads) census = read
  })
  const unit: number[] = []
  for (let i = 0; i < 10; i++) unit.push(await calibration.time())
  if (options.cpuProfile) {
    world.diagnostic.debug = true
    world.resetCpuSteps()
  }
  const stopProfile = options.cpuProfile ? await startCpuProfile() : null
  const player = createPlayer(browser, world)
  const segments = []
  // Each variant plays every segment, in order; without variants the scenario plays once, as it is.
  const rounds = (variants ?? [null]).flatMap((variant) =>
    scenario.segments.map((segment) => ({ variant, segment })),
  )
  let current: Variant | null = null
  for (const { variant, segment } of rounds) {
    if (variant !== current) {
      // The previous variant's options go back, this one's are written; its frames settle unmeasured (histories, caches), then a warm-up waits for the pipelines it compiles to give timed images.
      applyVariant(world, baseline, current, variant)
      current = variant
      clock.step = REFRESH_MS
      player.begin(segment)
      await runFrames(rig, clock, VARIANT_SETTLE, () => player.step(segment, 0))
      player.end(segment)
      await warmUp(rig, clock, options.timeoutS * 500, 8)
    }
    const label = variant ? `${variant.name}:${segment.name}` : segment.name
    player.begin(segment)
    census = null
    const { track } = segment
    // The camera's image now — its last frame's, or image `frame`'s of a path —, its truth in a truth
    // run; none where the segment is not captured. Each capture is kept under its camera's name
    // (`shotName`), whatever variant plays it: the truth a run is judged against is the camera's.
    const taken: Capture[] = []
    const refused: TruthRefusal[] = [] // truths the engine refused by name: no image, the play goes on
    const shoot = async (frame?: number) => {
      const current = (browser.canvases[0].getContext('webgpu') as { current: GPUTexture | null })
        .current
      if (!captures || !segment.capture || !current) return null
      const shot = shotName(segment.name, frame)
      const capture = options.truth
        ? await takeTruth(world, current, clock, options, { segment: segment.name, shot })
        : await captureCanvas(gpu, device, current, `${stem}-${shotName(label, frame)}.png`)
      if ('refused' in capture) return (refused.push({ shot, refused: capture.refused }), null)
      taken.push({ shot, path: capture.path })
      return capture
    }
    // A parity path is drawn at its own rate, and its captures are taken among its frames.
    clock.step = track ? 1000 / track.fps : REFRESH_MS
    const played = track
      ? await runTrack(
          rig,
          clock,
          captures && segment.capture ? track : { ...track, shots: [] },
          (i) => player.step(segment, i),
          (i) => shoot(i),
        )
      : null
    const frames =
      played?.frames ??
      (await runFrames(rig, clock, segment.frames, (i) => player.step(segment, i)))
    player.end(segment)
    if (census) console.error(`[bench] reflection census, ${label}: ${JSON.stringify(census)}`)
    const shots = (played?.shots ?? []).filter((shot) => shot !== null)
    // A capture the path asked for and the canvas could not give is no silent gap in the comparison;
    // a truth the engine refused by name is said in the report.
    const missed = track && captures && segment.capture ? track.shots.length - shots.length : 0
    if (missed !== refused.length)
      throw new Error(
        `BENCH_PARITY: ${label}: ${shots.length} of ${track!.shots.length} captures taken`,
      )
    const image = track ? (shots[0] ?? null) : await shoot()
    const numbers = roundNumbers(frames)
    const bench = benchPasses(frames)
    segments.push({
      name: label,
      measured: segment.measure !== false,
      numbers,
      passes: passTimes(frames),
      benchPasses: bench,
      doubts: timerDoubts({
        passes: bench,
        frame: numbers.gpuMs,
        engineFrame: numbers.engineFrameGpuMs,
      }),
      counts: countsPerFrame(frames),
      image,
      shots: shots.map((shot) => shot.path),
      captures: taken,
      refused,
      taaFormats: { ...gpu.held.formats },
    })
    for (let i = 0; i < 3; i++) unit.push(await calibration.time())
  }
  const cpu = stopProfile ? functionTimes(await stopProfile()).slice(0, 60) : null
  const cpuSteps = options.cpuProfile ? world.cpuSteps() : null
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
    cpuSteps,
    engine,
    errors,
  }
}

export type BenchPlay = Awaited<ReturnType<typeof playScenario>>
