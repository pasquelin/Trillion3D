// What the proofs of a drawn mesh restyled in a running world share (`restyleNextFrame.test.ts`,
// `dressNextFrame.test.ts`): a device whose pipelines compile over frames, as a browser's do, and the
// frames led from a change on, each read for the look the display shows.
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { setTimeout as pause } from 'node:timers/promises'
import type { FrameMetrics, FrameVerdict } from '../../../../sdk-core/src/contracts/metrics.ts'
import type { engineWorld } from './engineWorld.fixture.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { heldCompiles } from '../../lighting/deferred/compileLedger.ts'

/** A display frame's span. */
export const FRAME_MS = 16
/** The frames a pipeline the device is asked compiles over. */
export const COMPILE_FRAMES = 4
/** What the process holds for its own output — `node --test` reports through a pipe, a terminal
 *  through a TTY —: no work. */
const OUTPUT: ReadonlySet<string> = new Set(['PipeWrap', 'TTYWrap'])
/** How long a gap that nothing ends runs before the proof fails, naming what it waits on: a hang
 *  made a red, never a margin after which a frame is drawn. */
const GAP_FAILS_MS = 30_000
/** The verdicts of a frame whose image the display shows (`FrameMetrics.frameVerdict`). */
const SHOWN: ReadonlySet<FrameVerdict> = new Set(['drawn', 'swapped', 'noiseFinal'])

export type World = ReturnType<typeof engineWorld>

/** Whether the image of the frame `metrics` describes is the one the display shows. */
export const shown = (metrics: FrameMetrics | null) =>
  !!metrics && SHOWN.has(metrics.frameVerdict ?? 'drawn')

/** One image of `world` led as a display leads it: drawn, then a frame's span and its work
 *  settled; its metrics. */
export async function ledImage(world: World) {
  const metrics = world.runtime.render() as FrameMetrics | null
  await Promise.all([pause(FRAME_MS), world.runtime.settled()])
  return metrics
}

/** One frame of `world` led as a display leads it, its session running (`ledImage`); its metrics. */
export async function ledFrame(world: World) {
  assert.ok(await world.runtime.drawable(), `a session runs: ${world.said.failed}`)
  return ledImage(world)
}

/** `world` opened on what its scene holds, its first image shown with `drawn` true, then settled: the
 *  frame that follows owes nothing to its opening. */
export async function running(world: World, drawn: () => boolean) {
  for (let frame = 0; frame < 80; frame++) if (shown(await ledFrame(world)) && drawn()) return
  assert.fail('what it opened on is shown')
}

/** The frames a world opened on its scene is given to rest (`rested`). */
const REST_FRAMES = 240

/** `world` drawn until it rests — a frame that draws nothing and waits for nothing (`still`): every
 *  stage its opening started done, no compile in flight —, so that the frames led after a change
 *  count that change's work alone. Fails once `REST_FRAMES` drew on. */
export async function rested(world: World) {
  for (let frame = 0; frame < REST_FRAMES; frame++) {
    const metrics = world.runtime.render() as FrameMetrics | null
    await Promise.all([pause(FRAME_MS), world.runtime.settled()])
    if (metrics?.frameVerdict === 'still') return
  }
  assert.fail(`the world rests within ${REST_FRAMES} frames`)
}

/**
 * Every pipeline `world`'s mock device builds from now on compiles over `COMPILE_FRAMES` frames, as
 * a browser compiles off the thread: `frame` lands, at a frame's entry, those asked that many frames
 * before, then draws it; `pending` counts those still compiling; `modules` holds the code of each
 * shader module made since. `gap` ends the gap after a frame: once the work the frame asked settled,
 * or once it waits on a compile held here alone.
 */
export function compilingDevice(t: TestContext, world: World) {
  const device = world.gpu.device as unknown as Record<string, (descriptor: never) => unknown>
  // `between`: asked by the work between two frames, not by a frame's own drawing.
  const waiting: { due: number; land: () => void; between: boolean }[] = []
  const held = { frame: 0, drawing: false, modules: [] as string[] }
  for (const name of ['createComputePipelineAsync', 'createRenderPipelineAsync']) {
    const make = device[name].bind(device)
    device[name] = (descriptor: never) =>
      new Promise<void>((land) =>
        waiting.push({ due: held.frame + COMPILE_FRAMES, land, between: !held.drawing }),
      ).then(() => make(descriptor))
  }
  // A digest runs on a thread of which the process lists no handle (a cut's content key).
  const { subtle } = globalThis.crypto
  const digest = subtle.digest.bind(subtle)
  let digesting = 0
  t.mock.method(subtle, 'digest', (...args: Parameters<SubtleCrypto['digest']>) => {
    digesting++
    return digest(...args).finally(() => digesting--)
  })
  /** Whether nothing runs but a compile held here: a compile the work between frames asked waits
   *  for its frame, and no timer, task, message or digest is in flight — read from a timer's
   *  callback, its own done; the handles listed last, the one read that allocates. */
  const onCompileAlone = () =>
    !digesting &&
    waiting.some(({ between }) => between) &&
    process.getActiveResourcesInfo().every((kind) => OUTPUT.has(kind))
  const module = device.createShaderModule.bind(device)
  device.createShaderModule = (descriptor: never) => (
    held.modules.push((descriptor as GPUShaderModuleDescriptor).code),
    module(descriptor)
  )
  return {
    get pending() {
      return waiting.length
    },
    get modules(): readonly string[] {
      return held.modules
    },
    /** Frame `frame` drawn by `draw`, the compiles due landed at its entry. */
    frame<T>(frame: number, draw: () => T) {
      held.frame = frame
      for (let at = waiting.length - 1; at >= 0; at--)
        if (waiting[at].due <= frame) waiting.splice(at, 1)[0].land()
      held.drawing = true
      try {
        return draw()
      } finally {
        held.drawing = false
      }
    },
    /** Settles with `settled`, or once what it waits on is a compile held here alone
     *  (`onCompileAlone`): that compile lands at a frame's entry. Fails once neither came within
     *  `fails` ms. */
    async gap(settled: Promise<void>, fails = GAP_FAILS_MS) {
      let done = false
      const alone = async () => {
        const end = performance.now() + fails
        // A test ended — timed out included — polls no more: its process may exit.
        while (!done && !t.signal.aborted && !onCompileAlone()) {
          if (performance.now() > end)
            throw new Error(
              `a frame gap ends never: ${JSON.stringify({ handles: process.getActiveResourcesInfo(), digesting, compiles: waiting.length })}`,
            )
          await pause(1)
        }
      }
      await Promise.race([settled, alone()]).finally(() => (done = true))
    },
  }
}

export type CompilingDevice = ReturnType<typeof compilingDevice>

/** What a frame led from a change on showed: whether the display shows its image, whether it drew
 *  none as a view at rest does (`still`: nothing it would draw differs from the image shown), the
 *  look drawn — the one worn before, the new one, or none —, the looks drawn at once, and the
 *  compiles still in flight. */
export type Frame = {
  shown: boolean
  still: boolean
  look: 'before' | 'after' | 'none'
  drawn: number
  compiling: number
}

/** What `looks` reads of the world after each frame: whether the look worn before and the new one
 *  are drawn — their rows live, every page resident. */
export type Looks = () => { before: boolean; after: boolean }

/** The looks of a frame whose change brings `mesh` a look of its own, none worn before: whether it
 *  is drawn; the compiles each frame waited on kept in `held`, a frame's at its index. */
export function drawnLooks(world: World, mesh: Mesh) {
  const held: string[][] = []
  const looks: Looks = () => {
    held.push(heldCompiles(world.gpu.device))
    return { before: false, after: world.draws(mesh) }
  }
  return { looks, held }
}

/**
 * `frames` frames led as a page leads them, `change` made before the first; each read by `looks`
 * once drawn. The gap between two frames holds the work the frame before asked (`runtime.settled`);
 * on a device whose compiles land at frames (`compiles`), until that work waits on one of them alone.
 */
export async function ledFrames(
  world: World,
  change: () => void,
  looks: Looks,
  frames: number,
  compiles?: CompilingDevice,
) {
  const led: Frame[] = []
  for (let frame = 0; frame < frames; frame++) {
    if (frame === 0) change()
    const render = () => world.runtime.render() as FrameMetrics | null
    const metrics = compiles ? compiles.frame(frame, render) : render()
    const { before, after } = looks()
    const look = after ? 'after' : before ? 'before' : 'none'
    led.push({
      shown: shown(metrics),
      still: metrics?.frameVerdict === 'still',
      look,
      drawn: +before + +after,
      compiling: compiles?.pending ?? 0,
    })
    const settled = world.runtime.settled()
    await Promise.all([pause(FRAME_MS), compiles ? compiles.gap(settled) : settled])
  }
  return led
}

/**
 * The display holds the mesh in every image — the look it wore, or its new one, never none, never
 * both —, a frame that draws no image showing the one before, the first ones the image shown at
 * rest, before the change, of look `atRest`; the new look first at frame `first`, and in every
 * image after. Returns the frames held: those that drew no image the display would show otherwise
 * — held on an answer the device owes, or withheld —; a still frame shows the image before it, the
 * look it holds read as any other's.
 */
export function heldThroughout(
  led: readonly Frame[],
  first: number,
  what: string,
  atRest: Frame['look'] = 'before',
) {
  let shownLook = atRest
  const held: number[] = []
  led.forEach((frame, at) => {
    if (frame.shown) {
      assert.equal(frame.drawn, 1, `${what}: frame ${at} draws the mesh once (${frame.look})`)
      shownLook = frame.look
    } else if (!frame.still) held.push(at)
    const wanted = at < first ? 'before' : 'after'
    assert.equal(shownLook, wanted, `${what}: the display shows the ${wanted} look at frame ${at}`)
  })
  return held
}
