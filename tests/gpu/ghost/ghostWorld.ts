// A chart's world on Dawn (#1598): `createWorld` on a canvas of the regime's size (`ghostProof.ts`),
// at a named quality preset — never `'auto'`, whose benchmark gives the bench other levels than a
// browser on the same machine (on Dawn, every group `balanced`) —, the engine left to choose the
// scale it draws that display at, as a page leaves it; the chart dressed with the engine's
// families, on the engine's fixed time step — each frame lives the cadence's step,
// whatever the wall clock (`WorldOptions.fixedTimeStep`), so two plays of one motion live one
// sequence of times —, a pose placed before its first frame, its session open before any frame.
// Every frame is drawn as the reference capture's proof draws one (`held`): no compile in flight,
// its work landed before the next, so worlds drawn alike land alike whatever reads them. A world and
// its twin, the mark hidden, come to rest by loadings of other lengths, and are set on one sequence
// before they are read against each other (`restInStep`); a fresh world held at a pose is a world
// that always stood there, the presence law's reference (`freshImage`, `references.ts`).
import { createWorld, type World } from '../../../packages/sdk-browser/src/session/world/world.ts'
import type { QualityPreset } from '../../../packages/sdk-core/src/runtime/qualityNames.ts'
import type { WorldOptions } from '../../../packages/sdk-browser/src/session/world/options.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { object } from '../../../packages/sdk-browser/src/api/objectFamily.ts'
import { headless } from '../../../packages/sdk-browser/src/api/headlessFamily.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { FakeCanvas } from '../../../bench/dawn/page/canvas.ts'
import { GHOST_SETTINGS } from '../../../bench/dawn/truth/settings.ts'
import {
  isGhost,
  type Chart,
  type ChartEngine,
  type ChartPose,
} from '../../../bench/kit/charts/chart.ts'
import { compiledFrame } from '../../kit/device/frame.ts'
import { held } from '../frame/referenceWorld.ts'
import type { Screen } from './wake.ts'

/** The canvas a proof's worlds draw, in device pixels: its regime's (`ghostProof.ts`). */
export type Size = { readonly width: number; readonly height: number }

/** The plain regime's canvas: small, as the shadow cache's trail proof's, so a world opens and
 *  holds in seconds — and 180 tall, which the engine draws at scale 1, no upscale. */
export const SIZE: Size = { width: 320, height: 180 }

/** The engine's families a chart dresses with. */
export const ENGINE: ChartEngine = { geometry, light, material, math, object }

type OpenChart = Awaited<ReturnType<typeof openChart>>

/** A world on a canvas of `size` on Dawn, a device pixel a CSS pixel, living `stepMs` a frame, with
 *  `options` beside: ready, set up by `setUp`, its pages resident, no frame drawn. It, what `setUp`
 *  made, and its close, which disposes it and removes its canvas. */
export async function openOnCanvas<T>(
  size: Size,
  stepMs: number,
  setUp: (world: World) => T,
  options: WorldOptions = {},
) {
  const canvas = new FakeCanvas(document, size, 1) as unknown as HTMLCanvasElement
  document.body.append(canvas)
  const world = createWorld(canvas, {
    interactive: false,
    pixelRatio: 1,
    fixedTimeStep: stepMs,
    ...options,
  })
  const close = () => (world.dispose(), canvas.remove())
  try {
    await world.ready
    const made = setUp(world)
    await world.awaitPages()
    return { world, made, close }
  } catch (error) {
    close()
    throw error
  }
}

/** `chart` dressed in `world`, a ghost chart's that isolates the history a ghost proof judges
 *  (`isGhost`, `Isolation`), its isolation on whatever its page shows (`Isolation.isolate`): every
 *  world a proof opens of it is dressed here. Refused by name for another chart. */
function ghostDress(chart: Chart, world: Parameters<Chart['dress']>[0]) {
  const dressed = chart.dress(world, ENGINE)
  if (!isGhost(dressed)) throw new Error(`${chart.id} walks no motion: no ghost proof holds it`)
  const { isolates } = dressed
  if (!isolates) throw new Error(`${chart.id} isolates no history: no ghost proof holds it`)
  isolates.isolate?.(true)
  return { ...dressed, isolates }
}

/** What `chart` dresses, read once in a headless world (`headless`), which draws nothing: its
 *  motions, boxes and signature are pure, and outlive it; its `place` writes into nothing. */
export async function dressedOf(chart: Chart) {
  const world = (await headless()).createWorld(null, { interactive: false })
  try {
    return ghostDress(chart, world)
  } finally {
    world.dispose()
  }
}

/** The sequences a chart's world draws its next image from (`world.diagnostic.sequences`). */
type Sequences = NonNullable<ReturnType<World['diagnostic']['sequences']>>

/** The first index `a` and `b` draw their next image from differently, both read: none where they
 *  agree on every one. */
export function sequencesApart(a: Sequences | null, b: Sequences | null) {
  if (!a || !b) return 'no session open'
  const key = (Object.keys(a) as (keyof Sequences)[]).find((name) => a[name] !== b[name])
  return key ? `${key} ${a[key]} against ${b[key]}` : null
}

/** How a world of a chart opens: at a quality preset, in the engine's reference mode, its mover's
 *  mark shown, at a render scale of its own — the engine's default for its display where left out. */
type Opening = {
  preset: QualityPreset
  reference?: boolean
  marked?: boolean
  renderScale?: number
}

/** What a world draws at, read back from it: its preset, its view probes' level and what gathers
 *  its indirect light (`finalGatherAlgorithm`), its smoothing's level. */
function qualityOf(world: World) {
  const { viewProbes: probes, finalGatherAlgorithm: gather } = world.indirectLight
  return { preset: world.quality.preset, probes, gather, smoothing: world.temporalAntialiasing }
}

/**
 * A world of `chart` on a canvas of `size`, living `stepMs` a frame, at `pose` from its first frame,
 * at the quality `preset`, its session open and no frame drawn — its render scale the engine's
 * default for that display (1 on a canvas 720 tall or less, about half on a page's 3132 × 2108,
 * the temporal chain rebuilding the display's size) —, its temporal sequences running as a page's. Not `marked`, its mover's mark hidden (`Isolation.mark`): a twin's.
 * With `reference`, in the engine's reference mode at a ghost run's settings (`GHOST_SETTINGS`,
 * `bench/dawn/truth/settings.ts`): its capture is the mean of 64 samples of the view, no history
 * of the image, every history of the light converged at the pose. With `renderScale`, drawn at that
 * scale from its first frame (`WorldOptions.renderScale`), as a moved world whose scale stepped.
 */
export async function openChart(
  chart: Chart,
  stepMs: number,
  pose: ChartPose,
  size: Size,
  { preset, reference = false, marked = true, renderScale }: Opening,
) {
  const { factor, holdFrames, holdSeconds, samplesSeconds } = GHOST_SETTINGS
  const options = {
    quality: { preset },
    ...(reference ? { reference: { factor, holdFrames, holdSeconds, samplesSeconds } } : {}),
    ...(renderScale === undefined ? {} : { renderScale }),
  }
  const dress = (world: World) => {
    const dressed = ghostDress(chart, world)
    if (!marked) dressed.isolates.mark(false)
    dressed.place(pose)
    return dressed
  }
  const { world, made: dressed, close } = await openOnCanvas(size, stepMs, dress, options)
  const screen: Screen = { ...size, fov: dressed.fov }
  return { world, dressed, screen, stepMs, close }
}

/** One frame of `world`, drawn as `held` draws one; its metrics. */
export async function drawFrame({ world }: { world: World }) {
  await compiledFrame(sessionOf(world).gpuDevice)
  world.render()
  await sessionOf(world).engine.flush({ image: false })
  return lastFrameOf(world)
}

/** The image `world` shows, bottom row first. */
export const capture = async ({ world }: OpenChart) =>
  Uint8Array.from(await sessionOf(world).capture())

/** `world` drawn until its view holds (`held`), its pages resident; whether it held. */
export async function settle({ world }: OpenChart) {
  const holds = await held(world)
  await world.awaitPages()
  return holds
}

/** The sequences `world`'s next image draws from. */
export const sequencesOf = ({ world }: OpenChart) => world.diagnostic.sequences()

/** The most images a world of a pair is held on to meet the other's number, and both are drawn
 *  after their restart till both hold (`restInStep`). */
const ALIGN_WITHIN = 640

/** The number of the image `opened` draws next (`ImageSequences.image`). */
const imageOf = (opened: OpenChart) => sequencesOf(opened)?.image ?? -1

/** How many images `opened`'s number runs ahead of the steps it lived (`ImageSequences.real` over
 *  its step, whole on a fixed time step): its loading's — the images a wait for its pages draws
 *  live no step (`world.awaitPages`, behind the barrier), a frame held on an answer lives one and
 *  draws none. */
const aheadOf = (opened: OpenChart) =>
  imageOf(opened) - Math.round(((sequencesOf(opened)?.real ?? 0) * 1000) / opened.stepMs)

/** One step `world` lives and does not draw (`world.drawing` off: its clocks run, no image). */
function liveUndrawn({ world }: OpenChart) {
  world.drawing = false
  world.render()
  world.drawing = true
}

/**
 * Two worlds of one chart opened alike but for their mark — shown in one, hidden in the other —,
 * `names` theirs, brought to rest on one sequence. Each is drawn till it holds (`settle`), by
 * loadings of other lengths: a hidden mark lights, shades and reflects in nothing — no field, imprint
 * or shadow page is made of it —, a mark of another colour gives its light other work —, and on a
 * device the first warmed for the second: their image numbers run ahead of their steps by other
 * counts (`aheadOf`). The one further ahead lives the difference undrawn (`liveUndrawn`) and is
 * drawn till it holds again: their clocks then differ as their image numbers do. The one held in
 * fewer images is held on, each frame a held one, the same picture, till their image numbers —
 * and so their clocks — meet; both sequences then restart as a first image finds them
 * (`world.diagnostic.restartSequences`: the view cut, its histories dropped, the noise and the
 * jitter on their first phase), and both are drawn, image for image, till both hold: from there
 * they draw the same images of the same sequences, the mark apart. Whether both held, and where
 * they parted: a held world that drew on, or one that held on another image after the restart.
 */
export async function restInStep(a: OpenChart, b: OpenChart, names: readonly [string, string]) {
  if (!(await settle(a)) || !(await settle(b))) return { holds: false, parted: null }
  const pair = [a, b] as const
  const [ahead, behind] = aheadOf(a) > aheadOf(b) ? pair : ([b, a] as const)
  const undrawn = aheadOf(ahead) - aheadOf(behind)
  for (let n = 0; n < undrawn; n++) liveUndrawn(ahead)
  for (let n = 0; undrawn > 0 && !(await drawFrame(ahead))?.frameHeld; n++)
    if (n === ALIGN_WITHIN) return { holds: false, parted: null }
  for (const [k, early] of pair.entries())
    for (let n = 0; imageOf(early) < imageOf(pair[1 - k]!); n++) {
      const at = imageOf(early)
      if (n === ALIGN_WITHIN || !(await drawFrame(early))?.frameHeld)
        return { holds: true, parted: `image ${at}: the ${names[k]}, held on, drew again` }
    }
  for (const { world } of pair) world.diagnostic.restartSequences()
  const heldAt: (number | null)[] = [null, null]
  for (let n = 0; heldAt.includes(null) && n < ALIGN_WITHIN; n++)
    for (const [k, opened] of pair.entries())
      if ((await drawFrame(opened))?.frameHeld) heldAt[k] ??= n
  const [first, second] = heldAt
  if (first === null || second === null) return { holds: false, parted: null }
  const later = first > second ? 0 : 1
  return {
    holds: true,
    parted:
      first === second
        ? null
        : `the ${names[later]} held ${Math.abs(first - second)} images after the ${names[1 - later]}, both restarted`,
  }
}

/** The held image of a fresh world of `chart` at `pose` on a canvas of `size`, opened as `opening`
 *  asks; whether it held. */
export async function freshImage(
  chart: Chart,
  stepMs: number,
  pose: ChartPose,
  size: Size,
  opening: Opening,
) {
  const fresh = await openChart(chart, stepMs, pose, size, opening)
  try {
    const holds = await settle(fresh)
    return { holds, image: await capture(fresh) }
  } finally {
    fresh.close()
  }
}

/** The held images of two fresh worlds of `chart` at `pose` on a canvas of `size`, at the quality
 *  `preset`, its mark shown in one and hidden in the other, brought to rest on one sequence
 *  (`restInStep`): whether both held, where their next images part — none where they draw on one
 *  sequence —, the scale the engine drew them at, its default for that display, and what they drew
 *  at (`qualityOf`). */
export async function freshPair(
  chart: Chart,
  stepMs: number,
  pose: ChartPose,
  size: Size,
  preset: QualityPreset,
) {
  const shown = await openChart(chart, stepMs, pose, size, { preset })
  const hidden = await openChart(chart, stepMs, pose, size, { preset, marked: false }).catch(
    (error: unknown) => {
      shown.close()
      throw error
    },
  )
  try {
    const { holds, parted } = await restInStep(shown, hidden, ['shown mark', 'hidden mark'])
    const images = { shown: await capture(shown), hidden: await capture(hidden) }
    return {
      holds,
      apart: parted ?? sequencesApart(sequencesOf(shown), sequencesOf(hidden)),
      scale: shown.world.renderScale,
      quality: qualityOf(shown.world),
      ...images,
    }
  } finally {
    shown.close()
    hidden.close()
  }
}
