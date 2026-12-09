// A world's dynamic geometry on a clock a test moves, and sheets read as its table reads them —
// strokes, a turn, a cut in flight —, as the tests of a turned geometry's rest read them
// (`dynamicSettle.test.ts`, `dynamicTurns.test.ts`).
import type { TestContext } from 'node:test'
import { object } from '../../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../../sdk-core/src/world/material/index.ts'
import { createWorldDynamic } from './dynamic.ts'
import type { Cut } from '../cuts.ts'
import { QUIET_MS } from '../quietWindow.ts'
import { families } from '../../host/families.ts'
import '../../../wasm/sdkWasm.fixture.ts'

// The rest's family landed before any geometry turns: each turn is handed to it at once, the
// frames of the tests timed to its window. Landing after the turn is the world test's
// (`dynamicRests.test.ts`).
await families.pageWork.load()

/** Each frame's span, ms. */
export const FRAME_MS = 16

/** A world's dynamic geometry on a clock the test moves — a world's on a fixed time step, which only
 *  its frames move, or the wall clock (`wall`) — and mocked timers: `frame` draws one frame — the
 *  uploads its session takes (`taken`, every one by default), the frame told, its span passed on the
 *  clock and the timers —, `rest` lets `ms` pass frame by frame, `idle` with no frame drawn. Each mesh
 *  its rest asks read again is named (`rereads`, `sheet`). */
export function dynamicOn(t: TestContext, wall = false) {
  t.mock.timers.enable({ apis: ['setTimeout'] })
  // The milliseconds the test moves, in place as a world's frames write theirs.
  const clock = new Float64Array(1)
  if (wall) t.mock.method(performance, 'now', () => clock[0])
  const rereads: string[] = [],
    counts = { cuts: 0 }
  const dynamic = createWorldDynamic(undefined, counts, wall ? undefined : clock)
  // Each frame ends as a task does: the promises its timers settled have run before the next one —
  // unless `held`, which keeps every promise where it stands.
  const frame = async (taken = true, held = false) => {
    dynamic.upload(1 << 30, { weigh: () => 0, write: () => taken, renewed: () => false })
    dynamic.drew({})
    clock[0] += FRAME_MS
    t.mock.timers.tick(FRAME_MS)
    if (!held) await Promise.resolve()
  }
  const rest = async (ms: number, taken = true, held = false) => {
    for (let spent = 0; spent < ms; spent += FRAME_MS) await frame(taken, held)
  }
  const idle = async (ms: number) => {
    for (let spent = 0; spent < ms; spent += FRAME_MS) {
      if (wall) clock[0] += FRAME_MS
      t.mock.timers.tick(FRAME_MS)
      await Promise.resolve()
    }
  }
  return { dynamic, rereads, counts, frame, rest, idle }
}

/** A mesh of a plane `declared` dynamic or not, read as the world's table reads it: the dynamic
 *  path's resource, worn by the mesh in place of the one it wore (`cuts.ts`, `wear`), when it takes
 *  it, else null. Each write of it is heard as the world hears it (`contents.ts`, `stale`); its
 *  holders told it changed with no new version — a world reads its meshes again (`Mesh.heard`) —
 *  name it in `rereads`. */
export function sheet(world: ReturnType<typeof dynamicOn>, declared = false, name = 'sheet') {
  const { dynamic, rereads } = world
  const plane = geometry.plane(1, 1, 3, 3)
  if (declared) plane.usage = 'dynamic'
  const mesh = object.mesh(plane, material.meshStandard({}))
  mesh.name = name
  let version = plane.version
  plane._listeners.subscribe(() => {
    dynamic.heard(plane)
    if (plane.version === version) rereads.push(name)
    version = plane.version
  })
  let worn: Cut | null = null
  const read = async (): Promise<Cut | null> => {
    if (!dynamic.wants(mesh)) return null
    const cut = await dynamic.of(mesh, 'faces', {}, false, () => {})
    worn?.users.delete(mesh)
    cut?.users.add(mesh)
    return (worn = cut)
  }
  /** Moves vertex 5, the list written: a version more. */
  const rewrite = (z: number) => {
    plane.attributes.position.setZ(5, z)
    plane.attributes.position.needsUpdate = true
  }
  return { plane, mesh, read, rewrite }
}

/** A stroke: `frames` frames, each rewriting the sheet and reading it. */
export async function stroke(
  world: ReturnType<typeof dynamicOn>,
  { read, rewrite }: ReturnType<typeof sheet>,
  frames: number,
) {
  for (let k = 1; k <= frames; k++) {
    rewrite(k / 100)
    await read()
    await world.frame()
  }
}

/** A sheet of `world`, `declared` dynamic or not, read on a first frame, then stroked over
 *  `frames` frames (`stroke`). */
export async function strokedSheet(
  world: ReturnType<typeof dynamicOn>,
  frames: number,
  declared = false,
) {
  const drawn = sheet(world, declared)
  await drawn.read()
  await world.frame()
  await stroke(world, drawn, frames)
  return drawn
}

/** A sheet of `world` read on two frames and rewritten since: its next read turns it dynamic. */
export async function aboutToTurn(world: ReturnType<typeof dynamicOn>) {
  const drawn = sheet(world)
  await drawn.read()
  await world.frame()
  drawn.rewrite(0.1)
  await drawn.read()
  await world.frame()
  drawn.rewrite(0.2)
  return drawn
}

/** A sheet of `world` turned dynamic, its first resource cut while windows pass, never awaited by the
 *  frames: its read reaches the cut within the microtasks, as it does before any timer fires, and the
 *  frames then hold it where it stands. The sheet and that read (`cutting`). */
export async function cutWhileResting(world: ReturnType<typeof dynamicOn>) {
  const drawn = await aboutToTurn(world)
  const cutting = drawn.read()
  await Promise.resolve()
  await world.rest(3 * QUIET_MS, true, true)
  return { drawn, cutting }
}
