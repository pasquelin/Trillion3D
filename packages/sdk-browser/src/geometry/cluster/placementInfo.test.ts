// The placement record's switches word carries the object's bits (`PLACEMENT_INFO.at.switches`): a default object
// carries none, one that lets the contact shadow rays through carries `PLACEMENT_NO_CONTACT_SHADOW`, beside the marks
// it already carried, and its light groups stored from `PLACEMENT_CHANNELS_SHIFT` (zero for the default).
import test from 'node:test'
import assert from 'node:assert/strict'
import { copySource, placementWords } from './placementInfo.fixture.ts'
import { createPlacementInfo, type PlacementInfoSource } from './placementInfo.ts'
import { renumberingOf } from '../../placement/ranks/rankMap.ts'
import {
  PLACEMENT_CHANNELS_SHIFT,
  PLACEMENT_EVALUATE,
  PLACEMENT_FIRST_PERSON,
  PLACEMENT_HLOD_SHIFT,
  PLACEMENT_WORLD_SWITCHED,
  PLACEMENT_HOLDOUT,
  PLACEMENT_INFO,
  PLACEMENT_INFO_BYTES,
  PLACEMENT_INFO_WORDS,
  PLACEMENT_LAYER_MASK,
  PLACEMENT_LAYER_SHIFT,
  PLACEMENT_NO_CONTACT_SHADOW,
  PLACEMENT_VELOCITY,
} from '../dag/info/placementInfoLayout.ts'
import { MAX_DEPTH_LAYER } from '../../../../sdk-core/src/lod/depthLayer.ts'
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

test('a placement carries the object’s light groups stored, in bits of their own', () => {
  const stops = object.mesh(geometry.box(1, 1, 1))
  const lit = object.mesh(geometry.box(1, 1, 1))
  lit.lightGroups = { channel0: false, channel1: true, channel2: true }
  const first = object.mesh(geometry.box(1, 1, 1))
  first.firstPerson = true
  first.lightGroups = { channel0: true, channel1: true, channel2: false }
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
    switched: () => false,
    infoShift: (rank) => rank,
    pageBase: (rank) => rank,
    outputs: () => undefined,
    pageCount: () => 1,
    row: () => undefined,
    centre: () => {},
    drawsCopy: () => {},
    cullMoved: () => {},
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

// A placement's coplanar layer (`../../placement/coplanar/`) rides in its switches' word, in bits of its own between the
// object's and the HLOD index (`../../visibility/carriers.test.ts`): the record keeps its twelve words, and no other switch moves.
test('a placement carries its coplanar layer in bits of its switches, between the object’s and the HLOD index; the record does not grow', () => {
  assert.equal(PLACEMENT_INFO_WORDS, 12)
  assert.ok(MAX_DEPTH_LAYER <= PLACEMENT_LAYER_MASK, 'the deepest layer fits')
  const first = object.mesh(geometry.box(1, 1, 1))
  first.firstPerson = true
  const row = objectOffsetRow(first, [0, 0, 0])
  const words = placementWords([undefined, row, row], 'switches', [], [], 0, [
    0,
    3,
    MAX_DEPTH_LAYER,
  ])
  const base = PLACEMENT_EVALUATE | PLACEMENT_VELOCITY
  assert.deepEqual(
    words.map((word) => (word >>> PLACEMENT_LAYER_SHIFT) & PLACEMENT_LAYER_MASK),
    [0, 3, MAX_DEPTH_LAYER],
  )
  assert.deepEqual(
    words.map((word) => word & ~(PLACEMENT_LAYER_MASK << PLACEMENT_LAYER_SHIFT)),
    [base, base | PLACEMENT_FIRST_PERSON, base | PLACEMENT_FIRST_PERSON],
    'the other switches as they were',
  )
  assert.deepEqual(
    words.map((word) => word >>> PLACEMENT_HLOD_SHIFT),
    [0, 0, 0],
    'the HLOD index untouched',
  )
})

test('a placement a world’s switch draws carries its bit, under the HLOD index, the other switches as they were', () => {
  const words = placementWords([undefined, undefined], 'switches', [], [], 0, [], [false, true])
  const base = PLACEMENT_EVALUATE | PLACEMENT_VELOCITY
  assert.deepEqual(words, [base, base | PLACEMENT_WORLD_SWITCHED])
  assert.ok(PLACEMENT_WORLD_SWITCHED < 2 ** PLACEMENT_HLOD_SHIFT, 'under the HLOD index')
  assert.ok(
    PLACEMENT_WORLD_SWITCHED > PLACEMENT_LAYER_MASK << PLACEMENT_LAYER_SHIFT,
    'above the coplanar layer',
  )
})

test('a placement that joins thousands writes its record and its results alone, and a table made again after a compaction all of them', () => {
  const COUNT = 5000
  const made: number[] = [],
    writes: number[][] = []
  const deformed = [{ table: 1 }] as unknown as ReturnType<PlacementInfoSource['outputs']>
  const info = createPlacementInfo()
  info.bind(
    copySource((rank) => (made.push(rank), undefined), {
      outputs: (rank) => (rank === 3 || rank === COUNT ? deformed : undefined),
      pageCount: () => 1,
    }),
  )
  const device = {
    queue: {
      writeBuffer: (_: unknown, at: number, data: ArrayBufferView) =>
        writes.push([at, data.byteLength]),
    },
  } as unknown as GPUDevice
  const buffer = { size: 1 << 24 } as GPUBuffer
  const flush = () => {
    made.length = writes.length = 0
    info.flush(device, buffer, buffer, false)
  }
  info.ensure(COUNT + 8)
  info.markAll(COUNT)
  flush()
  assert.equal(info.outputWords, 2)
  info.joined(COUNT + 1)
  flush()
  assert.deepEqual(made, [COUNT])
  assert.deepEqual(writes, [
    [COUNT * PLACEMENT_INFO_BYTES, PLACEMENT_INFO_BYTES],
    [0, 16],
  ])
  // Past the room of its table, it is sent with the others, none of them made again.
  info.joined(COUNT + 9)
  flush()
  assert.deepEqual(
    made,
    [1, 2, 3, 4, 5, 6, 7, 8].map((k) => COUNT + k),
  )
  assert.deepEqual(writes[0], [0, (COUNT + 9) * PLACEMENT_INFO_BYTES])
  info.renumber(renumberingOf(COUNT + 9, (rank) => rank !== 7))
  info.joined(COUNT + 9)
  flush()
  assert.equal(made.length, COUNT + 9)
})

test('a placement that starts to deform once laid out takes a place for its results, and takes it back after it stopped', () => {
  const track = [{ table: 7 }] as unknown as ReturnType<PlacementInfoSource['outputs']>
  let deforms = false
  const info = createPlacementInfo()
  info.bind(
    copySource(() => undefined, {
      outputs: (rank) => (rank === 1 && deforms ? track : undefined),
      pageCount: () => 1,
    }),
  )
  const buffer = { size: 1 << 20 } as GPUBuffer
  const records: Uint32Array[] = []
  const device = {
    queue: {
      writeBuffer: (_: unknown, at: number, data: Uint32Array) =>
        data.length % PLACEMENT_INFO_WORDS === 0 && records.push(data.slice()),
    },
  } as unknown as GPUDevice
  const base = () => {
    records.length = 0
    info.mark(1)
    info.flush(device, buffer, buffer, false)
    return records[0].at(PLACEMENT_INFO.at.outputs)
  }
  info.layOut(3)
  const none = base()
  deforms = true
  const taken = base()
  assert.notEqual(taken, none)
  const words = info.outputWords
  deforms = false
  assert.equal(base(), none)
  deforms = true
  assert.equal(base(), taken)
  assert.equal(info.outputWords, words, 'no place more')
})
