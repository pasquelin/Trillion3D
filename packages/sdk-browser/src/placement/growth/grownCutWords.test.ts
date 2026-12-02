// A cut made beside the running one is packed from the roots as they stand when it is asked
// (`grownCutStart.ts`, `makeCut`), and adopted frames later (`../webgpuGrownCut.ts`, `swapCut`). What a
// row says of its root meanwhile reaches the running cut alone — a merged cell undone gives its
// placements back, the group above their roots taken off their rows (`seatRootParent`); a mesh's
// `maxDrawDistance` written —: the cut adopted holds every root's words as the rows say them at the
// swap, never as they stood when it was packed. A placement left naming the group of a merged
// mesh that no longer draws is culled from the camera's cut alone, its shadow drawn all the same.
import test from 'node:test'
import assert from 'node:assert/strict'
import { session } from '../append/appendSession.fixture.ts'
import { seatDrawDistance, seatRootParent } from '../rows/rows.ts'
import { updateWebgpuPlacements } from '../webgpuPlacements.ts'
import { askNodeRoom } from './growthOf.ts'
import { startGrownCut } from './grownCutStart.ts'
import { adoptGrownCut } from '../webgpuGrownCut.ts'
import { createSelectionUniforms } from '../../gpu/core/selection.ts'
import { recordWordAt } from '../../gpu/core/recordTexture.fixture.ts'
import {
  DRAW_FAR_WORD,
  DRAW_MARKS,
  FRAME_TABLE,
  MARK_WORD,
  PARENT_WORD,
  ROOT_PARENT_MARK,
} from '../../geometry/dag/frameTable.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { fromF32Bits } from '../../../../math/src/float/bits.ts'

type Texture = { label?: string; width: number; height: number; words: Uint32Array }

test('a cut made beside the running one takes the groups and the distances its rows wrote while it was made', async () => {
  // The frame tables the device makes, the last one the adopted cut's.
  const frames: Texture[] = []
  const world = await session(4, (device) => {
    const make = device.createTexture.bind(device)
    device.createTexture = (descriptor) => {
      const texture = make(descriptor)
      if (descriptor.label === FRAME_TABLE.label) frames.push(texture as unknown as Texture)
      return texture
    }
  })
  try {
    const { rt } = world
    const ranked = rt.layout.selectionRoots.map((root, rank) => ({ root, rank }))
    const [given, distant] = ranked.slice(1, 3)
    const rows = given.root.placement!.rows,
      parent = { error: 0.25, sphere: [0, 0, 0, 2] as const }
    const write = (index: number) => updateWebgpuPlacements(rt, rows, index, index)
    // A merged cell goes live: its placement names the group above its root.
    seatRootParent(rows, given.root.placement!.index, parent)
    write(given.root.placement!.index)
    // A cut that can hold the group is asked, packed from the roots as they stand.
    askNodeRoom(rt)
    startGrownCut(rt)
    assert.ok(rt.growth?.making, 'a cut made beside the running one')
    // While it is made, the cell is undone — the group taken off the row — and another row is
    // given a distance it is drawn within.
    seatRootParent(rows, given.root.placement!.index, undefined)
    write(given.root.placement!.index)
    seatDrawDistance(rows, distant.root.placement!.index, { min: 0, max: 40, perInstance: false })
    write(distant.root.placement!.index)
    await rt.growth?.making
    assert.ok(adoptGrownCut(rt), 'the cut made beside adopted')
    // Its frame words, as its next cut sends them.
    rt.run.gpuSelection!.dispatch(createSelectionUniforms())
    const table = frames.at(-1)!
    const word = (w: number, k: number) =>
      table.words[recordWordAt(FRAME_TABLE, table, 'Row', w, k)]
    assert.equal(word(given.rank, MARK_WORD) & ROOT_PARENT_MARK, 0, 'it names no group')
    assert.equal(word(given.rank, PARENT_WORD), NO_INDEX)
    assert.notEqual(word(distant.rank, MARK_WORD) & DRAW_MARKS, 0, 'it names its distance')
    assert.equal(fromF32Bits(word(distant.rank, DRAW_FAR_WORD)), 40)
  } finally {
    world.dispose()
  }
})
