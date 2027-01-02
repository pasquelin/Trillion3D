// What the proofs that open a whole world on Dawn share: the page's frame, the loop that settles a
// pose, the bench scenes read from disk, and the image a world opened with the engine's defaults
// draws. Written in an area until the kit (`../../kit/device/`) holds it.
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { ASSETS, assetsManifest } from '../../../bench/runner/assets/scene.ts'
import { openDefaultWorld } from '../../kit/device/defaultWorld.ts'
import type { MeasuredWorld } from '../../../packages/sdk-browser/src/session/explorer.ts'
import type { CameraPose } from '../../../packages/sdk-core/src/contracts/base.ts'
import type { SceneLight } from '../../../packages/sdk-core/src/scene/light/contracts.ts'
import {
  animationFrame,
  compiledFrame,
  compilesFlushed,
  untilFound,
} from '../../kit/device/frame.ts'
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { measurementSdk, proofCanvas } from '../../kit/device/renderHarness.ts'
import { PROOF_QUALITY } from '../../kit/device/proofQuality.ts'

/** Frames a pose gets to be held before the proof gives up on it: the surface atlas's light
 *  settles over `settleImages` images after its last capture (255 at the defaults), its captures
 *  confirmed a few images after they are drawn — twice when its light begins again after the first
 *  captures (a transmissive surface whose light arrives late), so two countdowns. */
export const SETTLE_FRAMES = 640

/** The measurement SDK as a URL, for the bench helpers that import it themselves. */
export const SDK_URL = pathToFileURL(
  resolve(import.meta.dirname, '../../../bench/witnesses/measurement.ts'),
).href

/** Renders `pose` (the current one without) and flushes, frame after frame, until the image is
 *  held: that frame's metrics, or `null` when it never is. A held frame waits for the pages its
 *  cut lacks (`cutPending`): no page wait of the host's is needed between two frames — and none is
 *  made: `flush` draws barrier images (`settlePose`) that are drawn for the pending work, which
 *  keep the reflections' two consecutive lit images from ever being verified. */
export async function settle(world: MeasuredWorld, pose?: CameraPose) {
  return settleBy(world.gpuDevice, () => world.render(pose))
}

/** `settle` for a world that draws by its own `render` (`createWorld`): `draw` makes one frame and answers its metrics, `device` is the one whose compiles are waited for — or how to read it after each frame, for a world whose session opens on its first frames —, `holds` the frames held in a row the image waits for. No frame is drawn while a pipeline compiles (`compiledFrame`). */
export async function settleBy<M extends { frameHeld?: boolean | null }>(
  device: GPUDevice | undefined | (() => GPUDevice | undefined),
  draw: () => M | null,
  holds = 1,
): Promise<M | null> {
  for (let i = 0, held = 0; i < SETTLE_FRAMES; i++) {
    await compiledFrame(typeof device === 'function' ? device() : device)
    const metrics = draw()
    // The engine's own metrics object, rewritten by every frame: copied while it is this one's. `holds` frames held in a row end the wait.
    held = metrics?.frameHeld ? held + 1 : 0
    if (metrics && held >= holds) return { ...metrics }
  }
  return null
}

/** Settles once every pipeline compile in flight on the world's device has: the preparation of
 *  the engine goes on after the session opens, and the frames a proof counts follow it. */
export const preparationSettled = (world: MeasuredWorld) => compilesFlushed(world.gpuDevice)

/** The compiled full manifest of a bench scene (`.mesure/assets/<scene>-derived`, off git:
 *  `bench/runner/readme/assets-references-and-reports.md` § Assets) as a file address; a scene not compiled there throws. */
export const benchManifest = (scene: string) =>
  pathToFileURL(join(ASSETS, assetsManifest(scene, true).slice('/benchmark-assets/'.length))).href

/**
 * `manifestUrl` opened with no `engine` option — the session's own engine —, lit by
 * `lights` before its first frame (a cache whose light table is empty is lit by its host or by
 * nothing), settled at its first point of interest and read back: the image, bottom row first.
 */
export async function defaultWorldImage(manifestUrl: string, lights: SceneLight[] = []) {
  const { openMeasuredWorld } = await measurementSdk()
  const canvas = proofCanvas('default-world')
  const world = await openDefaultWorld(openMeasuredWorld, canvas, manifestUrl, lights)
  try {
    const held = await settle(world)
    const pixels = new Uint8Array(await world.capture())
    return { held: held !== null, pixels }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** The most frames a world is given to open its session, and past them the time: it opens once the levels of its first
 *  image are written and its models are loaded, and a frame drawn before draws nothing; a cold compile on a busy machine
 *  eats frames, so the wait lasts the compiles' own limit (`COMPILES_WITHIN_MS`, `frame.ts`) at least. */
const OPENING_FRAMES = 1200,
  OPENING_MS = 60_000

/** What `found` finds in the session drawing `world` (`createWorld`), once the frames drawn opened
 *  it: each frame drawn then waited for, or waited for then drawn where `waitFirst`; `what` names the
 *  world where it never finds it (`untilFound`: the frames and the time both run out). */
async function drawnUntil<T>(
  world: { render(): void },
  found: (session: ReturnType<typeof sessionOf>) => T | undefined,
  what: string,
  waitFirst: boolean,
) {
  const tick = async () => {
    if (waitFirst) await animationFrame()
    world.render()
    if (!waitFirst) await animationFrame()
  }
  const value = await untilFound(
    tick,
    () => {
      try {
        return found(sessionOf(world))
      } catch {
        return undefined // not drawing yet
      }
    },
    { frames: OPENING_FRAMES, ms: OPENING_MS },
  )
  if (value !== undefined) return value
  throw new Error(`${what} drew nothing after ${OPENING_FRAMES} frames and ${OPENING_MS / 1000} s`)
}

/** The session drawing `world`, from the first frame it opens on, its device there or not
 *  (`drawnUntil`). */
export const openedSession = (
  world: { render(): void },
  { what = 'the world', waitFirst = false } = {},
) => drawnUntil(world, (session) => session, what, waitFirst)

/** The device of the session drawing `world`, from the first frame that holds one
 *  (`drawnUntil`). */
export const openedDevice = (world: { render(): void }, what = 'the world') =>
  drawnUntil(world, (session) => session.gpuDevice, what, false)

/** What a world of the proofs is opened with besides (`proofWorld`). */
export type WorldSettings = Parameters<typeof createWorld>[1]

/** The CSS size of a proof's canvas where it names none: 320 × 240. */
const PROOF_CANVAS = [320, 240] as const

/** A canvas of its own, `width` × `height` CSS pixels, appended to the page, and a world of the
 *  proofs on it (`createWorld`): drawn when the proof draws, one image pixel a CSS pixel, no
 *  temporal pass, at a scale of one — `settings` beside, over them. `close` disposes of the world
 *  and removes the canvas. */
export function proofWorld(settings: WorldSettings = {}, size?: readonly [number, number]) {
  const [width, height] = size ?? PROOF_CANVAS
  const canvas = document.createElement('canvas')
  canvas.style.cssText = `width:${width}px;height:${height}px;display:block`
  document.body.append(canvas)
  // The bench's page lays nothing out: a canvas has its display's size there until it is told its own.
  if (size && 'css' in canvas) Object.assign(canvas.css as object, { width, height })
  const world = createWorld(canvas, {
    quality: PROOF_QUALITY,
    interactive: false,
    pixelRatio: 1,
    temporalAntialiasing: false,
    renderScale: 1,
    ...settings,
  })
  return { canvas, world, close: () => (world.dispose(), canvas.remove()) }
}
