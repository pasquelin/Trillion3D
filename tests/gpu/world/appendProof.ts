// What the append-in-place proofs share: a world opened on the proofs' canvas and lights, the image
// it draws, and the comparison of a world a source joins while it runs with a world opened on all of
// its sources at once.
import { meanShift, windowShifts } from '../../kit/device/imageShift.ts'
import { referenceDiff } from '../../../bench/runner/references/imageDiff.ts'
import { createHash } from 'node:crypto'
import { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import type { Object3D } from '../../../packages/sdk-core/src/world/object/object3d.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { math } from '../../../packages/sdk-core/src/world/math/index.ts'
import { proofWorld, settleBy, type WorldSettings } from './proofWorld.ts'
import { pipelinesSettled } from '../../../packages/sdk-browser/src/lighting/deferred/compileLedger.ts'
import { flat } from '../frame/referenceWorld.ts'

export type World = ReturnType<typeof createWorld>

/** `count` meshes of `shape` worn with `paint`, along x at depth `z`: the meshes. */
export function row(
  world: World,
  shape: Parameters<typeof object.mesh>[0],
  paint: Parameters<typeof object.mesh>[1],
  z: number,
  count = 3,
) {
  return Array.from({ length: count }, (_, i) => {
    const mesh = object.mesh(shape, paint)
    mesh.position.set((i - (count - 1) / 2) * 1.6, 0.6, z)
    world.scene.add(mesh)
    return mesh
  })
}

/** The still meshes the proofs' worlds draw: a ball, worn rough red. */
export const ball = geometry.sphere(0.6, 16, 12)
export const paint = material.meshStandard({ color: 0xb04a3a, roughness: 0.7 })

/** What a world draws before a case adds to it: a row of balls at the front, then `contents`. */
export const held =
  (...contents: Array<(world: World) => void>) =>
  (world: World) => {
    row(world, ball, paint, 2)
    for (const content of contents) content(world)
  }

/** The model of `url` loaded in `world`, at `(x, y, z)` and scaled by `scale`. */
export async function placed(world: World, url: string, x: number, z: number, scale = 0.15, y = 0) {
  const model = await world.scene.load(url)
  model.position.set(x, y, z)
  model.scale.setScalar(scale)
  return model
}

/** Where an object stands: its position, its turn, its scale, the same on each axis or not. */
export type Pose = {
  position: [number, number, number]
  rotation: [number, number, number]
  scale: number | [number, number, number]
}

/** Writes `p` on `node`. */
export function pose(node: Pick<Object3D, 'position' | 'rotation' | 'scale'>, p: Pose) {
  node.position.set(...p.position)
  node.rotation.set(...p.rotation)
  if (typeof p.scale === 'number') node.scale.setScalar(p.scale)
  else node.scale.set(...p.scale)
}

/** Where a proof's camera stands and what it looks at: above and before the origin by default. */
export type Look = { readonly eye: readonly number[]; readonly at: readonly number[] }
const LOOK_DOWN: Look = { eye: [0, 6, 9], at: [0, 0, 0] }

/** The image `world` holds, seen from `look`, as the digest of its pixels: an image cut off before
 *  the engine held it depends on when the view's last change fell, so a world that never holds fails. */
export async function frame(world: World, look = LOOK_DOWN) {
  await world.awaitPages()
  world.camera.position.set(look.eye[0]!, look.eye[1]!, look.eye[2]!)
  world.camera.lookAt(look.at[0]!, look.at[1]!, look.at[2]!)
  world.camera.updateMatrixWorld(true)
  // The session opens on the first frames: its device is read once a frame has been drawn.
  const device = () => (lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
  const held = await settleBy(device, () => {
    world.render()
    return lastFrameOf(world)
  })
  if (!held)
    throw new Error(`the world was never held, drawn for ${lastFrameOf(world)?.drawnBecause}`)
  const pixels = await sessionOf(world).capture()
  return createHash('sha256').update(pixels).digest('hex')
}

/** A world on the proofs' canvas and lights (none where not `lit`), at an exposure of one: the subject is the session a
 *  source joins, not the meter — an automatic exposure settles within 1/256 of a stop of the image's
 *  mean, so two worlds that reach the same mean from two sides keep exposures a hair apart and every
 *  pixel one or two steps apart. `settings` beside, over the proofs' own. */
export function open(lit = true, settings: WorldSettings = {}) {
  // A fixed time step: the world lives a sixtieth of a second a frame, whatever the wall clock.
  const { world, close } = proofWorld({ fixedTimeStep: 1000 / 60, ...settings })
  world.exposure = 1
  if (lit)
    world.scene.add(
      light.ambient({ intensity: 0.6 }),
      light.directional({ intensity: 2, position: [4, 9, 6] }),
    )
  return { world, close }
}

/** The image `world` holds once a change made to it has appeared, seen from `look` — drawn until it
 *  differs from `before` and stops changing: the roots join the cut between two images, several
 *  sources one after the other. */
export async function changed(world: World, before: string, look = LOOK_DOWN) {
  let after = await frame(world, look),
    stable = 0
  for (let wait = 0; wait < 150 && (after === before || stable < 6); wait++) {
    await new Promise((resolve) => setTimeout(resolve, 20))
    const next = await frame(world, look)
    stable = next === after ? stable + 1 : 0
    after = next
  }
  return after
}

/** `world` drawn until the compiles its device was asked landed and its image settled, seen from
 *  `look`: no change is waited for after them, the image told being the settled one already. */
export async function settled(world: World, device: GPUDevice, image: string, look: Look) {
  await changed(world, image, look)
  for (let landing = pipelinesSettled(device); landing; landing = pipelinesSettled(device))
    await landing
  return changed(world, '', look)
}

/** A lit world's settings that hold its image as the shadow proofs' do: its sequences frozen, its
 *  exposure fixed, no occlusion, reflection nor bounce gathering over the frames. */
export const HELD_LIGHT = {
  freezeTemporalSequences: true,
  exposureMethod: 'manual',
  exposureApplyPhysicalCamera: false,
  ambientOcclusionIntensity: 0,
  reflectionQuality: 'off',
} as Parameters<typeof flatWorld>[1]

/** A world on a 320 × 240 canvas of its own whose image is read as it is drawn, over `background`:
 *  no temporal pass, at a scale of one, and nothing of the display chain that would change a flat
 *  colour — exposure of one, no film curve, vignette, local exposure nor bloom —, set once `ready`
 *  resolves, which the caller awaits in the `try` whose `finally` disposes of the world and removes
 *  the canvas. `settings` are the world's besides, `size` the canvas's where it is another. */
export function flatWorld(
  background: string,
  settings: WorldSettings = {},
  size?: readonly [number, number],
) {
  const { world, canvas } = proofWorld(settings, size)
  const ready = world.ready.then(() => {
    flat(world)
    world.scene.background = math.color(background)
  })
  return { world, canvas, ready }
}

/** What a case adds to a world: meshes at once, models once they are loaded. */
type Content = (world: World) => void | Promise<void>

/** An image a world held: its pixels and its size (`imageOf`). */
export type Image = Awaited<ReturnType<typeof imageOf>>

/** The image `world` holds now: its pixels and its size. */
export async function imageOf(world: World) {
  const body = new Uint8Array(await sessionOf(world).capture()),
    { width: w, height: h } = world.canvas
  if (body.length !== w * h * 4)
    throw new Error(`a capture of ${body.length} bytes for a canvas of ${w}×${h}`)
  return { body: Buffer.from(body), w, h }
}

/** What a proof does to a flat world, step by step (`imagesAfter`). */
export type Steps = readonly ((world: World) => void)[]

/** `steps` given in turn to a flat world over black (`flatWorld`) at `exposure`, seen from `look`:
 *  the image it holds once each has appeared. */
export async function imagesAfter(steps: Steps, look: Look, exposure: number) {
  const { world, canvas, ready } = flatWorld('#000000')
  try {
    await ready
    world.exposure = exposure
    const images: Image[] = []
    let digest = ''
    for (const step of steps) {
      step(world)
      digest = await changed(world, digest, look)
      images.push(await imageOf(world))
    }
    return images
  } finally {
    world.dispose()
    canvas.remove()
  }
}

/** How far image `grown` lies from `opened`, its reference: the house measures (`referenceDiff`:
 *  the pixels apart, the largest, mean and 99.9th-percentile channel errors, the mean LDR-FLIP), the
 *  mean shift of each channel and the largest shift and error of a window (`imageShift.ts`): what
 *  `appendCases` bounds. */
export const apartOfImages = (grown: Image, opened: Image) => ({
  diff: referenceDiff({ name: 'the fresh open', capture: opened }, grown),
  shift: meanShift(grown.body, opened.body),
  window: windowShifts(grown.body, opened.body, grown.w),
})

/** How far the image `grown` holds lies from the one `opened` holds (`apartOfImages`). */
export const apartOf = async (grown: World, opened: World) =>
  apartOfImages(await imageOf(grown), await imageOf(opened))

/** A world opened on `held`, then `added` joining it while it runs, against a world opened on
 *  both — their models loaded in one burst, one session opened on them all —: the images, how far
 *  apart the two settled images lie (`apartOfImages`), how far from the fresh open's the first lay
 *  before `added` joined it (`gone`: what a source that joined and drew nothing would give), and the
 *  sessions the first was opened with, before and after. The two worlds live different numbers of frames, so different times: their scenes hold
 *  nothing that moves with time — no clip, no material driven by time, waves whose clock stands (no
 *  physics water sets it), the exposure fixed —: what they draw is one image whatever its time. */
export async function joined(
  held: Content,
  added: Content,
  /** Hears the two settled images, the joined world's and the fresh open's. */
  seen?: (grown: Image, opened: Image) => void,
) {
  const grown = open()
  try {
    await grown.world.ready
    await held(grown.world)
    // Settled as the images it is held against are.
    const before = await changed(grown.world, ''),
      bare = await imageOf(grown.world)
    const sessions = grown.world.diagnostic.sessions
    await added(grown.world)
    const after = await changed(grown.world, before)
    const reference = open()
    try {
      await reference.world.ready
      await Promise.all([held(reference.world), added(reference.world)])
      await changed(reference.world, '')
      const images = [await imageOf(grown.world), await imageOf(reference.world)] as const
      seen?.(...images)
      const apart = apartOfImages(...images)
      return {
        before,
        after,
        apart,
        gone: apartOfImages(bare, images[1]),
        sessions: [sessions, grown.world.diagnostic.sessions],
        clusters: [lastFrameOf(grown.world)?.clusters, lastFrameOf(reference.world)?.clusters],
      }
    } finally {
      reference.close()
    }
  } finally {
    grown.close()
  }
}
