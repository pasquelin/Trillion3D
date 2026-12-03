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
import { centreOf, eyeAt, standingAt, visibleScene } from './scene.ts'
import type { Regime, SceneBox } from './scene.ts'
import { referenceIds, type RefView } from './reference.ts'
import { LEAST_PIXELS, engineIds, pixelsOf, readFrame, type Absent } from './judge.ts'
import type { Transfer } from './palette.ts'
import { watchFrames } from './watch.ts'
import { createPairing, staleImage } from './pairing.ts'
import { dumpFrame } from './dump.ts'
import { mergedIds } from './cells.ts'
import { FOV, NEAR, build, hideAndShow, neutralView, paintsOf } from './stage.ts'
import type { Engine, Paints } from './stage.ts'

/** The still frames given the quiet cells to merge and go live before the path: three seconds of
 *  the world's clock, the quiet window (`QUIET_MS`) six times over. */
const SETTLE_FRAMES = 180
/** The frames an object added mid-path is given to join before it is judged: a join, not a loss. */
const JOIN_FRAMES = 30
/** The engine frames a path's frame is given to show an image drawn with its pose. */
const MOST_TRIES = 8
/** The engine frames a reopened session is given to load again: a minute of the world's clock. */
const RELOAD_MOST = 3600
/** The least share of the reference's covered pixels the engine's image must name alike on the
 *  path's first frame: below it the ID view is misread (colours, projection), not the engine. */
const LEAST_AGREEMENT = 0.9

/** An object absent from a frame: where, what, its shape in the reference, whether the frame
 *  before showed it on fewer than 16 pixels (`entering`: coming into view or from behind another),
 *  and the last event of the path before it. */
export type Loss = Absent & {
  frame: number
  kind: string
  entering: boolean
  /** Whether the law's model puts the object in a merged cell (`cells.ts`), which set its
   *  threshold: the engine tells no page which of its placements a merged cell holds. */
  merged: boolean
  after: string
}

/** What a path found: the images judged (`frames`, those shown while a reopened session reloads
 *  among them), the objects missing — required by the law's rule (`judge.ts`) — and those absent
 *  but thin; the agreement on the first image judged, 0 with none. */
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
 *  names the folder the first frame judged and the first that misses an object are written to
 *  (`dump.ts`), and every frame of `dumpFrames` with its log (`watch.ts`). */
export async function playPath(
  engine: Engine,
  rig: { browser: BenchBrowser; gpu: BenchGpu },
  seed: number,
  regime: Regime,
  options: { reopen: boolean; dump?: string; dumpFrames?: [number, number] },
): Promise<PathResult> {
  const scene = visibleScene(seed),
    { boxes, late, moved } = scene
  // The moved box judged as merged where either of its places lies in a merged cell.
  const merged = mergedIds(boxes, [...late, moved])
  const events = EVENTS.filter(({ kind }) => kind !== 'reopen' || options.reopen)
  const world = engine.createWorld('view', {
    loadingIndicator: false,
    fixedTimeStep: FRAME_SECONDS * 1000,
  }) as World
  neutralView(world, rig.browser.canvases[0])
  world.scene.background = engine.math.color('#000000')
  const paints = paintsOf(engine)
  const meshes = build(engine, world, boxes, paints)
  const context = rig.browser.canvases[0].getContext('webgpu') as { current: GPUTexture | null }
  const frames = { browser: rig.browser, gpu: rig.gpu, world }
  const clock = createClock()
  const pose = (frame: number) => {
    const { eye, look } = eyeAt(regime, frame)
    world.camera.position.set(...eye)
    world.camera.lookAt(...look)
  }
  const result: PathResult = {
    ...{ seed, regime, frames: 0, agreement: 0, missing: [], thin: [] },
    ...{ unpaired: [], retried: 0, staleShown: [] },
  }
  // Every engine frame posed in its own `beforeFrame` hook, each image shown noted with its pose,
  // and the size the main view's last image was drawn at.
  // Two frames stand at one pose where their eye and the point it looks at are the very same.
  const pairing = createPairing((a, b) => {
    const [one, two] = [eyeAt(regime, a), eyeAt(regime, b)]
    return [...one.eye, ...one.look].every((v, k) => v === [...two.eye, ...two.look][k])
  })
  const drawnAt: { width?: number | null; height?: number | null } = {}
  const unhooks = [
    world.beforeFrame(() => pose(pairing.posed())),
    world.onFrame(({ metrics }) => {
      pairing.ended(metrics)
      Object.assign(drawnAt, { width: metrics.renderWidth, height: metrics.renderHeight })
    }),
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
    /** Each object's pixels in the previous frame's reference, the image judged last and its pose,
     *  and whether a frame missing an object was dumped. */
    const was = {
      before: new Map<number, number>(),
      last: null as Uint8Array | null,
      pose: -1,
      reference: null as Uint16Array | null,
    }
    let dumpedMiss = false
    const referenceAt = (frame: number, width: number, height: number) => {
      const { eye, look } = eyeAt(regime, frame)
      const view: RefView = { eye, look, fov: FOV, near: NEAR, width, height }
      // Every object standing, one added mid-path from its adding on — what it hides is hidden —,
      // judged once it had its frames to join; the moved one where it stands at this frame.
      return referenceIds(
        standingAt(scene, frame, (id) => added.has(id)),
        view,
      )
    }
    /** The image on the canvas, drawn with the pose of `frame`, judged — a stale one counted
     *  apart, never judged against a pose it was not drawn with. */
    const judgeShown = async (frame: number, tries: number, now: string[], reloading: boolean) => {
      const image = await readRgba(rig.gpu, rig.gpu.held.device!, context.current!)
      const sized = (drawn: unknown, canvas: number) =>
        typeof drawn !== 'number' || drawn === canvas
      if (
        world.renderScale !== 1 ||
        !sized(drawnAt.width, image.width) ||
        !sized(drawnAt.height, image.height)
      )
        throw new Error(
          `VISIBLE_LAW_UNREAD: seed ${seed} ${regime} frame ${frame}: drawn at ${drawnAt.width}×${drawnAt.height}, scale ${world.renderScale}, for a canvas of ${image.width}×${image.height}`,
        )
      const reference = referenceAt(frame, image.width, image.height)
      const stale = staleImage(was, image.rgba, frame, reference)
      Object.assign(was, { last: image.rgba, pose: frame, reference })
      const lastEvent = events.filter((one) => one.frame <= frame).at(-1)?.kind ?? 'none'
      const after = reloading ? `${lastEvent}, reloading` : lastEvent
      const logged = { injected: now, lastEvent: after, late: [...added.keys()], tries }
      if (stale) {
        // Never judged against this pose; written for a person to read where a range is dumped.
        result.staleShown.push(frame)
        was.before = pixelsOf(reference)
        const transfer = result.transfer ?? 'srgb'
        const drawn = engineIds(image.rgba, image.width, image.height, transfer)
        watch?.take(frame, image, reference, drawn, transfer, { ...logged, stale: true })
        return
      }
      // The first frame judged reads the transfer and checks the read (`LEAST_AGREEMENT`).
      const first = !result.transfer
      const read = readFrame(image, reference, result.transfer, world.pixelError, merged)
      const joined = ({ id }: Absent) => frame - (added.get(id) ?? -Infinity) >= JOIN_FRAMES
      const missing = read.verdict.missing.filter(joined)
      // The first frame judged, and the first that misses an object, written for a person to look at.
      if (options.dump && (first || (missing.length && !dumpedMiss)))
        dumpFrame(options.dump, frame, image, reference, read.drawn, read.transfer)
      if (missing.length) dumpedMiss = true
      if (first) {
        result.agreement = read.verdict.agreement
        result.transfer = read.transfer
        if (result.agreement < LEAST_AGREEMENT)
          throw new Error(
            `VISIBLE_LAW_UNREAD: seed ${seed} ${regime}: the engine's image names ${(100 * result.agreement).toFixed(1)} % of the reference's pixels alike at best (${read.transfer}) — the ID view or the projection is misread${options.dump ? `; see ${options.dump}` : '; --dump <dir> writes what was seen'}`,
          )
      }
      watch?.take(frame, image, reference, read.drawn, read.transfer, { ...logged, stale: false })
      const loss = (absent: Absent): Loss => ({
        ...absent,
        frame,
        kind: kinds.get(absent.id) ?? '?',
        entering: (was.before.get(absent.id) ?? 0) < LEAST_PIXELS,
        merged: merged.has(absent.id),
        after,
      })
      for (const absent of missing) result.missing.push(loss(absent))
      for (const absent of read.verdict.thin.filter(joined)) result.thin.push(loss(absent))
      was.before = pixelsOf(reference)
      result.frames++
    }
    for (let frame = 0; frame < PATH_FRAMES; frame++) {
      const now = events.filter((one) => one.frame === frame).map(({ kind }) => kind)
      for (const kind of now)
        await inject(kind, { engine, world, paints, meshes, late, moved, added, frame, seed })
      pairing.want(frame)
      // The session opening again: every image it shows while it reloads, at this pose, judged, until
      // it waits on nothing and the canvas holds an image of this pose (a still eye's held one too).
      if (now.includes('reopen'))
        for (
          let k = 0, seen = pairing.count;
          world.loading.waiting || (pairing.count === seen && pairing.shown !== frame);
          k++
        ) {
          if (k >= RELOAD_MOST)
            throw new Error(
              `VISIBLE_LAW: seed ${seed} ${regime}: still reloading after ${k} frames`,
            )
          const count = pairing.count
          await runFrames(frames, clock, 1)
          if (pairing.count > count && pairing.shown === frame)
            await judgeShown(frame, 1, now, true)
        }
      // Frames given until the canvas holds an image drawn with this frame's pose.
      let tries = 0
      while (pairing.shown !== frame && tries++ < MOST_TRIES) await runFrames(frames, clock, 1)
      if (tries > 1) result.retried++
      if (pairing.shown === frame) {
        await judgeShown(frame, tries, now, false)
        continue
      }
      // No image of this pose: unjudged; the next is compared with what this frame's pose shows.
      result.unpaired.push(frame)
      was.before = pixelsOf(referenceAt(frame, context.current!.width, context.current!.height))
      Object.assign(was, { last: null, pose: -1, reference: null })
    }
    return result
  } finally {
    closeWatch()
    for (const unhook of unhooks) unhook()
    world.dispose()
  }
}

/** An event of the path injected before its frame. */
async function inject(
  kind: (typeof EVENTS)[number]['kind'],
  at: {
    engine: Engine
    world: World
    paints: Paints
    meshes: Map<number, { position: { x: number; set(...v: number[]): void } }>
    late: readonly SceneBox[]
    moved: SceneBox
    added: Map<number, number>
    frame: number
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
  } else if (kind === 'reveal') {
    // The box behind the gate set in front of it in one frame: hidden in the image before.
    at.meshes.get(at.moved.id)!.position.set(...centreOf(at.moved))
  } else await hideAndShow()
}
