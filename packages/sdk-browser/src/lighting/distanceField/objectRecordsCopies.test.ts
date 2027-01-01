// The distance fields' objects are listed for a view by their draw distances as the cut culls
// them: at the view distance's scale, and a copy of a model's instances that fades at its whole
// copy's centre (`copyCullWgsl.ts`), its bounds centred there and grown to hold its mesh; an
// instance's distances only while the host keeps their cull on (`cutDrawDistanceCulling`). The
// shadows, the occlusion and the meshes' trace of a copy then last as long as the copy is drawn,
// every mesh of it at one point.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { OBJECT_BOUNDS_STRIDE, OBJECT_DATA_STRIDE } from './layout.ts'
import { recordWords, writeObjectRecord, type ObjectSource } from './objectRecords.ts'
import { createPlacementRows } from '../../placement/rows/rows.ts'
import { seatInstanceData } from '../../session/world/models/copySeat.ts'
import { atlas, field as unitField, rootAt, type Root } from './objectTracker.fixture.ts'
import { createObjectTracker } from './objectTracker.ts'

/** A mesh 2 m wide and 4 m high on its origin, placed 10 m right and 30 m ahead. */
const field = {
  min: [-1, 0, -1],
  max: [1, 4, 1],
  mostlyTwoSided: false,
  mips: [{ indirectionSize: [8, 8, 8] }],
} as unknown as MeshField
const world = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 10, 0, -30, 1]

/** The records of `source`, as floats. */
function written(source: ObjectSource) {
  const bounds = recordWords(new ArrayBuffer(OBJECT_BOUNDS_STRIDE * 16)),
    data = recordWords(new ArrayBuffer(OBJECT_DATA_STRIDE * 16))
  writeObjectRecord(bounds, data, 0, source, 0.5)
  return { bounds: bounds.f32, data: data.f32 }
}

/** A bounds record's centre, centimetres: its high part and its low part. */
const centreOf = (f32: Float32Array) => [0, 1, 2].map((k) => f32[k] + f32[4 + k])

test('the draw distances are written at the view distance’s scale: at 2, a placement lasts twice as far', () => {
  const source = {
    world,
    field,
    asset: 0,
    instance: 0,
    flags: 0,
    drawDistance: { min: 2, max: 60 },
  }
  const one = written(source).data,
    two = written({ ...source, drawScale: 2 }).data
  assert.deepEqual([one[20], one[21]], [200 ** 2, 6000 ** 2], 'centimetres squared')
  assert.deepEqual([two[20], two[21]], [400 ** 2, 12000 ** 2])
  // `dfCullDrawn`: listed while its distance squared is under the farthest's. At 100 m, out at a
  // scale of 1 and in at 2, as the cut draws it.
  const at100 = 10000 ** 2
  assert.deepEqual([at100 < one[21], at100 < two[21]], [false, true])
})

test('an instance’s draw distances cull its fields only while their cull is on, as the cut’s; an object of its own’s whatever it says', () => {
  const source = { world, field, asset: 0, instance: 0, flags: 0 }
  const instance = { ...source, drawDistance: { min: 0, max: 60, perInstance: true } },
    own = { ...source, drawDistance: { min: 2, max: 60 } }
  assert.equal(written(instance).data[21], 6000 ** 2, 'culled while the switch is on')
  const off = written({ ...instance, instanceDrawDistances: false }).data
  assert.deepEqual([off[20], off[21]], [0, Infinity], 'off: drawn at every distance, as the cut')
  const kept = written({ ...own, instanceDrawDistances: false }).data
  assert.deepEqual([kept[20], kept[21]], [200 ** 2, 6000 ** 2], 'an object of its own: culled')
})

test('a copy that fades is centred on its whole copy’s centre, its box and its sphere holding its mesh; any other on its box', () => {
  const plain = written({ world, field, asset: 0, instance: 0, flags: 0 }).bounds
  assert.deepEqual(centreOf(plain), [1000, 200, -3000])
  const copy = written({ world, field, asset: 0, instance: 0, flags: 0, cullCentre: [10, 5, -30] })
  assert.deepEqual(centreOf(copy.bounds), [1000, 500, -3000], 'the copy’s centre, 5 m up')
  // The mesh, 0 to 400 cm up, held about 500 cm: half extents of 100, 500 and 100.
  assert.deepEqual([...copy.bounds.subarray(8, 11)], [100, 500, 100])
  assert.equal(copy.bounds[7], Math.fround(Math.sqrt(100 ** 2 + 500 ** 2 + 100 ** 2)))
})

test('the tracker names a copy that fades by its whole copy’s centre in the world, and writes every record of a draw distance again at a new scale', () => {
  const tracker = createObjectTracker(new Map([[0, [unitField]]]), atlas)
  const rows = createPlacementRows(2)
  seatInstanceData(rows, 0, 0.5, 3, [0, 2, 0])
  seatInstanceData(rows, 1, 0.5, 0)
  const copy: Root = { ...rootAt(4), placement: { rows, index: 0 } },
    still: Root = { ...rootAt(8), placement: { rows, index: 1 } },
    drawn: Root = { ...rootAt(12), drawDistance: { min: 0, max: 50 } }
  const roots = [copy, still, drawn]
  tracker.sync(roots, () => false, 0, 1e9)
  tracker.takeUpload()
  const rankOf = (root: Root) => tracker.objects.findIndex((entry) => entry.root === root)
  assert.deepEqual(
    Array.from(tracker.sourceOf(rankOf(copy)).cullCentre!),
    [4, 2, 0],
    'carried by its world',
  )
  assert.equal(tracker.sourceOf(rankOf(still)).cullCentre, undefined, 'a copy of no fade group')
  tracker.drawScale(1, true)
  assert.deepEqual([...tracker.takeUpload()], [], 'the scale it was written at: nothing')
  tracker.drawScale(2, true)
  assert.deepEqual([...tracker.takeUpload()], [rankOf(drawn)], 'the one that names a distance')
  assert.equal(tracker.sourceOf(rankOf(drawn)).drawScale, 2)
  tracker.drawScale(2, false)
  assert.deepEqual([...tracker.takeUpload()], [rankOf(drawn)], 'the instances’ cull turned off')
  assert.equal(tracker.sourceOf(rankOf(drawn)).instanceDrawDistances, false)
  // A copy given a fade group where it stands: the follow of its row moves its world's version
  // all the same (`followPlacementRows`, `worldMoved`), and its record is written about its centre.
  seatInstanceData(rows, 1, 0.5, 3, [0, 1, 0])
  ;(still as { worldAt: number }).worldAt = 1
  tracker.sync(roots, () => false, 0, 1e9)
  assert.deepEqual([...tracker.takeUpload()], [rankOf(still)])
  assert.deepEqual(Array.from(tracker.sourceOf(rankOf(still)).cullCentre!), [8, 1, 0])
})

test('another share of a voxel the surfaces are told off by writes every record again, once', () => {
  const tracker = createObjectTracker(new Map([[0, [unitField]]]), atlas)
  tracker.surfaceShare(0.25)
  tracker.sync([rootAt(4), rootAt(8)], () => false, 0, 1e9)
  assert.deepEqual([...tracker.takeUpload()], [0, 1])
  tracker.surfaceShare(0.25)
  assert.deepEqual([...tracker.takeUpload()], [], 'the share they were written at: nothing')
  tracker.surfaceShare(0.5)
  assert.deepEqual([...tracker.takeUpload()], [0, 1], 'still meshes too')
  assert.deepEqual([...tracker.takeUpload()], [])
})
