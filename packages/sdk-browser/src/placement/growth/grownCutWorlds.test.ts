// A cut made beside the running one, adopted (`../webgpuGrownCut.ts`, `swapCut`), takes the poses
// the last drawn frame drew of the placements the running cut held, and the worlds they were kept
// from (`../../geometry/dag/previousPoses.ts`, `adopt`): those alone. The placements it packed or
// took in place beyond them keep the worlds it wrote of them — copied over from the running cut,
// which held none there, they read zeros: a merged mesh drawn nowhere while its placements give
// way to it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { session } from '../append/appendSession.fixture.ts'
import { createSelectionUniforms } from '../../gpu/core/selection.ts'
import { recordWordAt } from '../../gpu/core/recordTexture.fixture.ts'
import { WORLD_TABLE } from '../../geometry/dag/worlds/worldTable.ts'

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
