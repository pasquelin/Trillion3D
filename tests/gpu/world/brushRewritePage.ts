// Page of the brush-rewrite proof (`brush-rewrite.gpu.ts`): a terrain chunk the host rewrites while
// its world runs — declared dynamic as it joins, declared dynamic once drawn, or left static and
// cut again —, each frame of the stroke drawn as it comes, then the settled image against a world
// opened on the chunk as the stroke left it, drawn the same way. A generated scene.
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { Box3 } from '../../../packages/sdk-core/src/world/math/box3.ts'
import { Vector3 } from '../../../packages/sdk-core/src/world/math/vector3.ts'
import type { Mesh } from '../../../packages/sdk-core/src/world/object/mesh.ts'
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import { maxOf } from '../../../packages/math/src/sequence/lists.ts'
import {
  drawnFromIn,
  lastFrameOf,
  sessionOf,
} from '../../../packages/sdk-browser/src/session/world/session.ts'
import { compiledFrame } from '../../kit/device/frame.ts'
import { handedToLevels } from './handOverJudge.ts'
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
export function redOf({ body, w, h }: Image) {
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

export function floor(world: World) {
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
 *  it once the world holds an image (`then`), the frames a dab is made at (`dabs`), whether a
 *  fresh world draws it as a dynamic geometry (`dynamic`), and the frame past which the play waits
 *  for its last cut, with its levels, to draw it (`refinedAfter`). */
type Stroke = {
  before: boolean
  then: (world: World, shape: Shape | undefined) => Shape
  dabs: (frame: number) => number | undefined
  dynamic: boolean
  refinedAfter?: number
}

/** The frames of a stroke; past them a play waits on hand-overs alone. */
const STROKE = 24
/** Frames a play draws past the last hand-over it waits on; it draws at least as many. */
export const PLAY_AFTER = 12
/** Frames past which a play stops whatever it waits on: its asserts then say it proved nothing. */
const PLAY_MOST = 240

/** The row `world` draws `mesh` from (`Scene._link.seat`,
 *  `packages/sdk-browser/src/session/world/seats.ts`). */
const seatOf = (world: World, mesh: Mesh) => world.scene._link?.seat?.(mesh) ?? null
type SeatRead = ReturnType<typeof seatOf>
const sameSeat = (a: SeatRead, b: SeatRead) => a?.batch === b?.batch && a?.row === b?.row

/** What a resource holds of its cut: the groups its coarser levels replace their pages with. */
type Leveled = { runtime?: { primitive?: { structure?: { groups: readonly unknown[] } } } }

/** Whether `world` draws `mesh` from a resource cut with its coarser levels: a static mesh made in
 *  code is cut once so (`session/world/cutContent.ts`, `refinable`). */
export const onLevels = (world: object, mesh: Mesh) =>
  !!(drawnFromIn(world, mesh) as Leveled | undefined)?.runtime?.primitive?.structure?.groups.length

/** The frames at which each of `meshes` was handed over to another row — the row it drew from left
 *  for a new one —, those at which that row was cut with its geometry's levels, and whether each is
 *  drawn from the row it held as the play ended (`ended`). */
function handOversOf(world: World, meshes: readonly Mesh[]) {
  const seats = meshes.map(() => null as SeatRead),
    at = meshes.map(() => [] as number[]),
    refinedAt = meshes.map(() => [] as number[])
  const note = (frame: number) =>
    meshes.forEach((mesh, k) => {
      const seat = seatOf(world, mesh)
      if (seats[k] && !sameSeat(seat, seats[k])) {
        at[k].push(frame)
        if (onLevels(world, mesh)) refinedAt[k].push(frame)
      }
      seats[k] = seat
    })
  const ended = () => meshes.map((mesh, k) => sameSeat(seatOf(world, mesh), seats[k]))
  return { at, refinedAt, note, ended }
}

/** Frames drawn as they come, the camera still, `step` run before each: `least` of them at least,
 *  and, where `done` waits on hand-overs, until it holds and `PLAY_AFTER` more were drawn past the
 *  last. Each frame's red pixels, the frames each of `meshes` was handed over at and those it was
 *  handed to a row cut with its levels at, and what tells, once the world settled, whether each is drawn
 *  from the row it ended the play on. */
export async function play(
  world: World,
  meshes: readonly Mesh[],
  { least, step, done }: { least: number; step: (frame: number) => void; done?: Done },
) {
  const reds: number[] = [],
    seats = handOversOf(world, meshes)
  for (let at = 0; at < PLAY_MOST; at++) {
    step(at)
    reds.push(await drawn(world))
    seats.note(at)
    const after = at - Math.max(-1, maxOf(seats.at.flat()))
    if (at + 1 >= least && (!done || (done(seats.at, seats.refinedAt) && after >= PLAY_AFTER)))
      break
  }
  return { reds, handOvers: seats.at, refinedAt: seats.refinedAt, ended: seats.ended }
}

/** Whether the hand-overs each mesh of a play had, frame by frame, and those to a row cut with its levels,
 *  are those it waits on. */
type Done = (handOvers: number[][], refinedAt: number[][]) => boolean

/** The red pixels of each frame of the stroke and of the frames that wait on its hand-overs, the
 *  frames the chunk was handed over at and those it was handed to a row cut with its levels at, whether
 *  the settled world draws it from the row it ended the play on, the sessions opened, and how far
 *  the settled image lies from a fresh open's. */
async function stroke({ before, then, dabs, dynamic, refinedAfter }: Stroke) {
  const { world, close } = open()
  try {
    await world.ready
    floor(world)
    const held = before ? chunk(world, false) : undefined
    const digest = await frame(world)
    const shape = then(world, held)
    const mesh = world.scene.children.at(-1) as Mesh
    const { reds, handOvers, refinedAt, ended } = await play(world, [mesh], {
      least: STROKE,
      step: (at) => {
        const step = at < STROKE ? dabs(at) : undefined
        if (step !== undefined) dab(shape, step)
      },
      // Its last cut, with its levels, draws it: handed over to it past the last dab.
      done:
        refinedAfter === undefined
          ? undefined
          : ([at], [levels]) =>
              (at.at(-1) ?? -1) > refinedAfter &&
              handedToLevels({ handOvers: at, refinedAt: levels }),
    })
    await changed(world, digest)
    const [endedOn] = ended()
    const settled = await imageOf(world)
    const sessions = world.diagnostic.sessions
    const apart = apartOfImages(settled, await opened(shape, dynamic))
    return {
      ...{ reds, handOvers: handOvers[0], refinedAt: refinedAt[0], ended: endedOn },
      ...{ refinedAfter, sessions, apart },
    }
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

/** The frame of a recut stroke's last dab. */
const RECUT_LAST = 21

/** Left static and cut again at every third frame's dab, the last at frame 21; then played until
 *  its last cut, with its levels, draws it — the newest row that draws taken (`seats.ts`,
 *  `handOver`). */
export const runRecut = () =>
  stroke({
    ...{ before: true, then: (_: World, shape: Shape | undefined) => shape! },
    dabs: (frame) => (frame % 3 ? undefined : frame),
    dynamic: false,
    refinedAfter: RECUT_LAST,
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
