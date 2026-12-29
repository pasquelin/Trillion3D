// WHAT ONE OBJECT ADDED TO A WORLD OF MANY WRITES: its own ranks and pages, whatever the world holds.
import test from 'node:test'
import assert from 'node:assert/strict'
import { session } from './appendSession.fixture.ts'
import { uploadPlacementTables } from '../../frame/render/placementTables.ts'
import { followOffsets } from '../../frame/render/offsetReach.ts'
import { PLACEMENT_INFO_BYTES } from '../../geometry/dag/info/placementInfoLayout.ts'

/** What a mesh of one placement that joins a world of `placements` costs: the placements' records and the packed pages it has
 *  written, and the bytes sent to the device from its join to the records' upload. */
async function oneJoins(placements: number) {
  let records = 0
  const world = await session(placements, ({ queue }) => {
    const { writeBuffer } = queue
    queue.writeBuffer = (buffer, at, data, ...part) => {
      if (buffer.label === 'Trillion3D placement records')
        records += data.byteLength / PLACEMENT_INFO_BYTES
      writeBuffer.call(queue, buffer, at, data, ...part)
    }
  })
  try {
    const { rt } = world,
      { clusters } = rt.layout
    const image = () => {
      followOffsets(rt)
      uploadPlacementTables(rt, rt.gpu.device!)
      clusters.clearTouched()
    }
    // The first to join may grow a table, which doubles: the next finds its room.
    image()
    await world.join(1)
    image()
    const { bytes } = await world.join(1)
    const pages = clusters.touched.count
    records = 0
    image()
    return { bytes, pages, records }
  } finally {
    await world.dispose()
  }
}

test('one object added among thousands writes one rank and its own pages, as it does among a few', async () => {
  const few = await oneJoins(300),
    many = await oneJoins(6000)
  assert.equal(many.records, 1)
  assert.deepEqual(many, few)
})
