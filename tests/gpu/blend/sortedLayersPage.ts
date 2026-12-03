// Page of the sorted layers proof: the real world runtime on Dawn, its translucent layers sorted per pixel (`sortedTranslucentPixels`). Three
// half-transparent panes, red, green and blue, cross at the middle of the view, each turned about the vertical by its own angle: left of
// the middle the red one is the nearest, then the green, then the blue; right of it the order is the reverse, so no one order of the
// panes is right on both sides — the blend in drawing order is wrong on one of them at least, the sort per pixel on neither. An opaque grey
// bar stands before their lower part: the sorted layers are tested against the opaque depth. A flat world — exposure one, no film curve,
// no effect — over black. Six worlds: the panes there from the open, sorted and, the run-time switch off, blended; the panes brought
// after the first image, the images read as the loop draws them; the same, waited for by `awaitPages`; the panes beside a second view
// of another size; the project switch off at the open, turned on then off at a still camera.
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { stageStorageGranted } from '../../../packages/sdk-browser/src/gpu/core/stageStorage.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { colorAt, HELD_WITHIN } from '../../kit/device/sceneImageProof.ts'
import { settleBy } from '../world/proofWorld.ts'

type World = ReturnType<typeof createWorld>
type Size = readonly [number, number]

/** The main canvas, and a second view's of another size. */
const MAIN: Size = [320, 240],
  SIDE: Size = [160, 90]
/** The panes' turn about the vertical, radians: the red one's, the green one none, the blue one the opposite. */
const TURN = 0.6
/** Where the image is read: world points on the green pane's plane, left and right of the middle, and on the bar before them. */
export const SAMPLES = {
  left: [-0.25, 0.2, 0],
  right: [0.25, 0.2, 0],
  bar: [0.25, -0.45, 0.4],
} as const
/** The panes' colours and opacity, and the bar's grey. */
export const PANES = { red: 0xff0000, green: 0x00ff00, blue: 0x0000ff, opacity: 0.5, bar: 0x808080 }
/** Nothing of the display chain that would move a flat colour. */
const FLAT = {
  exposure: 1,
  toneMapping: 'none',
  vignette: 0,
  bloom: { bloomQuality: 'off' },
  exposureSettings: { localExposureHighlightContrast: 1, localExposureShadowContrast: 1 },
}

const at = <T extends { position: { set(x: number, y: number, z: number): unknown } }>(
  node: T,
  [x, y, z]: readonly number[],
) => (node.position.set(x!, y!, z!), node)

/** A flat world over black, its layers sorted per pixel, the camera face-on, on a canvas of `size`; `settings` beside. */
async function openWorld(settings: object = {}, [width, height]: Size = MAIN) {
  const canvas = document.createElement('canvas')
  canvas.style.cssText = `width:${width}px;height:${height}px;display:block`
  document.body.append(canvas)
  const options = { interactive: false, pixelRatio: 1, renderScale: 1, temporalAntialiasing: false }
  const world = createWorld(canvas, {
    ...options,
    sortedTranslucentPixels: true,
    ...settings,
  } as Parameters<typeof createWorld>[1])
  const close = () => (world.dispose(), canvas.remove())
  await world.ready
  Object.assign(world, FLAT)
  world.scene.background = math.color('#000000')
  world.camera.position.set(0, 0, 3)
  world.camera.lookAt(0, 0, 0)
  world.camera.updateMatrixWorld(true)
  world.scene.add(
    at(object.mesh(geometry.plane(2, 0.4), material.meshBasic({ color: PANES.bar })), SAMPLES.bar),
  )
  return { world, close }
}

/** The three panes, crossed at the middle. */
function addPanes(world: World) {
  for (const [color, turn] of [
    [PANES.red, TURN],
    [PANES.green, 0],
    [PANES.blue, -TURN],
  ] as const) {
    const paint = material.meshBasic({
      color,
      transparent: true,
      opacity: PANES.opacity,
      side: 'double',
    })
    const pane = object.mesh(geometry.plane(1.2, 1.2), paint)
    pane.rotation.y = turn
    world.scene.add(pane)
  }
}

/** The device of the world's session, once a frame drew; none before. */
const deviceOf = (world: World) => () =>
  lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined

/** `world` drawn until it holds (`holds` frames held in a row, every view's when `views`), within the proofs' budget: whether it did. */
async function hold(world: World, holds = 2, views = false) {
  const held = await settleBy(
    deviceOf(world),
    () => {
      world.render()
      const metrics = lastFrameOf(world)
      const side = !views || metrics?.views?.[0]?.frameVerdict === 'still'
      return metrics && { frameHeld: !!metrics.frameHeld && side }
    },
    holds,
  )
  return held !== null
}

/** The image the world shows, and its colours at `SAMPLES`. */
async function imageOf(world: World) {
  const pixels = Uint8Array.from(await sessionOf(world).capture())
  const read = (point: readonly number[]) =>
    colorAt(pixels, world.camera, point[0]!, point[1]!, point[2]!, MAIN)
  return {
    pixels,
    samples: { left: read(SAMPLES.left), right: read(SAMPLES.right), bar: read(SAMPLES.bar) },
  }
}
type Image = Awaited<ReturnType<typeof imageOf>>

/** A world whose panes are there when it opens, held: its image, and the storage buffers its device binds a fragment stage. */
async function opened(settings: object = {}) {
  const { world, close } = await openWorld(settings)
  try {
    addPanes(world)
    await world.awaitPages()
    const held = await hold(world)
    const device = sessionOf(world).gpuDevice
    if (!device) throw new Error('the world drew no frame: its session holds no device')
    const binds = stageStorageGranted(device, 'fragment')
    return { held, binds, ...(await imageOf(world)) }
  } finally {
    close()
  }
}

/** What an image is, pixel for pixel: the name of the reference it is — the world's before the panes, the blended or the sorted one, the
 *  one opened without the project switch —, or none of them. */
function kindOf(image: Uint8Array, refs: Record<string, Uint8Array>) {
  for (const [kind, ref] of Object.entries(refs))
    if (compareImages(image, ref, { alpha: false }).differentPixels === 0) return kind
  return 'other'
}

/** The panes brought after the first image at a still camera, the images read as the loop draws them, each drawn one's kind
 *  (`kindOf`) and its colours, until the view holds; why each image after the panes was drawn (`world.diagnostic.why`). */
async function joined(refs: { blended: Uint8Array; sorted: Uint8Array }) {
  const { world, close } = await openWorld()
  try {
    const first = await hold(world)
    const before = (await imageOf(world)).pixels
    const why = await world.diagnostic.why.open()
    addPanes(world)
    const images: { kind: string; samples: Image['samples'] }[] = []
    let held = 0
    for (let frame = 0; frame < HELD_WITHIN && held < 2; frame++) {
      await animationFrame()
      world.render()
      held = lastFrameOf(world)?.frameHeld ? held + 1 : 0
      if (held) continue
      const { pixels, samples } = await imageOf(world)
      images.push({ kind: kindOf(pixels, { before, ...refs }), samples })
    }
    const drawn = (why.read()?.images ?? []).filter((image) => image.because !== null)
    why.close()
    const causes = drawn.map(({ because, causes }) => ({ because, causes }))
    return { first, rested: held >= 2, images, causes }
  } finally {
    close()
  }
}

/** The panes brought after the first image, then `world.awaitPages()`: the image it ends on, and its kind. */
async function awaited(refs: { blended: Uint8Array; sorted: Uint8Array }) {
  const { world, close } = await openWorld()
  try {
    const first = await hold(world)
    const before = (await imageOf(world)).pixels
    addPanes(world)
    await world.awaitPages()
    const { pixels, samples } = await imageOf(world)
    return { first, kind: kindOf(pixels, { before, ...refs }), samples }
  } finally {
    close()
  }
}

/** The panes there at the open, a second view of another size beside the main one (`world.addView`): whether both views rest, the
 *  main image's colours, and the images drawn for the sorted buffers meanwhile (`sortedBuffers`), every view's. */
async function twoViews() {
  const { world, close } = await openWorld()
  const canvas = document.createElement('canvas')
  canvas.style.cssText = `width:${SIDE[0]}px;height:${SIDE[1]}px;display:block`
  document.body.append(canvas)
  try {
    addPanes(world)
    await world.awaitPages()
    const why = await world.diagnostic.why.open()
    world.addView({
      canvas,
      camera: world.camera.clone(),
      renderScale: 1,
      temporalAntialiasing: false,
    })
    const rested = await hold(world, 2, true)
    const drawn = (why.read()?.images ?? []).filter(({ causes }) =>
      causes.includes('sortedBuffers'),
    )
    why.close()
    return { rested, samples: (await imageOf(world)).samples, sortedBuffers: drawn.length }
  } finally {
    close()
    canvas.remove()
  }
}

/** The frames a toggle of the project switch is read within: the programs built again for it compile on the device meanwhile. */
const TOGGLE_WITHIN = 1200

/** `sortedTranslucentPixels` written `on` at a still camera, the images read as the loop draws them until the view rests — on, once the sorted
 *  image showed —, each drawn one's kind (`kindOf`). */
async function afterWrite(world: World, refs: Record<string, Uint8Array>, on: boolean) {
  world.orderIndependentTranslucency = { sortedTranslucentPixels: on }
  const images: string[] = []
  let held = 0
  for (let frame = 0; frame < TOGGLE_WITHIN; frame++) {
    await animationFrame()
    world.render()
    held = lastFrameOf(world)?.frameHeld ? held + 1 : 0
    if (!held) images.push(kindOf((await imageOf(world)).pixels, refs))
    else if (held >= 2 && images.length > 0 && (!on || images.at(-1) === 'sorted'))
      return { images, rested: true }
  }
  return { images, rested: false }
}

/** The panes there at the open, the project switch off (`plain`, the image opened so); then the switch turned on at a still camera, then
 *  off, the images read as the loop draws them, each time until the view rests (`afterWrite`); the image `awaitPages` ends on once it is
 *  off, and once it is turned on again. */
async function toggled(refs: { blended: Uint8Array; sorted: Uint8Array }) {
  const { world, close } = await openWorld({ sortedTranslucentPixels: false })
  try {
    addPanes(world)
    await world.awaitPages()
    const first = await hold(world)
    const plain = (await imageOf(world)).pixels
    const kinds = { plain, ...refs }
    const on = await afterWrite(world, kinds, true)
    const off = await afterWrite(world, kinds, false)
    await world.awaitPages()
    const offAwaited = kindOf((await imageOf(world)).pixels, kinds)
    world.orderIndependentTranslucency = { sortedTranslucentPixels: true }
    await world.awaitPages()
    const { pixels, samples } = await imageOf(world)
    return {
      first,
      plainIsBlended: kindOf(plain, refs) === 'blended',
      on,
      off,
      offAwaited,
      onAwaited: { kind: kindOf(pixels, kinds), samples },
    }
  } finally {
    close()
  }
}

/** The six worlds, one after the other; `unavailable` where the device binds too few storage buffers for the sorting. */
export async function run() {
  const errors: string[] = []
  try {
    const sorted = await opened()
    // The collecting stage binds two buffers past the eight every stage is given (`grantsOit`).
    if (sorted.binds < 10)
      return {
        unavailable: `the device binds ${sorted.binds} storage buffers a fragment stage`,
        errors,
      }
    const blended = await opened({ sortedTranslucentPixelsEnabled: false })
    const refs = { blended: blended.pixels, sorted: sorted.pixels }
    return {
      errors,
      reading: {
        sorted: { held: sorted.held, samples: sorted.samples },
        blended: { held: blended.held, samples: blended.samples },
        joined: await joined(refs),
        awaited: await awaited(refs),
        twoViews: await twoViews(),
        toggled: await toggled(refs),
      },
    }
  } catch (error) {
    return { error: error instanceof Error ? error.stack : String(error), errors }
  }
}
