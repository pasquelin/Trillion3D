// What a play measures on, in this process: the page opened as the browser opens it, its device
// found and its calibration made, warmed until its images are timed and its pages have landed. A
// play of the scenario (`play.ts`) and an A/B in one play (`abPlay.ts`) both begin here.
import { mkdirSync } from 'node:fs'
import { appendAll } from '../../../packages/math/src/sequence/lists.ts'
import { createCalibration } from '../machine/calibration.ts'
import { installGpu } from '../machine/device.ts'
import { installBrowser } from '../page/dom.ts'
import { machineFor } from '../machine/machine.ts'
import { REFRESH_MS, createClock, runFrames, settleLoading } from '../capture/frames.ts'
import { imagesPlayed } from './shots.ts'
import { referenceEnvironment } from '../truth/settings.ts'
import { watchDepth } from '../capture/depth.ts'
import { warmUp } from '../capture/warmUp.ts'
import { createSceneQuiet, createWaitLimit } from '../capture/programWait.ts'
import { worldSettles } from '../capture/worldSettles.ts'
import { gpuBusy } from '../machine/gpuBusy.ts'
import { sessionFailure, watchPhysics, worldFailure } from '../capture/sessionFailure.ts'
import type { BenchOptions } from './options.ts'
import { pageAddress, readPage, runPage } from '../page/page.ts'
import { loadPage } from './finishScript.ts'
import { applyVariant, baselineOf, readVariants, type Variant } from './variants.ts'
import { qualityLevels, type PlayQuality } from './benchQuality.ts'
import { GHOST_STEP_MS } from './ghostOptions.ts'
import { applyOverride } from './worldOverride.ts'
import { fixedStep, standWorld } from '../capture/stand.ts'
import { phaseOf } from '../capture/phase.ts'
import { drawView, fixedStepAsked } from '../capture/views.ts'
import { openViewLog } from '../capture/viewLog.ts'
import { armInstrument } from '../capture/vanPose.ts'
import { armTaaPixel } from '../capture/taaPixelCapture.ts'
import { createFrameLog, framesLogOf } from '../capture/frameLog.ts'

/** The page opened as a browser opens it, its device found and its calibration made, warmed until
 *  its images are timed and its pages have landed: what a play measures on. `stem` names the
 *  images its view's log writes (`--view-log`), none where not given. */
export async function openPlay(options: BenchOptions, stem?: string) {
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
  // A reference is drawn by a world in reference mode: a truth's at its preset and maxima, a
  // ghost's at the play's own (`truth/settings.ts`).
  if (options.truth) {
    mkdirSync(options.truthDir, { recursive: true })
    referenceEnvironment(process.env, options.reference)
    // A ghost's reference keeps its depth where a window's mask reads it: the engine's depth
    // targets watched from before its session makes them.
    if (options.ghost) watchDepth()
  }
  // A ghost run's worlds are made on the engine's deterministic mode, its step the display's
  // (`GHOST_STEP_MS`, `../page/benchWorld.ts`), and stand while the bench's clock does
  // (`../capture/stand.ts`): two plays draw one image at each frame. So are those of a run drawn
  // in a view (`--view`), whose sides are held to each other image by image; `options.ts` refuses
  // one with a path drawn at a rate of its own. A view drawn on the page's clock
  // (`--view-clock real`) is not: its world lives the display's timestamps, its loading's
  // included, and its device answers in its own time, as in a browser.
  // A live play — a ghost's or not, in a view or not — may live several display intervals a frame
  // (`--step-ms`, `readStride`): on the fixed step, or on the page's clock with its timestamps
  // spaced by it (`play.ts`); the sides of `--ab-images` are put on it by their parent
  // (`playSide`).
  if (fixedStepAsked(options))
    process.env.BENCH_FIXED_STEP_MS = String(GHOST_STEP_MS * options.stride)
  const pageClock = options.viewClock === 'real'
  if (fixedStep())
    console.error(
      `[bench] deterministic mode: the world lives ${Number(process.env.BENCH_FIXED_STEP_MS).toFixed(2)} ms a frame (fixedTimeStep), standing while the bench's clock stands; every answer of the device lands before the next frame`,
    )
  const opened = performance.now()
  // An instrument watches the engine from before its page makes it (`--instrument`).
  if (options.instrument) await armInstrument(options.engine.root)
  // The TAA pixel's programs are watched as the engine makes them (`taaPixelCapture.ts`).
  if (options.instrument?.kind === 'taa-pixel') armTaaPixel()
  const ran = await runPage(options.file, options.engine.root, page.scripts)
  const [world] = ran.worlds
  if (!world) throw new Error(`BENCH_PAGE: ${options.name} made no world`)
  const physics = watchPhysics(world)
  world.onFrame(physics.look)
  if (options.scale !== 'page') world.renderScale = Number(options.scale)
  // A play drawn in a view draws every frame in it, its loading's included (`drawView`); its log
  // reads its images from the world's first (`--view-log`, `openViewLog`).
  if (options.view) drawView(world, options.view)
  const clock = createClock()
  if (options.viewLog)
    await openViewLog({ world, gpu, browser, clock, captures, stem }, options.engine.root, {
      images: options.viewLog,
    })
  // The quality the page runs at. Under 'auto' a browser runs the hardware benchmark before the first image where none is kept for the
  // adapter; the bench does the same, so it measures the levels the machine is given, and says them.
  type Hardware = { groups?: unknown; gpu?: unknown } | null
  type Quality = PlayQuality & { hardware?: Hardware; benchmark?: () => Promise<Hardware> }
  const quality = (world as unknown as { quality?: Quality }).quality
  // The preset a run pins (`BENCH_QUALITY`) and a browser's levels over it (`BENCH_QUALITY_GROUPS`)
  // were set as the page made its world, before its script went on (`../page/benchWorld.ts`).
  const found =
    quality?.preset === 'auto' && !quality.hardware && quality.benchmark
      ? await quality.benchmark()
      : (quality?.hardware ?? null)
  console.error(
    `[bench] quality: preset ${JSON.stringify(quality?.preset)}, benchmark ${JSON.stringify(found ? { groups: found.groups, gpu: found.gpu } : null)}, levels ${JSON.stringify(quality ? qualityLevels(quality) : null)}`,
  )
  // Option variants played in this one load (`BENCH_VARIANTS`): every family and option checked, written and read back before any frame.
  const variants = readVariants()
  const baseline = variants ? baselineOf(world, variants) : {}
  if (variants) {
    let previous: Variant | null = null
    for (const variant of variants) applyVariant(world, baseline, previous, (previous = variant))
    applyVariant(world, baseline, previous, null)
  }
  // The device is the engine's own, asked when its session opens: frames run until it submits.
  const unopened = () =>
    `BENCH_DEVICE: the engine submitted nothing to a GPU device\n${worldFailure(world)}`
  const holdLimit = createWaitLimit(gpu.answers.programs, options.timeoutS * 500, unopened)
  const held = {}
  // A deterministic play's world stands from its first frame: the frames its session takes to
  // open, as many as the machine's speed gives, live none of its time (#1598). They are counted.
  if (fixedStep()) standWorld(world, true)
  let opening = 0
  while (!gpu.held.device) {
    if (sessionFailure(world, held)) throw new Error(unopened())
    holdLimit()
    browser.frame(clock.time)
    opening++
    await new Promise((done) => setTimeout(done, 1))
  }
  console.error(`[bench] ${opening} frames before the engine's first submit`)
  const device = gpu.held.device
  // A child play writes its frames as they end beside its report (`frameLog.ts`), from its device
  // found — a play that found none drew no frame to log: a play the device dies in leaves them,
  // and its loss prints the last.
  const log = options.childReport ? createFrameLog(framesLogOf(options.childReport)) : undefined
  if (log) console.error(`[bench] frame log: ${log.path}`)
  // The engine's own word on its joins: what a loading waits for beside the programs (#1710).
  const settles = await worldSettles(options.engine.root, world)
  if (!settles) console.error('[bench] the engine says nothing of its joins: programs alone')
  const rig = { browser, gpu, world, log, settles }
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
    // What the frames cost up to the loss: those read back written first, the log's last lines and
    // the frames in flight (`lossLines`).
    if (log) for (const line of log.lossLines()) console.error(`[bench] ${line}`)
    process.exit(4)
  })
  const calibration = await createCalibration(gpu, device)
  // The world's time stands still until its pages have arrived: every play starts its clip, its vehicles, its sun and its exposure from the same instant.
  // On the page's clock it runs from the first image, as a browser's frames run it while loading.
  clock.frozen = !pageClock
  log?.segment('warm-up')
  await warmUp(rig, clock, options.timeoutS * 500, 8)
  /** What was asked lands at a standing clock. */
  const load = async () => {
    clock.frozen = !pageClock
    log?.segment('loading')
    await settleLoading(rig, clock, options.timeoutS * 500)
  }
  // A script that waits on its world's own time ends as the clock runs, a number of frames the same
  // at every play: the instant every play starts from is that many frames on.
  await loadPage(rig, clock, ran.script, options.name, load)
  // The settings a run writes over the page's own, its script over (`--world`), said first; what
  // they open anew loads as the page's own did.
  if (options.world) {
    console.error(`[bench] ${applyOverride(world, options.world)}`)
    await load()
  }
  // The scene watched from its loading's end: what a capture may miss (#1710). The joins are asked for
  // the images alone: a play that takes none keeps its main thread's time as it is.
  const scene = createSceneQuiet(gpu.answers.programs, captures ? settles : undefined)
  world.onFrame(() => scene.push())
  // A deterministic play's sequences restart here, as its view's first image finds them, and every
  // history then ages the same `warm` frames on every play, whatever its loading took (#1598).
  if (fixedStep()) world.diagnostic.restartSequences()
  // The warm frames are the display's, as a segment's are: a play at several intervals a frame
  // lives them in fewer images, at its step, and starts the scenario at the display's instant.
  clock.step = REFRESH_MS * options.stride
  log?.segment('warm')
  await runFrames(rig, clock, imagesPlayed(options.warm, options.stride))
  clock.step = REFRESH_MS
  if (fixedStep()) console.error(`[bench] phase at the scenario's start: ${phaseOf(world)}`)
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
    scene,
    device,
    calibration,
    machine,
    readySeconds,
    /** Disposes of the world, its physics' failures (`watchPhysics`) added to the errors first:
     *  the device it loses then is the bench's own doing. The frame log is closed. */
    dispose() {
      appendAll(errors, physics.said())
      closing = true
      world.dispose()
      log?.end()
    },
  }
}
