// What the proofs of the cells a world merges share (`remergeProbe.test.ts`, `remergePool.test.ts`,
// `remergeCopy.test.ts`, `lampSwitch.test.ts`): a world on the engine's own session over the mock
// device (`engineWorld`), its clock moved `STEP_MS` by each frame led, whose meshes stand in one cell
// per group (`cells.ts`), merged there once quiet (`stepping.ts`). A cycle of `remergingCell` moves
// the last of its six meshes — one geometry, one material — a hair and back: each move undoes the
// cell and merges it again, its triangles in the merged mesh no longer the mesh's. `lampCells`
// stands heads of two lenses, a red and a green one, one lit and the other hidden, the even heads lit
// red: a switch hides the one and shows the other, what a city page does to a signal. Each merge is
// a resource that joins the session (`../../../placement/append/webgpuAppend.ts`, `joinCatalogued`),
// the one it replaced let go. What the geometry pool made and holds is read off the mock device by
// label; a join is a run of records the catalogue takes (`growCatalogue`); the merged meshes the
// session draws by their resource's key (`assembly:n`, the n-th merge begun) and whether one is
// drawn; a placement gives way to one while its row names the group above its root (`rootParent`).
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import type { Batch } from '../batches.ts'
import { BACKEND } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { ROOT_PARENT_STRIDE } from '../../../placement/rows/rows.ts'
import { webgpuPagesEngine } from '../../../frame/backend/pages.ts'
import {
  createWebgpuPagesRuntime,
  type WebgpuPagesRuntime,
} from '../../../frame/backend/runtime.ts'
import { engineWorld } from '../engineWorld.fixture.ts'

/** A display frame's span, and the milliseconds each frame moves the world's clock. */
const FRAME_MS = 16
const STEP_MS = 100
/** The meshes of the cell, and the heads of two lenses. */
const MEMBERS = 6
export const HEADS = 12
/** The frames a wait gives what it waits for, and those a settled world draws with nothing new. */
const MOST_FRAMES = 300
const QUIET_FRAMES = 10
/** The labels of the geometry pool's buffer (`createPageBuffer`) and of its probe (`poolGrants.ts`). */
const CACHE = 'Trillion3D geometry page cache'
const PROBE = 'Trillion3D pool probe'

type Made = { label?: string; size: number }
type World = ReturnType<typeof engineWorld>

const pause = (ms: number) => new Promise((settle) => setTimeout(settle, ms))

/** `world`'s device answering its scopes two display frames after it is asked, as a loaded
 *  browser's GPU process does: what waits on one outlasts the gap between two frames. */
function answeringLate({ gpu }: World) {
  const device = gpu.device as { popErrorScope: () => Promise<GPUError | null> }
  const pop = device.popErrorScope.bind(device)
  device.popErrorScope = () => {
    const answer = pop()
    return pause(2 * FRAME_MS).then(() => answer)
  }
}

/** The joins the catalogue of `rt` takes from now on: each one pushes the records of its source in
 *  one run (`growCatalogue`), told from the run before by that source — two joins that landed in
 *  one frame, the two cells' merged meshes, push theirs in one task, in turn. */
function joinsOf(rt: WebgpuPagesRuntime) {
  const seen = { joins: 0 },
    records = rt.setup.allPages,
    push = records.push.bind(records)
  let last: unknown = null
  records.push = (...pages) => {
    for (const { drawSource } of pages) {
      if (drawSource !== last) seen.joins++
      last = drawSource
    }
    return push(...pages)
  }
  return seen
}

/** The cell's meshes, side by side, one geometry and one material. */
function placeMembers(world: World) {
  const shape = geometry.box(0.4, 0.4, 0.4),
    paint = material.meshStandard({ color: '#8a8f99' })
  return Array.from({ length: MEMBERS }, (_, k) => {
    const mesh = object.mesh(shape, paint)
    mesh.position.set(0.5 * k, 0, 0)
    world.scene.add(mesh)
    return mesh
  })
}

/** `HEADS` heads side by side, each a red lens and a green one above it, one geometry, a material
 *  each: the even heads lit red, the odd ones green, the other lens hidden. */
function placeLamps(world: World) {
  const shape = geometry.box(0.2, 0.2, 0.2)
  const paints = [
    material.meshStandard({ color: '#d02018' }),
    material.meshStandard({ color: '#18c040' }),
  ]
  return Array.from({ length: HEADS }, (_, k) =>
    paints.map((paint, lit) => {
      const lens = object.mesh(shape, paint)
      lens.position.set(0.5 * k, 0.25 * lit, 0)
      lens.visible = k % 2 === lit
      world.scene.add(lens)
      return lens
    }),
  )
}

/** The world of `place`'s meshes, `cells` of them merged, drawn and settled, seen from `eye` towards
 *  `target`; `late`: its device answers its scopes late (`answeringLate`). */
async function cellsWorld<M>(
  t: TestContext,
  place: (world: World) => M,
  shown: (placed: M) => Mesh[],
  view: { eye: readonly number[]; target: readonly number[]; cells: number; late: boolean },
) {
  const clock = new Float64Array(1)
  const camera = new Camera('perspective')
  camera.position.set(view.eye[0], view.eye[1], view.eye[2])
  camera.lookAt(view.target[0], view.target[1], view.target[2])
  const kept: { rt?: WebgpuPagesRuntime } = {}
  const world = engineWorld(t, undefined, BACKEND, {
    clock,
    camera,
    given: {
      engine: (context) =>
        webgpuPagesEngine(context, (kept.rt = createWebgpuPagesRuntime(context))),
    },
  })
  assert.ok(await world.runtime.drawable(), 'a session runs')
  const rt = kept.rt!,
    seen = joinsOf(rt),
    placed = place(world)
  const cell = cellFrames(world, rt, clock, seen)
  await cell.until(() => shown(placed).every(world.draws), 'the meshes shown draw')
  if (view.late) answeringLate(world)
  await cell.merged('the cells merged first', view.cells)
  return { ...cell, world, rt, placed, camera }
}

/** The world of a cell of six meshes merged, drawn and settled; `late`: its device answers its
 *  scopes late (`answeringLate`). */
export async function remergingCell(t: TestContext, late = false) {
  const view = { eye: [1.25, 1, 4], target: [1.25, 0, 0], cells: 1, late }
  const cell = await cellsWorld(t, placeMembers, (meshes) => meshes, view)
  return { ...cell, meshes: cell.placed, cycle: () => cycle(cell, cell.placed[MEMBERS - 1]) }
}

/** The world of `HEADS` heads, the even heads' red lenses lit and merged in one cell, the odd
 *  heads' green ones in another, drawn and settled. `switchHead` swaps a head's lit lens and leads
 *  one frame. */
export async function lampCells(t: TestContext) {
  const view = { eye: [2.75, 1, 7], target: [2.75, 0.1, 0], cells: 2, late: false }
  const lit = (heads: Mesh[][]) => heads.map((lenses) => lenses.find((lens) => lens.visible)!)
  const cell = await cellsWorld(t, placeLamps, lit, view)
  const switchHead = async (k: number) => {
    for (const lens of cell.placed[k]) lens.visible = !lens.visible
    await cell.frame()
  }
  return { ...cell, heads: cell.placed, switchHead }
}

type Cell = ReturnType<typeof cellFrames>

/** One cycle: `mesh` moved a hair, its cell merged again; moved back, merged again. */
async function cycle(cell: Cell, mesh: Mesh) {
  const x = mesh.position.x
  mesh.position.x = x - 0.01
  await cell.merged('the cell merged again, the mesh moved')
  mesh.position.x = x
  await cell.merged('the cell merged again, the mesh moved back')
}

/** The frames led over `world`, its `clock` moved by each, and what they read of its pool. */
function cellFrames(
  world: World,
  rt: WebgpuPagesRuntime,
  clock: Float64Array,
  seen: { joins: number },
) {
  const { gpu } = world
  const made = (label: string) => (gpu.buffers as Made[]).filter((one) => one.label === label)
  const alive = (label: string) =>
    made(label).filter((one) => !gpu.destroyed.includes(one as never))
  /** The most probes alive once a frame was drawn: a probe a join made, not yet let go. */
  let probesAlive = 0
  const frame = async () => {
    clock[0] += STEP_MS
    world.runtime.invalidate()
    world.runtime.render()
    probesAlive = Math.max(probesAlive, alive(PROBE).length)
    await pause(FRAME_MS)
  }
  const until = async (done: () => boolean, what: string) => {
    for (let k = 0; k < MOST_FRAMES && !done(); k++) await frame()
    assert.ok(done(), `${what}, within ${MOST_FRAMES} frames`)
  }
  /** Frames until `QUIET_FRAMES` in a row join nothing, make no pool and leave no probe alive. */
  const settled = async (what: string) => {
    let quiet = 0
    for (let k = 0; k < MOST_FRAMES && quiet < QUIET_FRAMES; k++) {
      const before = seen.joins + made(CACHE).length
      await frame()
      const still = before === seen.joins + made(CACHE).length && !alive(PROBE).length
      quiet = still ? quiet + 1 : 0
    }
    assert.equal(quiet, QUIET_FRAMES, `${what}: the world settles`)
  }
  const draws = () => rt.context.draws as unknown as readonly Batch[]
  const mergedDraws = () => draws().filter((batch) => batch.cut.key.startsWith('assembly:'))
  return {
    frame,
    until,
    settled,
    /** For each merged mesh the session draws, whether it is drawn; and its resource's key. */
    mergedLive: () =>
      mergedDraws().map((batch) =>
        batch.owners.some((owner, row) => !!owner && batch.rows?.live[row] === 1),
      ),
    mergedKeys: () => mergedDraws().map((batch) => batch.cut.key),
    /** Whether `mesh`'s row names the group above its root: it gives way to a merged mesh. */
    givesWay(mesh: Mesh) {
      const seat = world.seatOf(mesh),
        column = seat?.batch.rows?.rootParent
      return !!seat && !!column && column[ROOT_PARENT_STRIDE * seat.row + 4] > 0
    },
    /** `count` joins awaited, then the world settled. */
    async merged(what: string, count = 1) {
      const joins = seen.joins
      await until(() => seen.joins >= joins + count, what)
      await settled(what)
    },
    /** What the pool made and holds, and the catalogue's shape the pool is drawn for. */
    counts: () => ({
      joins: seen.joins,
      pools: made(CACHE).length,
      probes: made(PROBE).length,
      poolBytes: alive(CACHE).reduce((sum, one) => sum + one.size, 0),
      homeBytes: rt.setup.geometryShape.homeBytes ?? 0,
      rootPages: rt.setup.geometryShape.rootPages,
      sources: rt.context.draws.length,
    }),
    probesAlive: () => probesAlive,
  }
}
