// Page of the brush-rewrite proof (`brush-rewrite.gpu.ts`): a terrain chunk the host rewrites while
// its world runs — declared dynamic as it joins, declared dynamic once drawn, or left static and
// cut again —, each frame of the stroke drawn as it comes, then the settled image against a world
// opened on the chunk as the stroke left it, drawn the same way. A generated scene.
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { Box3 } from '../../../packages/sdk-core/src/world/math/box3.ts'
import { Vector3 } from '../../../packages/sdk-core/src/world/math/vector3.ts'
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { compiledFrame } from '../../kit/device/frame.ts'
import {
  apartOfImages,
  changed,
  frame,
  imageOf,
  open,
  type Image,
  type World,
} from './appendProof.ts'

const PAINT = material.meshStandard({ color: 0xd02020, roughness: 0.8 })
const FLOOR = material.meshStandard({ color: 0x8090a0, roughness: 0.9 })

type Shape = ReturnType<typeof geometry.plane>

/** The chunk's pixels: red over the grey-blue floor. */
function redOf({ body, w, h }: Image) {
  let red = 0
  for (let at = 0; at < w * h * 4; at += 4)
    if (body[at] > 60 && body[at] > 2 * body[at + 1] && body[at] > 2 * body[at + 2]) red++
  return red
}

/** Declares `shape` dynamic, its heights bounded by [-1, 1] (local z: the chunk lies in x, y). */
function declare(shape: Shape) {
  shape.usage = 'dynamic'
  shape.maxBounds = new Box3(new Vector3(-2, -2, -1), new Vector3(2, 2, 1))
  return shape
}

/** A flat chunk 4 m a side, of 32 × 32 cells, lying 0.2 m over a floor 12 m a side. */
function chunk(world: World, dynamic: boolean) {
  const shape = geometry.plane(4, 4, 32, 32)
  const mesh = object.mesh(dynamic ? declare(shape) : shape, PAINT)
  mesh.quaternion.setFromAxisAngle({ x: 1, y: 0, z: 0 }, -HALF_PI)
  mesh.position.set(0, 0.2, 0)
  world.scene.add(mesh)
  return shape
}

function floor(world: World) {
  const mesh = object.mesh(geometry.box(12, 0.2, 12), FLOOR)
  mesh.position.set(0, -0.1, 0)
  world.scene.add(mesh)
}

/** The brush's dab at step `step` of a stroke: a bump 0.8 m high raised around a point moving
 *  along x, the heights it reaches kept. */
function dab(shape: Shape, step: number) {
  const { position } = shape.attributes
  const x = -1.5 + step * 0.1
  for (let v = 0; v < position.count; v++) {
    const d2 = (position.getX(v) - x) ** 2 + position.getY(v) ** 2
    if (d2 < 0.36) position.setZ(v, Math.max(position.getZ(v), 0.8 * (1 - d2 / 0.36)))
  }
  position.needsUpdate = true
}

/** One frame drawn as it comes, no wait for the pages: its red pixels. */
async function drawn(world: World) {
  await compiledFrame(lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
  world.render()
  return redOf(await imageOf(world))
}

/** The settled image of a world opened on `shape` as it is, drawn `dynamic` or not. */
async function opened(shape: Shape, dynamic: boolean) {
  const { world, close } = open()
  try {
    await world.ready
    floor(world)
    chunk(world, dynamic).attributes.position.array.set(shape.attributes.position.array)
    await changed(world, '')
    return await imageOf(world)
  } finally {
    close()
  }
}

/** How the chunk joins and is stroked: drawn before the stroke or not (`before`), what is done to
 *  it once the world holds an image (`then`), the frames a dab is made at (`dabs`), and whether a
 *  fresh world draws it as a dynamic geometry (`dynamic`). */
type Stroke = {
  before: boolean
  then: (world: World, shape: Shape | undefined) => Shape
  dabs: (frame: number) => number | undefined
  dynamic: boolean
}

/** The red pixels of each frame of the stroke, the sessions opened, and how far the settled image
 *  lies from a fresh open's. */
async function stroke({ before, then, dabs, dynamic }: Stroke) {
  const { world, close } = open()
  try {
    await world.ready
    floor(world)
    const held = before ? chunk(world, false) : undefined
    const digest = await frame(world)
    const shape = then(world, held)
    const reds: number[] = []
    for (let at = 0; at < 24; at++) {
      const step = dabs(at)
      if (step !== undefined) dab(shape, step)
      reds.push(await drawn(world))
    }
    await changed(world, digest)
    const settled = await imageOf(world)
    const sessions = world.diagnostic.sessions
    return { reds, sessions, apart: apartOfImages(settled, await opened(shape, dynamic)) }
  } finally {
    close()
  }
}

const everyFrame = (frame: number) => frame

/** Declared dynamic as it joins the running world, then stroked a dab a frame. */
export const runJoined = () =>
  stroke({ before: false, then: (world) => chunk(world, true), dabs: everyFrame, dynamic: true })

/** Drawn static, declared dynamic, then stroked a dab a frame. */
export const runBecomes = () =>
  stroke({ before: true, then: (_, shape) => declare(shape!), dabs: everyFrame, dynamic: true })

/** Left static and cut again at every third frame's dab. */
export const runRecut = () =>
  stroke({
    ...{ before: true, then: (_: World, shape: Shape | undefined) => shape! },
    dabs: (frame) => (frame % 3 ? undefined : frame),
    dynamic: false,
  })

/** Declared dynamic as it joins, then edited once, `at` frames later — while its resource is cut,
 *  or while the session joins it —, never again. */
export async function runEditedOnce() {
  const cases = []
  for (const at of [1, 2, 3])
    cases.push({
      at,
      ...(await stroke({
        ...{ before: false, then: (world: World) => chunk(world, true) },
        dabs: (frame) => (frame === at ? 10 : undefined),
        dynamic: true,
      })),
    })
  return { cases }
}

/** A static chunk cut again `recuts` times, each settled: the pages the session holds resident
 *  after each (`FrameMetrics.residentPages`), and its red pixels, the chunk drawn whole each time. */
export async function runRecutsHeld(recuts = 10) {
  const { world, close } = open()
  try {
    await world.ready
    floor(world)
    const shape = chunk(world, false)
    let digest = await frame(world)
    const resident: number[] = [],
      reds: number[] = []
    for (let recut = 0; recut < recuts; recut++) {
      dab(shape, recut * 2)
      digest = await changed(world, digest)
      resident.push(lastFrameOf(world)?.residentPages ?? -1)
      reds.push(redOf(await imageOf(world)))
    }
    return { resident, reds, sessions: world.diagnostic.sessions }
  } finally {
    close()
  }
}
