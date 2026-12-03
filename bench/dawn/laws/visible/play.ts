// One path of the visible law (#1618): the scene of a seed built by the engine's public API in a
// world of its own, loaded and left still until its quiet cells merged, then played frame by frame
// along the regime's path, the events of `scene.ts` injected at their frames; after every frame the
// canvas is read back as the engine's object-ID view and judged against the brute-force reference
// of the same pose (`reference.ts`). Runs on the GPU, one path a process (`path.ts`), which `run.ts`
// spawns under the bench lock.
import type { BenchBrowser } from '../../page/dom.ts'
import type { BenchGpu } from '../../machine/device.ts'
import type { World } from '../../../../packages/sdk-browser/src/session/world/world.ts'
import { createClock, runFrames, settleLoading } from '../../capture/frames.ts'
import { readRgba } from '../../capture/capture.ts'
import { EVENTS, FRAME_SECONDS, PATH_FRAMES } from './scene.ts'
import { eyeAt, visibleScene } from './scene.ts'
import type { Regime, SceneBox } from './scene.ts'
import { referenceIds, type RefView } from './reference.ts'
import { LEAST_PIXELS, pixelsOf, readFrame, type Absent } from './judge.ts'
import type { Transfer } from './palette.ts'
import { watchFrames } from './watch.ts'
import { createPairing } from './pairing.ts'
import { dumpFrame } from './dump.ts'
import { FOV, NEAR, build, hideAndShow, neutralView, paintsOf } from './stage.ts'
import type { Engine, Paints } from './stage.ts'

/** The still frames given the quiet cells to merge and go live before the path: three seconds of
 *  the world's clock, the quiet window (`QUIET_MS`) six times over. */
const SETTLE_FRAMES = 180
/** The frames an object added mid-path is given to join before it is judged: a join, not a loss. */
const JOIN_FRAMES = 30
/** The engine frames a path's frame is given to show an image drawn with its pose. */
const MOST_TRIES = 8
/** The least share of the reference's covered pixels the engine's image must name alike on the
 *  path's first frame: below it the ID view is misread (colours, projection), not the engine. */
const LEAST_AGREEMENT = 0.9

/** An object absent from a frame: where, what, its shape in the reference, whether the frame
 *  before showed it on fewer than 16 pixels (`entering`: coming into view or from behind another),
 *  and the last event of the path before it. */
export type Loss = Absent & { frame: number; kind: string; entering: boolean; after: string }

/** What a path found: per frame judged, the objects missing — required by the law's rule
 *  (`judge.ts`) — and those absent but thin; the agreement on its first frame. */
export type PathResult = {
  seed: number
  regime: Regime
  frames: number
  agreement: number
  missing: Loss[]
  thin: Loss[]
  /** The path's frames the engine showed no image of their own pose for within `MOST_TRIES` of its
   *  frames — held, never judged (`pairing.ts`) —, and those it needed more than one for. */
  unpaired: number[]
  retried: number
  /** The path's frames whose image the engine said it drew with their own pose, the canvas holding
   *  the previous image to the byte while the eye moved: a presentation one frame late. */
  staleShown: number[]
  /** How the engine's output carries a colour to the image, as its first frame read it. */
  transfer?: Transfer
  /** How a path that left no result ended (`run.ts`): none for one played to its end. */
  ended?: string
}

/** Plays the path of `regime` over the scene of `seed`; `reopen` injects the page's reopen, `dump`
 *  names the folder the first frame and the first that misses an object are written to (`dump.ts`),
 *  and every frame of `dumpFrames` with its log (`watch.ts`). */
export async function playPath(
  engine: Engine,
  rig: { browser: BenchBrowser; gpu: BenchGpu },
  seed: number,
  regime: Regime,
  options: { reopen: boolean; dump?: string; dumpFrames?: [number, number] },
): Promise<PathResult> {
  const { boxes, late } = visibleScene(seed)
  const world = engine.createWorld('view', {
    loadingIndicator: false,
    fixedTimeStep: FRAME_SECONDS * 1000,
  }) as World
  neutralView(world, rig.browser.canvases[0])
  world.scene.background = engine.math.color('#000000')
  const paints = paintsOf(engine)
  const meshes = build(engine, world, boxes, paints)
  const canvas = rig.browser.canvases[0]
  const context = canvas.getContext('webgpu') as { current: GPUTexture | null }
  const frames = { browser: rig.browser, gpu: rig.gpu, world }
  const clock = createClock()
  const pose = (frame: number) => {
    const { eye, look } = eyeAt(regime, frame)
    world.camera.position.set(...eye)
    world.camera.lookAt(...look)
  }
  const result: PathResult = {
    ...{ seed, regime, frames: 0, agreement: 1, missing: [], thin: [] },
    ...{ unpaired: [], retried: 0, staleShown: [] },
  }
  // Every engine frame posed in its own `beforeFrame` hook, each image shown noted with its pose.
  const pairing = createPairing()
  const unhooks = [
    world.beforeFrame(() => pose(pairing.posed())),
    world.onFrame(({ metrics }) => pairing.ended(metrics.frameVerdict)),
  ]
  let closeWatch = () => {}
  try {
    pose(0)
    // The engine's device found as its first frames submit: the process's only world.
    while (!rig.gpu.held.device) {
      rig.browser.frame(clock.time)
      await new Promise((done) => setTimeout(done, 1))
    }
    await settleLoading(frames, clock, 300_000)
    await runFrames(frames, clock, SETTLE_FRAMES)
    const watch = await watchFrames(world, options.dump ?? '', options.dumpFrames ?? null)
    closeWatch = () => watch?.close()
    const added = new Map<number, number>()
    const kinds = new Map([...boxes, ...late].map((box) => [box.id, box.kind]))
    let dumped = 0
    /** Each object's pixels in the previous frame's reference. */
    let before = new Map<number, number>()
    /** The image judged last. */
    let last: Uint8Array | null = null
    for (let frame = 0; frame < PATH_FRAMES; frame++) {
      for (const event of EVENTS.filter((one) => one.frame === frame))
        await inject(event.kind, {
          engine,
          world,
          paints,
          meshes,
          late,
          added,
          frame,
          reopen: options.reopen,
          seed,
        })
      pairing.want(frame)
      if (event(frame, 'reopen') && options.reopen) await settleLoading(frames, clock, 300_000)
      // Frames given until the canvas holds an image drawn with this frame's pose.
      let tries = 0
      while (pairing.shown !== frame && tries++ < MOST_TRIES) await runFrames(frames, clock, 1)
      if (tries > 1) result.retried++
      if (pairing.shown !== frame) {
        result.unpaired.push(frame)
        continue
      }
      const image = await readRgba(rig.gpu, rig.gpu.held.device!, context.current!)
      if (regime !== 'still' && last && sameBytes(last, image.rgba)) result.staleShown.push(frame)
      last = image.rgba
      const { eye, look } = eyeAt(regime, frame)
      const view: RefView = { eye, look, fov: FOV, near: NEAR, ...image }
      // Every object standing drawn by the reference, one added mid-path from its adding on — what
      // it hides is hidden —, judged once it had its frames to join.
      const shown = [...boxes, ...late.filter(({ id }) => added.has(id))]
      const reference = referenceIds(shown, view)
      // The first frame judged reads the transfer and checks the read (`LEAST_AGREEMENT`).
      const first = !result.transfer
      const read = readFrame(image, reference, result.transfer, world.pixelError)
      const joined = ({ id }: Absent) => frame - (added.get(id) ?? -Infinity) >= JOIN_FRAMES
      const missing = read.verdict.missing.filter(joined)
      // The first frame judged, and the first that misses an object, written for a person to look at.
      if (options.dump && (first || (missing.length && !dumped++)))
        dumpFrame(options.dump, frame, image, reference, read.drawn, read.transfer)
      if (first) {
        result.agreement = read.verdict.agreement
        result.transfer = read.transfer
        if (result.agreement < LEAST_AGREEMENT)
          throw new Error(
            `VISIBLE_LAW_UNREAD: seed ${seed} ${regime}: the engine's image names ${(100 * result.agreement).toFixed(1)} % of the reference's pixels alike at best (${read.transfer}) — the ID view or the projection is misread${options.dump ? `; see ${options.dump}` : '; --dump <dir> writes what was seen'}`,
          )
      }
      const shownNow = pixelsOf(reference)
      const after = EVENTS.filter((one) => one.frame <= frame).at(-1)?.kind ?? 'none'
      watch?.take(frame, image, reference, read.drawn, read.transfer, {
        injected: EVENTS.filter((one) => one.frame === frame).map(({ kind }) => kind),
        lastEvent: after,
        late: [...added.keys()],
        tries,
      })
      const loss = (absent: Absent): Loss => ({
        ...absent,
        frame,
        kind: kinds.get(absent.id) ?? '?',
        entering: (before.get(absent.id) ?? 0) < LEAST_PIXELS,
        after,
      })
      for (const absent of missing) result.missing.push(loss(absent))
      for (const absent of read.verdict.thin.filter(joined)) result.thin.push(loss(absent))
      before = shownNow
      result.frames++
    }
    return result
  } finally {
    closeWatch()
    for (const unhook of unhooks) unhook()
    world.dispose()
  }
}

/** Whether two images hold the same bytes. */
const sameBytes = (a: Uint8Array, b: Uint8Array) =>
  a.length === b.length && a.every((value, k) => value === b[k])

/** Whether `frame` holds an event of `kind`. */
const event = (frame: number, kind: string) =>
  EVENTS.some((one) => one.frame === frame && one.kind === kind)

/** An event of the path injected before its frame. */
async function inject(
  kind: (typeof EVENTS)[number]['kind'],
  at: {
    engine: Engine
    world: World
    paints: Paints
    meshes: Map<number, { position: { x: number } }>
    late: readonly SceneBox[]
    added: Map<number, number>
    frame: number
    reopen: boolean
    seed: number
  },
) {
  if (kind === 'nudge') {
    // A placement moved a millimetre: its cell undone, merged again once quiet. The reference
    // draws it where it stood — a millimetre moves no pixel the law counts.
    const ids = [...at.meshes.keys()]
    at.meshes.get(ids[at.seed % ids.length])!.position.x += 0.001
  } else if (kind === 'grow') {
    for (const [id, mesh] of build(at.engine, at.world, at.late, at.paints)) {
      at.meshes.set(id, mesh)
      at.added.set(id, at.frame)
    }
  } else if (at.reopen) await hideAndShow()
}
