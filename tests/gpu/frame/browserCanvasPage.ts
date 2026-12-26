// The page of the held-frame proof's cases on a canvas that hands its texture as a browser does
// (`FakeCanvas.freshTextureEachFrame`): the first take of each animation frame hands a new one,
// cleared, so a frame that took it and drew nothing into it shows black, where the bench's one kept
// texture would still hold the image before. At every frame of a play the canvas is read as the
// proof reads it (`canvasImage`), beside the image last submitted (`capture`):
// - `glass`: a world settled under a sun that casts the classic shadows the translucent object
//   shadows are drawn into (`translucentObjectShadows`), then a glass that asks its shadow
//   (`transparentShadow`) added in view: the first image that publishes the records of its shadow
//   finds no table for them and is dropped after it took the canvas's texture (`encodeVis.ts`), the
//   frames after it held on the device's answer for the table;
// - `split`: the lit facing world with a view placed at a corner of its canvas, drawn at every
//   frame from a camera that moves, the main view at every second one: in the frames it is not
//   drawn — as when it is held on its targets, or dropped before it composes — the placed view
//   takes the frame's texture first (`presentation.ts`, `keepInto`).
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { FakeCanvas } from '../../../bench/dawn/page/canvas.ts'
import { SUN } from '../../../bench/runner/lighting/lamps.ts'
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import type { EngineView } from '../../../packages/sdk-browser/src/session/engine/types.ts'
import type { PresentRect } from '../../../packages/sdk-browser/src/gpu/core/presentAt.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { canvasImage } from '../../kit/device/patternImage.ts'
import { latestMade, listenToWorldDevices } from '../../kit/device/worldErrors.ts'
import type { World } from '../world/appendProof.ts'
import { settleBy } from '../world/proofWorld.ts'
import { FACING, FIXED_EXPOSURE, openFacingWorld } from './facingWorld.ts'
import { TOP_QUALITY } from '../../kit/device/proofQuality.ts'

/** What a frame left on the canvas: its pixels lit — a channel of colour above zero; a canvas
 *  shown black has none — and those that differ from the image last submitted, both outside the
 *  placed view's rectangle where there is one. */
export type Shown = { lit: number; differ: number }
/** A frame of the glass play: what became of its image, and the answer it was held on (none). */
export type GlassFrame = Shown & { verdict: string | null; heldOn: string | null }
/** The glass play: whether the table was made before the glass joined; the frame it was made in,
 *  the image dropped on it, and the first after it held on its answer no more (-1, none); its
 *  frames. */
export type GlassPlay = { before: boolean; dropped: number; answered: number; frames: GlassFrame[] }
/** A frame of the split play: whether the main view was drawn in it. */
export type SplitFrame = Shown & { main: boolean }
/** The split play: whether the main view held before it, and its frames. */
export type SplitPlay = { held: boolean; frames: SplitFrame[] }

/** The glass world's canvas, CSS pixels, one image pixel each. */
const SIZE = { width: 192, height: 144 }
/** The answer the frames after the dropped image are held on (`DEVICE_ANSWERS`). */
export const TABLE_ANSWER = 'translucent object shadow table'
/** The table the device makes for the records of the glass's shadow, under its session's tag. */
const TABLE_LABEL = /^Trillion3D translucent object shadow packed table( ?@t3d:\d+)?$/
/** Frames the glass play lasts at most, and those it goes on for once none is held on the table. */
const GLASS_FRAMES = 240
const AFTER_ANSWER = 8
/** The corner of the facing world's canvas (192 × 144) the placed view is drawn over, canvas
 *  pixels from its top left: the stack's surfaces fill much of the rest. */
const CORNER: PresentRect = { x: 120, y: 12, width: 60, height: 45 }
/** Frames of the split play. */
const SPLIT_FRAMES = 8

/** What `canvas` — RGBA, the bottom row first, `width` wide — shows against `image`, outside
 *  `rect` (canvas pixels from the top left) where one is given (`Shown`). */
function tally(canvas: Uint8Array, image: Uint8Array, width: number, rect?: PresentRect): Shown {
  const height = canvas.length / 4 / width
  let lit = 0,
    differ = 0
  for (let pixel = 0; pixel < width * height; pixel++) {
    const x = pixel % width,
      top = height - 1 - Math.floor(pixel / width)
    const inRect =
      !!rect &&
      x >= rect.x &&
      x < rect.x + rect.width &&
      top >= rect.y &&
      top < rect.y + rect.height
    if (inRect) continue
    const at = pixel * 4
    if (canvas[at] + canvas[at + 1] + canvas[at + 2] > 0) lit++
    for (let c = 0; c < 4; c++)
      if (canvas[at + c] !== image[at + c]) {
        differ++
        break
      }
  }
  return { lit, differ }
}

/** What the session's canvas shows against the image it last submitted, outside `rect` where one
 *  is given (`tally`): the two read back together. */
async function read(
  session: { canvas: HTMLCanvasElement; capture(): Promise<Uint8Array> },
  rect?: PresentRect,
) {
  const [shown, submitted] = await Promise.all([canvasImage(session), session.capture()])
  return tally(shown, submitted, session.canvas.width, rect)
}

/** The glass world: a ground under a sun that casts classic shadows and an ambient light, over a
 *  blue background, at a fixed exposure, the translucent object shadows on; on a canvas of `SIZE`
 *  read back and handing its texture as a browser does. */
function glassWorld() {
  const fake = new FakeCanvas(document, SIZE, 1)
  // Before the engine configures it: a texture read back carries COPY_SRC from the start.
  fake.readable = true
  fake.freshTextureEachFrame = true
  const canvas = fake as unknown as HTMLCanvasElement
  document.body.append(canvas)
  const world = createWorld(canvas, {
    quality: TOP_QUALITY,
    interactive: false,
    pixelRatio: 1,
    temporalAntialiasing: false,
    renderScale: 1,
  })
  // The translucent object shadows are cast into the classic maps alone, read as the session opens;
  // the table the glass asks exists with them alone (`volumetricShadowsOn`).
  world.shadows = { shadowVirtualEnable: false, translucentObjectShadows: true }
  world.exposure = 1
  world.scene.background = math.color('#5b8fd0')
  const sun = light.directional({ intensity: 3, castShadow: true })
  sun.position.set(-3, 8, -2)
  const ground = object.mesh(
    geometry.plane(20, 20).rotateX(-HALF_PI),
    material.meshStandard({ color: 0xb8ae96 }),
  )
  world.scene.add(sun, light.ambient({ intensity: 0.6 }), ground)
  world.camera.position.set(0, 6, 9)
  world.camera.lookAt(0, 0, 0)
  world.camera.updateMatrixWorld(true)
  return { world, canvas }
}

/** `world` drawn, a frame an animation frame, until it holds (`settleBy`: a frame held within its
 *  bound of frames, none drawn while a program compiles): `null` once held; else why it was still
 *  drawing at the bound, as the engine records it (`world.diagnostic.why`) — its last image (its
 *  verdict, the reason it was drawn by, the work unsettled, the term, the causes), the main view's
 *  convergence, and the main view's images counted by each of those names. */
async function unheld(world: World) {
  const why = await world.diagnostic.why.open()
  try {
    await world.awaitPages()
    const device = () => (lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
    const held = await settleBy(device, () => {
      world.render()
      return lastFrameOf(world)
    })
    if (held) return null
    const seen = why.read()
    return { last: seen?.images.at(-1), progress: seen?.progress, counts: seen?.counts.main }
  } finally {
    why.close()
  }
}

/** A pane of blue glass, half opaque, that asks its shadow, standing in the sun in the middle of
 *  the view. */
function glassPane() {
  const pane = object.mesh(
    geometry.box(2, 2, 0.1),
    material.meshStandard({
      color: 0x5080c0,
      transparent: true,
      opacity: 0.5,
      transparentShadow: true,
    }),
  )
  pane.position.set(0, 1.2, 0)
  return pane
}

/** Frames drawn and read, one an animation frame, from the glass's joining until none is held on
 *  the table's answer and `AFTER_ANSWER` more (`GlassPlay`). */
async function glassPlay(world: World, tableMade: () => boolean) {
  const frames: GlassFrame[] = []
  let dropped = -1,
    answered = -1
  for (let at = 0; at < GLASS_FRAMES && (answered < 0 || at <= answered + AFTER_ANSWER); at++) {
    await animationFrame()
    world.render()
    const metrics = lastFrameOf(world)
    const heldOn = metrics?.heldOn ?? null
    frames.push({
      verdict: metrics?.frameVerdict ?? null,
      heldOn,
      ...(await read(sessionOf(world))),
    })
    if (dropped < 0) dropped = tableMade() ? at : -1
    else if (answered < 0 && heldOn !== TABLE_ANSWER) answered = at
  }
  return { dropped, answered, frames }
}

/** The glass case (`GlassPlay`), the errors its device raised beside. */
export async function glass() {
  const { errors, textures } = await listenToWorldDevices()
  const tableMade = () => latestMade(textures, (label) => TABLE_LABEL.test(label)) !== undefined
  const { world, canvas } = glassWorld()
  try {
    const drawing = await unheld(world)
    if (drawing) throw new Error(`the glass world never held: ${JSON.stringify(drawing)}`)
    const before = tableMade()
    world.scene.add(glassPane())
    return { before, ...(await glassPlay(world, tableMade)), errors }
  } catch (error) {
    return { error: error instanceof Error ? error.stack : String(error), errors }
  } finally {
    world.dispose()
    canvas.remove()
  }
}

type FacingWorld = Awaited<ReturnType<typeof openFacingWorld>>

/** The placed view `side` settled still beside the main view, then the frames of the split play,
 *  its camera moved at each, the main view drawn at every second one (`SplitPlay`). */
async function splitPlay(world: FacingWorld, side: EngineView) {
  const eye = world.camera.clone()
  const [x, y, z] = FACING.position,
    [atX, atY, atZ] = FACING.target
  const drawSide = (step: number) => {
    eye.position.set(x + 0.1 * step, y, z + 3)
    eye.lookAt(atX, atY, atZ)
    eye.updateMatrixWorld(true)
    side.render(eye, 0)
  }
  const held = await settleBy(world.gpuDevice, () => {
    const metrics = world.render(FACING)
    drawSide(0)
    // The view beside is still to be drawn for its light: the image held meanwhile is not the last.
    return metrics && { frameHeld: metrics.frameHeld && !metrics.besideAwaited }
  })
  const frames: SplitFrame[] = []
  for (let step = 1; step <= SPLIT_FRAMES; step++) {
    await animationFrame()
    const main = step % 2 === 0
    if (main) world.render(FACING)
    drawSide(step)
    frames.push({ main, ...(await read(world, CORNER)) })
  }
  return { held: held !== null, frames }
}

/** The split case (`SplitPlay`), the errors its device raised beside. */
export async function split() {
  const { errors } = await listenToWorldDevices()
  const world = await openFacingWorld('three-stack', FIXED_EXPOSURE)
  try {
    ;(world.canvas as unknown as FakeCanvas).freshTextureEachFrame = true
    world.addLight(SUN)
    const side = await world.engine.addView({
      rect: CORNER,
      renderScale: 1,
      temporalAntialiasing: false,
    })
    try {
      return { ...(await splitPlay(world, side)), errors }
    } finally {
      await side.release()
    }
  } catch (error) {
    return { error: error instanceof Error ? error.stack : String(error), errors }
  } finally {
    world.dispose()
  }
}
