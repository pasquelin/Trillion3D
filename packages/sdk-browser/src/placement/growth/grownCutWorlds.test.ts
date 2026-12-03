// A cut made beside the running one, adopted (`../../frame/prepare/cut.ts`, `adoptCut`), takes the
// worlds of the placements the running cut held, and the poses the last drawn frame drew of them
// (`../../geometry/dag/previousPoses.ts`, `adoptWorlds`, `adopt`): those alone. The placements it
// packed or took in place beyond them take theirs from their rows — copied over from the running
// cut, which held none there, they would read zeros: a merged mesh drawn nowhere while its
// placements give way to it. Before its adoption, no row write reaches it; at it, every one does.
import test from 'node:test'
import assert from 'node:assert/strict'
import { session } from '../append/appendSession.fixture.ts'
import { createSelectionUniforms, type GpuSelection } from '../../gpu/core/selection.ts'
import { recordWordAt } from '../../gpu/core/recordTexture.fixture.ts'
import { WORLD_TABLE } from '../../geometry/dag/worlds/worldTable.ts'
import { FRAME_TABLE, ROOT_WORD } from '../../geometry/dag/frameTable.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { PlacementRows } from '../rows/rows.ts'
import { updateWebgpuPlacements, writeRootWords } from '../webgpuPlacements.ts'
import { uploadWorlds } from '../../frame/render/worldUpload.ts'
import { startGrownCut } from './grownCutStart.ts'
import { adoptGrownCut } from '../webgpuGrownCut.ts'

type Texture = { label?: string; width: number; height: number; words: Uint32Array }

test('a cut made beside the running one holds the worlds of the placements it brought', async () => {
  // The worlds' tables the device makes, the last one the adopted cut's.
  const tables: Texture[] = []
  const world = await session(4, (device) => {
    const make = device.createTexture.bind(device)
    device.createTexture = (descriptor) => {
      const texture = make(descriptor)
      if (descriptor.label === WORLD_TABLE.label) tables.push(texture as unknown as Texture)
      return texture
    }
  })
  try {
    const { rt } = world
    const held = rt.layout.selectionRoots.length
    const joined = await world.join(5_000)
    assert.equal(joined.same, false, 'the roots joined a cut made beside the running one')
    rt.run.gpuSelection!.dispatch(createSelectionUniforms())
    const table = tables.at(-1)!
    const matrix = (w: number) => {
      const at = recordWordAt(WORLD_TABLE, table, 'Matrix', w)
      return Array.from(new Float32Array(table.words.buffer, table.words.byteOffset + at * 4, 16))
    }
    const roots = rt.layout.selectionRoots
    assert.equal(roots.length, held + 5_000)
    const wrong = roots.flatMap((root, w) => {
      const own = Array.from(root.world.elements, Math.fround)
      return matrix(w).every((v, k) => v === own[k]) ? [] : [w]
    })
    assert.deepEqual(wrong.slice(0, 8), [], `${wrong.length} placements read another world`)
  } finally {
    world.dispose()
  }
})

/** Placement `w`'s world as `cut`'s worlds' table holds it on the device. */
function heldWorld(cut: GpuSelection, w: number) {
  const table = (cut.cutTables()!.views.worlds as unknown as { texture: Texture }).texture
  const at = recordWordAt(WORLD_TABLE, table, 'Matrix', w)
  return Array.from(new Float32Array(table.words.buffer, table.words.byteOffset + at * 4, 16))
}

/** Row `row` of `rows` scaled to `x` along the first axis — a word the cut reads in its worlds' table;
 *  a translation goes up through the exact origins —, followed and sent as a frame sends it. */
function scaleRow(rt: WebgpuPagesRuntime, rows: PlacementRows, row: number, x: number) {
  rows.matrices[row * 16] = x
  updateWebgpuPlacements(rt, rows, row, row)
  uploadWorlds(rt)
}

test('a pose sent to the running cut while one is made beside reaches the adopted one, and so does its way back', async () => {
  // The cut copies what the running one was sent (`takeWorldsOf`) and is sent every world at its
  // adoption: a pose moved back to the one its packing held still goes up — no move kept for it.
  const world = await session(4)
  try {
    const { rt } = world
    const rows = rt.layout.selectionRoots[0].placement!.rows
    const packedAt = rows.matrices[0]
    await world.add(5_000)
    startGrownCut(rt)
    scaleRow(rt, rows, 0, packedAt + 7)
    await rt.growth?.making
    assert.ok(adoptGrownCut(rt), 'the cut made beside was adopted')
    const cut = rt.run.gpuSelection!
    assert.equal(heldWorld(cut, 0)[0], packedAt + 7, 'the pose the running cut was sent')
    scaleRow(rt, rows, 0, packedAt)
    cut.dispatch(createSelectionUniforms())
    assert.equal(heldWorld(cut, 0)[0], packedAt, 'back to the pose it was packed at')
    assert.equal(cut.epoch, rt.run.rowsEpoch, 'at the rows’ epoch once sent')
  } finally {
    world.dispose()
  }
})

test('a cut made beside the running one takes no row write before its adoption, and every one at it', async () => {
  const world = await session(4)
  try {
    const { rt } = world
    const rows = rt.layout.selectionRoots[1].placement!.rows
    await world.add(5_000)
    startGrownCut(rt)
    await rt.growth?.making
    const beside = rt.growth!.ready!.cut
    assert.equal(beside.epoch, undefined, 'never adopted')
    const parked = () => beside.cutTables()!.views.frames
    const frames = (parked() as unknown as { texture: Texture }).texture
    const rootWord = () => frames.words[recordWordAt(FRAME_TABLE, frames, 'Row', 1, ROOT_WORD)]
    const before = rootWord()
    // Row 1 parked: the running cut takes it; a write aimed at the one beside is refused.
    rows.live[1] = 0
    updateWebgpuPlacements(rt, rows, 1, 1)
    writeRootWords(rt, beside, 1, { parked: true })
    beside.dispatch(createSelectionUniforms())
    assert.equal(rootWord(), before, 'the cut beside holds what it was packed with')
    assert.ok(adoptGrownCut(rt), 'adopted')
    beside.dispatch(createSelectionUniforms())
    assert.equal(rootWord(), NO_INDEX, 'its adoption wrote the parked row')
    assert.equal(typeof beside.epoch, 'number', 'stamped at its adoption')
  } finally {
    world.dispose()
  }
})

test('a pose that moved since the cut was packed is told moved at its adoption, as a send tells it', async () => {
  // The running cut was sent it, the adopted one copies it: the tree, the boxes and the cuts in
  // hand of the adopted one follow it all the same (`updateWorlds`, `worldRevision`).
  const world = await session(4)
  try {
    const { rt } = world
    const rows = rt.layout.selectionRoots[0].placement!.rows
    await world.add(5_000)
    startGrownCut(rt)
    scaleRow(rt, rows, 0, rows.matrices[0] + 3)
    await rt.growth?.making
    const beside = rt.growth!.ready!.cut,
      before = beside.worldRevision
    assert.ok(adoptGrownCut(rt), 'adopted')
    assert.ok(beside.worldRevision > before, 'the pose it was packed before is told moved')
  } finally {
    world.dispose()
  }
})
