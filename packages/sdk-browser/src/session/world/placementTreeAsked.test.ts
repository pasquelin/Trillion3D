// A world's placement tree follows the placements it holds, never the room its cut keeps: a
// growth lays out a tree for placements past one group (`treeAsked`: the slots it lays out, twice
// those held at least, more than one group holds), and the tree asleep in the room of the
// session's cut wakes in place at the join whose placements ask it — no cut made beside, the mesh
// that joins in the image of the next frame as any other — and stays
// (`../../geometry/dag/pack/packWake.ts`), as the GPU scene builds its instance hierarchy from the
// primitives it holds. Each shown image's cut is read in the uniform block it descends by (its
// tree's top nodes, `treeTop`; its placements, `worldCount`). Past the room, the cut made over the
// roots as they land keeps an open's room, which takes the joins after it in place
// (`../../placement/growth/grownCutStart.ts`). The engine's own session over the mock device
// (`engineWorld`), opened on nothing and shown, gains a mesh of a shape of its own every other
// frame, the gap between frames holding the work the frame before asked (`runtime.settled`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { FrameMetrics, FrameVerdict } from '../../../../sdk-core/src/contracts/metrics.ts'
import { viewWord } from '../../geometry/dag/viewLayout.ts'
import { TREE_SPAN, treeLevelCapacity } from '../../geometry/dag/placement/placementTree.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { grownLength } from '../../../../math/src/sequence/resized.ts'
import { engineWorld } from './engineWorld.fixture.ts'

/** A display frame's span. */
const FRAME_MS = 16
/** The meshes joined, each a placement: past half a group's span (`TREE_SPAN`), a growth would
 *  lay out twice as many slots, more than a group holds. */
const MESHES = 64
/** The bursts of two meshes a world opened on nothing gains, one a frame, past the room its first
 *  cut keeps, `treeLevelCapacity` member slots: its tree wakes with half a group's span of meshes
 *  (`asksTree`) in its first group, and each burst after takes a group of its own (`joinStart`). */
const BURSTS = treeLevelCapacity(0) / TREE_SPAN + TREE_SPAN / 4 + 8
/** The worlds' clock, held: none of their cells goes quiet and merges (`assemblies/`) — on the wall
 *  clock, a loaded machine's frames last long enough for them to —, whose groups above their
 *  placements' roots only a cut made beside takes: the cuts counted are their joins'. */
const QUIET = new Float64Array(1)
/** The label of a cut's uniform block (`../../geometry/dag/dagTables.ts`): one a cut made. */
const CUT_UNIFORMS = 'Trillion3D DAG uniforms'
/** The verdicts of a frame whose image the display shows (`FrameMetrics.frameVerdict`). */
const SHOWN: ReadonlySet<FrameVerdict> = new Set(['drawn', 'swapped', 'noiseFinal'])

/** The rule a growth lays a tree out by, from `held` placements to `live`: more members than one
 *  group in the slots it lays out for them, twice those held at least. */
const asksTree = (held: number, live: number) => grownLength(held, live) > TREE_SPAN

type World = ReturnType<typeof engineWorld>

const pause = (ms: number) => new Promise((settle) => setTimeout(settle, ms))

/** One frame led as a page leads it, its cut asked whatever moved (`invalidate`): whether the
 *  display shows the image it drew. */
async function frame(world: World) {
  world.runtime.invalidate()
  const metrics = world.runtime.render() as FrameMetrics | null
  await Promise.all([pause(FRAME_MS), world.runtime.settled()])
  return !!metrics && SHOWN.has(metrics.frameVerdict ?? 'drawn')
}

/** `world`'s device answering its validation scopes two display frames after it is asked, as a
 *  loaded browser's answers from its GPU process: what waits on one — a cut's making — outlasts the
 *  gap between two frames. */
function answeringLate({ gpu }: World) {
  const device = gpu.device as { popErrorScope: () => Promise<GPUError | null> }
  const pop = device.popErrorScope.bind(device)
  device.popErrorScope = () => {
    const answer = pop()
    return pause(2 * FRAME_MS).then(() => answer)
  }
}

/** The cuts made so far: their uniform blocks. */
const cutsMade = ({ gpu }: World) =>
  gpu.buffers.filter(({ label }) => label === CUT_UNIFORMS).length

/** The cut the images whose writes start at `from` ran last, if they ran one — a frame whose cut
 *  is in flight shows the image of the one before —: the tree's top nodes and the placements of
 *  the uniform block it wrote. */
function cutDrawn({ gpu }: World, from: number) {
  const written = gpu.writes.slice(from).findLast(({ buffer }) => buffer.label === CUT_UNIFORMS)
  const bytes = (written?.buffer as { data?: Uint8Array } | undefined)?.data
  if (!bytes) return undefined
  const words = new Uint32Array(bytes.buffer, bytes.byteOffset, bytes.byteLength >> 2)
  return { top: words[viewWord('treeTop')], placements: words[viewWord('worldCount')] }
}

test('a world gaining meshes holds a placement tree from the join whose placements ask it, woken in the cut it draws', async (t) => {
  const world = engineWorld(t, undefined, BACKEND, { clock: QUIET })
  assert.ok(await world.runtime.drawable(), 'a session runs')
  let shown = false
  for (let k = 0; k < 60 && !shown; k++) shown = await frame(world)
  assert.ok(shown, 'its first image is shown')
  const opened = cutsMade(world),
    paint = material.meshStandard()
  let held = 0,
    asked = 0
  for (let k = 0; k < MESHES; k++) {
    const mesh = object.mesh(geometry.box(1, 1 + k / MESHES, 1), paint)
    mesh.position.x = 2 * k
    world.scene.add(mesh)
    // Added before a frame, it is in that frame's image or the next's at the latest.
    const from = world.gpu.writes.length
    await frame(world)
    assert.ok(await frame(world), `the image after mesh ${k} is added is shown`)
    assert.ok(world.draws(mesh), `mesh ${k} is in the image of the next frame`)
    const cut = cutDrawn(world, from)
    if (!cut) continue
    // The joins since the last image brought the placements from `held` to `cut.placements`: one
    // of them asks the tree when these do (the rule grows with the placements held).
    if (!asked && cut.placements > held && asksTree(held, cut.placements)) asked = cut.placements
    if (asked) assert.ok(cut.top > 0, `${cut.placements} placements, asked at ${asked}: a tree`)
    // No join up to these placements held more than one less: none asked it yet.
    else if (!asksTree(cut.placements - 1, cut.placements))
      assert.equal(cut.top, 0, `${cut.placements} placements: no tree asked`)
    held = cut.placements
  }
  assert.ok(asked > 0, 'the placements asked the tree')
  assert.equal(cutsMade(world), opened, 'every join taken in the room, the tree woken there')
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
})

test("a world gaining meshes past its first cut's room holds each in the image of the next frame, one cut made over them as they land, which takes those after it in its room", async (t) => {
  const world = engineWorld(t, undefined, BACKEND, { clock: QUIET })
  assert.ok(await world.runtime.drawable(), 'a session runs')
  let shown = false
  for (let k = 0; k < 60 && !shown; k++) shown = await frame(world)
  assert.ok(shown, 'its first image is shown')
  answeringLate(world)
  const opened = cutsMade(world),
    paint = material.meshStandard()
  for (let k = 0; k < BURSTS; k++) {
    const burst = [0, 1].map((m) => {
      const mesh = object.mesh(geometry.box(1, 1 + (2 * k + m) / BURSTS, 1), paint)
      mesh.position.x = 2 * (2 * k + m)
      return mesh
    })
    for (const mesh of burst) world.scene.add(mesh)
    await frame(world)
    assert.ok(await frame(world), `the image after burst ${k} is added is shown`)
    assert.ok(burst.every(world.draws), `burst ${k} is in the image of the next frame`)
  }
  assert.equal(cutsMade(world), opened + 1, 'one cut made beside, the joins after it in its room')
  assert.deepEqual([world.said.refused, world.said.failed], [[], []], 'nothing refused')
})
