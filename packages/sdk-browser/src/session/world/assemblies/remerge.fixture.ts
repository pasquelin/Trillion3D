// What the proofs of a cell merged again and again share (`remergeProbe.test.ts`,
// `remergePool.test.ts`): a world on the engine's own session over the mock device (`engineWorld`),
// its clock moved `STEP_MS` by each frame led, whose meshes — one geometry, one material — stand in
// one cell (`cells.ts`), merged there once quiet (`stepping.ts`). A cycle hides one of them, which
// undoes the cell and merges the others again, then shows it, which merges them all again: what a
// city page does to a signal's lit lens. Each merge is a resource that joins the session
// (`../../../placement/append/webgpuAppend.ts`, `joinCatalogued`), the one it replaced let go. What
// the geometry pool made and holds is read off the mock device by label; a join is a run of records
// the catalogue takes (`growCatalogue`).
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { Camera } from '../../../../../sdk-core/src/world/camera/camera.ts'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import type { Mesh } from '../../../../../sdk-core/src/world/object/mesh.ts'
import { BACKEND } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { webgpuPagesEngine } from '../../../frame/backend/pages.ts'
import {
  createWebgpuPagesRuntime,
  type WebgpuPagesRuntime,
} from '../../../frame/backend/runtime.ts'
import { engineWorld } from '../engineWorld.fixture.ts'

/** A display frame's span, and the milliseconds each frame moves the world's clock. */
const FRAME_MS = 16
const STEP_MS = 100
/** The meshes of the cell. */
const MEMBERS = 6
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

/** The joins the catalogue of `rt` takes from now on: each one's records are pushed in one run. */
function joinsOf(rt: WebgpuPagesRuntime) {
  const seen = { joins: 0 },
    records = rt.setup.allPages,
    push = records.push.bind(records)
  let joining = false
  records.push = (...pages) => {
    if (!joining) {
      seen.joins++
      joining = true
      queueMicrotask(() => (joining = false))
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

/** The world of a cell merged, drawn and settled; `late`: its device answers its scopes late
 *  (`answeringLate`). */
export async function remergingCell(t: TestContext, late = false) {
  const clock = new Float64Array(1)
  const camera = new Camera('perspective')
  camera.position.set(1.25, 1, 4)
  camera.lookAt(1.25, 0, 0)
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
    meshes = placeMembers(world)
  const cell = cellFrames(world, rt, clock, seen)
  await cell.until(() => meshes.every(world.draws), 'the meshes draw')
  if (late) answeringLate(world)
  await cell.merged('the cell merged first')
  return { ...cell, world, rt, meshes, cycle: () => cycle(cell, meshes[0]) }
}

type Cell = ReturnType<typeof cellFrames>

/** One cycle: `lens` hidden, the others merged again; shown, all of them merged again. */
async function cycle(cell: Cell, lens: Mesh) {
  lens.visible = false
  await cell.merged('the cell merged again without the hidden mesh')
  lens.visible = true
  await cell.merged('the cell merged again with it shown')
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
  return {
    until,
    /** A join awaited, then the world settled. */
    async merged(what: string) {
      const joins = seen.joins
      await until(() => seen.joins > joins, what)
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
    }),
    probesAlive: () => probesAlive,
  }
}
