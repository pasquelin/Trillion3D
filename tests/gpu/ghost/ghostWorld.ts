// A chart's world on Dawn (#1598): `createWorld` on a canvas of the regime's size (`ghostProof.ts`),
// the engine left to choose the scale it draws that display at, as a page leaves it; the chart dressed
// with the engine's families, on the engine's fixed time step — each frame lives the cadence's step,
// whatever the wall clock (`WorldOptions.fixedTimeStep`), so two plays of one motion live one
// sequence of times —, a pose placed before its first frame, its session open before any frame.
// Every frame is drawn as the reference capture's proof draws one (`held`): no compile in flight,
// its work landed before the next, so worlds drawn alike land alike whatever reads them.
import { createWorld, type World } from '../../../packages/sdk-browser/src/session/world/world.ts'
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

const ENGINE: ChartEngine = { geometry, light, material, math, object }

type OpenChart = Awaited<ReturnType<typeof openChart>>

/** `chart` dressed in `world`, a ghost chart's that isolates the history a ghost proof judges
 *  (`isGhost`, `Isolation`): refused by name for another. */
function ghostDress(chart: Chart, world: Parameters<Chart['dress']>[0]) {
  const dressed = chart.dress(world, ENGINE)
  if (!isGhost(dressed)) throw new Error(`${chart.id} walks no motion: no ghost proof holds it`)
  const { isolates } = dressed
  if (!isolates) throw new Error(`${chart.id} isolates no history: no ghost proof holds it`)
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

/** What a chart's world draws, its image's sequences (`world.diagnostic.sequences`) and where they
 *  part. */
type Sequences = NonNullable<ReturnType<World['diagnostic']['sequences']>>

/** The first index `a` and `b` draw their next image from differently, both read: none where they
 *  agree on every one. */
export function sequencesApart(a: Sequences | null, b: Sequences | null) {
  if (!a || !b) return 'no session open'
  const key = (Object.keys(a) as (keyof Sequences)[]).find((name) => a[name] !== b[name])
  return key ? `${key} ${a[key]} against ${b[key]}` : null
}

/** How a world of a chart opens: in the engine's reference mode, and its mover's mark shown. */
type Opening = { reference?: boolean; marked?: boolean }

/**
 * A world of `chart` on a canvas of `size`, living `stepMs` a frame, at `pose` from its first frame,
 * its session open and no frame drawn — its render scale the engine's default for that display
 * (`WorldOptions.renderScale` left out: 1 on a canvas 720 tall or less, about half on a page's
 * 3132 × 2108, the temporal chain then rebuilding the display's size) —, its temporal sequences
 * running as a page's run them. Not `marked`, its mover's mark hidden (`Isolation.mark`): a twin's.
 * With `reference`, in the engine's reference mode at a ghost run's settings (`GHOST_SETTINGS`,
 * `bench/dawn/truth/settings.ts`): its capture is the mean of 64 samples of the view, no history
 * of the image, every history of the light converged at the pose.
 */
export async function openChart(
  chart: Chart,
  stepMs: number,
  pose: ChartPose,
  size: Size,
  { reference = false, marked = true }: Opening = {},
) {
  const canvas = new FakeCanvas(document, size, 1) as unknown as HTMLCanvasElement
  document.body.append(canvas)
  const { factor, holdFrames, holdSeconds, samplesSeconds } = GHOST_SETTINGS
  const world = createWorld(canvas, {
    interactive: false,
    pixelRatio: 1,
    fixedTimeStep: stepMs,
    ...(reference ? { reference: { factor, holdFrames, holdSeconds, samplesSeconds } } : {}),
  })
  const close = () => (world.dispose(), canvas.remove())
  try {
    await world.ready
    const dressed = ghostDress(chart, world)
    if (!marked) dressed.isolates.mark(false)
    dressed.place(pose)
    await world.awaitPages()
    const screen: Screen = { ...size, fov: dressed.fov }
    return { world, dressed, screen, close }
  } catch (error) {
    close()
    throw error
  }
}

/** One frame of `world`, drawn as `held` draws one; its metrics. */
export async function drawFrame({ world }: OpenChart) {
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

/** The held image of a fresh world of `chart` at `pose` on a canvas of `size`, opened as `opening`
 *  asks; whether it held, and the sequences its next image would draw from. */
export async function freshImage(
  chart: Chart,
  stepMs: number,
  pose: ChartPose,
  size: Size,
  opening: Opening = {},
) {
  const fresh = await openChart(chart, stepMs, pose, size, opening)
  try {
    const holds = await settle(fresh)
    return { holds, image: await capture(fresh), sequences: sequencesOf(fresh) }
  } finally {
    fresh.close()
  }
}
