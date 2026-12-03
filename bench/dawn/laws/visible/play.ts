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
import { HIDDEN_RELEASE_MS } from '../../../../packages/sdk-browser/src/session/world/pageLeave.ts'
import { EVENTS, FRAME_SECONDS, MATERIALS, PATH_FRAMES, boxMesh, centreOf } from './scene.ts'
import { eyeAt, visibleScene } from './scene.ts'
import type { Regime, SceneBox } from './scene.ts'
import { referenceIds, type RefView } from './reference.ts'
import { LEAST_PIXELS, engineIds, judgeImages, pixelsOf, type Absent } from './judge.ts'
import { TRANSFERS, type Transfer } from './palette.ts'
import { dumpFrame } from './dump.ts'

/** The engine's module as the law uses it: its world and its object API. */
type Engine = typeof import('../../../../packages/sdk-browser/src/index.ts')

/** The camera's field, in degrees, and its near plane: the reference draws with the same. */
const FOV = 60,
  NEAR = 0.1
/** The still frames given the quiet cells to merge and go live before the path: three seconds of
 *  the world's clock, the quiet window (`QUIET_MS`) six times over. */
const SETTLE_FRAMES = 180
/** The frames an object added mid-path is given to join before it is judged: a join, not a loss. */
const JOIN_FRAMES = 30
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
  /** How the engine's output carries a colour to the image, as its first frame read it. */
  transfer?: Transfer
  /** How a path that left no result ended (`run.ts`): none for one played to its end. */
  ended?: string
}

/** The materials the objects share: unlit, white, each object's colour its vertices'. */
const paintsOf = ({ material }: Engine) =>
  Array.from({ length: MATERIALS }, (_, k) =>
    material.meshBasic({
      color: '#ffffff',
      vertexColors: true,
      side: k === 1 ? 'double' : 'front',
      name: `visible-law-${k}`,
    }),
  )

type Paints = ReturnType<typeof paintsOf>

/** The meshes of `boxes` made in `world` wearing `paints`, each placed at its box's centre, by
 *  identifier. */
function build(engine: Engine, world: World, boxes: readonly SceneBox[], paints: Paints) {
  const { buffer, geometry, object } = engine
  const meshes = new Map<number, { position: { x: number; set(...v: number[]): void } }>()
  for (const box of boxes) {
    const data = boxMesh(box)
    const shape = geometry.createBuffer({
      position: buffer.float32(data.positions, 3),
      normal: buffer.float32(data.normals, 3),
      color: buffer.float32(data.colors, 3),
      index: buffer.uint32(data.indices),
    })
    const mesh = object.mesh(shape, paints[box.material])
    mesh.position.set(...centreOf(box))
    world.scene.add(mesh)
    meshes.set(box.id, mesh)
  }
  return meshes
}

/**
 * The view as an object-ID view: every step between a surface's colour and the image that would
 * move it taken off by the engine's own switches — no display curve nor film curve, an exposure of
 * 1, no vignette, sharpening, local exposure, bloom, ambient occlusion, grain or fringe — and the
 * temporal accumulation bypassed (`no-temporal-aa`): each image is its own frame's, a hole the
 * history would hide for a few frames shows. The camera takes the canvas's shape and the field and
 * near plane the reference draws with.
 */
function neutralView(world: World, canvas: { width: number; height: number }) {
  world.toneMapping = 'none'
  world.exposure = 1
  world.vignette = 0
  world.sharpness = 0
  world.exposureSettings = {
    localExposureHighlightContrast: 1,
    localExposureShadowContrast: 1,
    localExposureDetailStrength: 1,
  }
  world.bloom = { bloomQuality: 'off' }
  world.ambientOcclusion = { ambientOcclusion: false }
  world.film = { filmGrainIntensity: 0, chromaticAberration: 0 }
  world.colorGrading = { toneCurveAmount: 0, expandGamut: 0, blueCorrection: 0 }
  world.diagnostic.mode = 'no-temporal-aa'
  if (world.diagnostic.mode !== 'no-temporal-aa')
    throw new Error(
      `VISIBLE_LAW: the engine draws no view no-temporal-aa (${world.diagnostic.mode})`,
    )
  Object.assign(world.camera, {
    fov: FOV,
    near: NEAR,
    far: 500,
    aspect: canvas.width / canvas.height,
  })
}

/** The page hidden past `HIDDEN_RELEASE_MS` and shown again: its session given back and opened
 *  anew, every merged cell waiting again on its mesh (`assemblies.ts`, `reopen`). */
async function hideAndShow() {
  const document = globalThis.document as unknown as Record<string, unknown> & EventTarget
  const show = (hidden: boolean) => {
    Object.assign(document, { hidden, visibilityState: hidden ? 'hidden' : 'visible' })
    document.dispatchEvent(new Event('visibilitychange'))
  }
  show(true)
  await new Promise((done) => setTimeout(done, HIDDEN_RELEASE_MS + 1000))
  show(false)
}

/** Plays the path of `regime` over the scene of `seed`; `reopen` injects the page's reopen, `dump`
 *  names the folder the first frame and the first that misses an object are written to (`dump.ts`). */
export async function playPath(
  engine: Engine,
  rig: { browser: BenchBrowser; gpu: BenchGpu },
  seed: number,
  regime: Regime,
  options: { reopen: boolean; dump?: string },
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
  const result: PathResult = { seed, regime, frames: 0, agreement: 1, missing: [], thin: [] }
  try {
    pose(0)
    // The engine's device found as its first frames submit: the process's only world.
    while (!rig.gpu.held.device) {
      rig.browser.frame(clock.time)
      await new Promise((done) => setTimeout(done, 1))
    }
    await settleLoading(frames, clock, 300_000)
    await runFrames(frames, clock, SETTLE_FRAMES, () => pose(0))
    const added = new Map<number, number>()
    const kinds = new Map([...boxes, ...late].map((box) => [box.id, box.kind]))
    let dumped = 0
    /** Each object's pixels in the previous frame's reference. */
    let before = new Map<number, number>()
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
      if (event(frame, 'reopen') && options.reopen) await settleLoading(frames, clock, 300_000)
      await runFrames(frames, clock, 1, () => pose(frame))
      const image = await readRgba(rig.gpu, rig.gpu.held.device!, context.current!)
      const { eye, look } = eyeAt(regime, frame)
      const view: RefView = { eye, look, fov: FOV, near: NEAR, ...image }
      // Every object standing drawn by the reference, one added mid-path from its adding on — what
      // it hides is hidden —, judged once it had its frames to join.
      const shown = [...boxes, ...late.filter(({ id }) => added.has(id))]
      const reference = referenceIds(shown, view)
      const read = readFrame(image, reference, result.transfer, world.pixelError)
      const joined = ({ id }: Absent) => frame - (added.get(id) ?? -Infinity) >= JOIN_FRAMES
      const missing = read.verdict.missing.filter(joined)
      // The first frame, and the first that misses an object, written for a person to look at.
      if (options.dump && (frame === 0 || (missing.length && !dumped++)))
        dumpFrame(options.dump, frame, image, reference, read.drawn, read.transfer)
      if (frame === 0) {
        result.agreement = read.verdict.agreement
        result.transfer = read.transfer
        if (result.agreement < LEAST_AGREEMENT)
          throw new Error(
            `VISIBLE_LAW_UNREAD: seed ${seed} ${regime}: the engine's image names ${(100 * result.agreement).toFixed(1)} % of the reference's pixels alike at best (${read.transfer}) — the ID view or the projection is misread${options.dump ? `; see ${options.dump}` : '; --dump <dir> writes what was seen'}`,
          )
      }
      const shownNow = pixelsOf(reference)
      const loss = (absent: Absent): Loss => ({
        ...absent,
        frame,
        kind: kinds.get(absent.id) ?? '?',
        entering: (before.get(absent.id) ?? 0) < LEAST_PIXELS,
        after: EVENTS.filter((one) => one.frame <= frame).at(-1)?.kind ?? 'none',
      })
      for (const absent of missing) result.missing.push(loss(absent))
      for (const absent of read.verdict.thin.filter(joined)) result.thin.push(loss(absent))
      before = shownNow
      result.frames++
    }
    return result
  } finally {
    world.dispose()
  }
}

/** The engine's image read as identifiers and judged against `reference` at the view's screen error
 *  `pixelError`, through `held` — or, on
 *  the first frame, through the transfer under which it names the most of the reference's pixels
 *  alike (`palette.ts`). */
function readFrame(
  image: { rgba: Uint8Array; width: number; height: number },
  reference: Uint16Array,
  held: Transfer | undefined,
  pixelError: number,
) {
  const tried = (held ? [held] : TRANSFERS).map((transfer) => {
    const drawn = engineIds(image.rgba, image.width, image.height, transfer)
    return { transfer, drawn, verdict: judgeImages(reference, drawn, image.width, pixelError) }
  })
  return tried.reduce((best, next) =>
    next.verdict.agreement > best.verdict.agreement ? next : best,
  )
}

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
