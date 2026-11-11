// The placement record's switches word carries the object's bits (`PLACEMENT_INFO.at.switches`): a default object
// carries none, one that lets the contact shadow rays through carries `PLACEMENT_NO_CONTACT_SHADOW`, beside the marks
// it already carried, and its lighting channels stored from `PLACEMENT_CHANNELS_SHIFT` (zero for the default).
import test from 'node:test'
import assert from 'node:assert/strict'
import { placementWords } from './placementInfo.fixture.ts'
import { createPlacementInfo } from './placementInfo.ts'
import {
  PLACEMENT_CHANNELS_SHIFT,
  PLACEMENT_EVALUATE,
  PLACEMENT_FIRST_PERSON,
  PLACEMENT_HOLDOUT,
  PLACEMENT_INFO,
  PLACEMENT_INFO_BYTES,
  PLACEMENT_INFO_WORDS,
  PLACEMENT_NO_CONTACT_SHADOW,
  PLACEMENT_VELOCITY,
} from '../dag/info/placementInfoLayout.ts'
import { OBJECT_VIEW_BITS, objectOffsetRow } from '../rows/page/offsetRow.ts'
import { offsetSwitchesOf } from '../../../../sdk-core/src/world/object/offsetSwitches.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'

const switchesOf = (rows: Parameters<typeof placementWords>[0]) => placementWords(rows, 'switches')

test('a placement carries the contact shadow mark only for an object that lets the rays through', () => {
  const stops = object.mesh(geometry.box(1, 1, 1))
  const lets = object.mesh(geometry.box(1, 1, 1))
  lets.castContactShadow = false
  const heldOut = object.mesh(geometry.box(1, 1, 1))
  heldOut.holdout = true
  heldOut.castContactShadow = false
  const rowOf = (node: typeof stops) => objectOffsetRow(node, [0, 0, 0])
  assert.equal(offsetSwitchesOf(stops).castContactShadow, true)
  assert.equal(rowOf(stops).bits, 0, 'a default object names nothing')
  assert.equal(rowOf(lets).bits, PLACEMENT_NO_CONTACT_SHADOW)
  const [none, mark, both, plain] = switchesOf([
    rowOf(stops),
    rowOf(lets),
    rowOf(heldOut),
    undefined,
  ])
  const base = PLACEMENT_EVALUATE | PLACEMENT_VELOCITY
  assert.equal(none, base, 'the marks of a default object are those it always had')
  assert.equal(mark, base | PLACEMENT_NO_CONTACT_SHADOW)
  assert.equal(both, base | PLACEMENT_NO_CONTACT_SHADOW | PLACEMENT_HOLDOUT)
  assert.equal(plain, base, 'a placement with no row')
})

test('a placement carries the object’s lighting channels stored, in bits of their own', () => {
  const stops = object.mesh(geometry.box(1, 1, 1))
  const lit = object.mesh(geometry.box(1, 1, 1))
  lit.lightingChannels = { channel0: false, channel1: true, channel2: true }
  const first = object.mesh(geometry.box(1, 1, 1))
  first.firstPerson = true
  first.lightingChannels = { channel0: true, channel1: true, channel2: false }
  const rowOf = (node: typeof stops) => objectOffsetRow(node, [0, 0, 0])
  assert.equal(rowOf(stops).bits, 0, 'the default channels name nothing')
  const [none, channelled, withMark] = switchesOf([rowOf(stops), rowOf(lit), rowOf(first)])
  const base = PLACEMENT_EVALUATE | PLACEMENT_VELOCITY
  assert.equal(none, base)
  // 0b110 stored is 0b111, 0b011 is 0b010.
  assert.equal(channelled, base | (7 << PLACEMENT_CHANNELS_SHIFT))
  assert.equal(withMark, base | PLACEMENT_FIRST_PERSON | (2 << PLACEMENT_CHANNELS_SHIFT))
})

test('what the views alone read of an object never reaches its placement’s record', () => {
  const seen = object.mesh(geometry.box(1, 1, 1))
  seen.ownerNoSee = true
  seen.onlyOwnerSee = true
  seen.visibleInReflections = false
  const row = objectOffsetRow(seen, [0, 0, 0])
  // The object's word carries them (the roots' views read them there: `viewHidden`), and nothing else.
  assert.equal(row.bits, OBJECT_VIEW_BITS, 'the object’s word holds them alone')
  const [word] = switchesOf([row])
  assert.equal(word, PLACEMENT_EVALUATE | PLACEMENT_VELOCITY, 'the placement’s holds none')
})

// Placements joining one at a time take the room the table holds: it is made larger only when
// short, by the one growth rule, never doubled at each placement more.
test('a placement more takes the room the records hold; they grow only when short', () => {
  const info = createPlacementInfo()
  info.ensure(1000)
  const room = info.capacity
  for (let placements = 1001; placements <= room; placements++) info.ensure(placements)
  assert.equal(info.capacity, room)
  info.ensure(room + 1)
  assert.equal(info.capacity, room * 2)
})

// A placement that takes the room the records held is sent with the next flush: its record marked.
test('a placement more in the room the records hold is sent at the next flush', () => {
  const info = createPlacementInfo()
  info.bind({
    deformWord: () => 0,
    offsets: () => undefined,
    hlod: () => 0,
    infoShift: (rank) => rank,
    pageBase: (rank) => rank,
    outputs: () => undefined,
    pageCount: () => 1,
    layer: () => 0,
  })
  const writes: [number, number][] = []
  const device = {
    queue: {
      writeBuffer: (_: unknown, at: number, data: Uint32Array) => writes.push([at, data.length]),
    },
  } as unknown as GPUDevice
  const buffer = { size: 1 << 20 } as GPUBuffer
  info.ensure(1000)
  info.ensure(1001)
  info.flush(device, buffer, buffer, false)
  writes.length = 0
  info.ensure(1002)
  info.flush(device, buffer, buffer, false)
  assert.deepEqual(writes, [[1001 * PLACEMENT_INFO_BYTES, PLACEMENT_INFO_WORDS]])
})

test('a placement carries its coplanar layer in the record’s last word, and the record does not grow', () => {
  assert.equal(PLACEMENT_INFO_WORDS, 12)
  assert.equal(PLACEMENT_INFO.at.depthLayer, PLACEMENT_INFO_WORDS - 1)
  assert.deepEqual(
    placementWords([undefined, undefined, undefined], 'depthLayer', [0, 3, 15]),
    [0, 3, 15],
  )
})
