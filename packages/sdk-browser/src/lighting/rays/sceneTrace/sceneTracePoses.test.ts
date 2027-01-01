// #1867, the cost law of the poses in the scene trace's table: a placement at rest writes nothing and has no mesh posed; one that moves sends its own
// pose, whatever the crowd, and has its mesh posed once. Mutants, each red: the poses written at every image; every mesh posed at every image; a
// placement whose mesh lies elsewhere left with the old one.
import test from 'node:test'
import assert from 'node:assert/strict'
import { POSE_AT } from './sceneTracePoseLayout.ts'
import { posesWithin } from './poseSource.ts'
import { crowd, MESH, sea, seaWriter, sourceOf, TREE, WORDS } from './sceneTracePoses.fixture.ts'

test('a mesh is posed again where its pose is another or lies elsewhere, once', () => {
  const { poses, image, posed, words, room } = crowd(3)
  const meshOf = (rank: number) => words()[words()[rank] + POSE_AT.mesh]
  image()
  assert.deepEqual(posed(), [0, 1, 2], 'the first image')
  assert.deepEqual(
    [0, 1, 2].map(meshOf),
    [1, 2, 3].map((k) => 6 + room - k * MESH),
    'apart',
  )
  image()
  assert.deepEqual(posed(), [], 'at rest')
  poses[1].x = 2
  image()
  image()
  assert.deepEqual(posed(), [1], 'moved in an image that cast no ray')
  assert.deepEqual(posed(), [], 'once')
  image([1, 2])
  assert.deepEqual(posed(), [1, 2], 'the first gone, the others’ meshes lie where it was')
})

test('the poses past their share are left out, from the first that does not fit', () => {
  const source = sourceOf({ x: 1 })
  const roots = [{ rayTracing: TREE }, {}, { rayTracing: TREE }, { rayTracing: TREE }]
  const one = WORDS + MESH
  assert.deepEqual(posesWithin(roots, [0, 1, 2, 3], source, 3 * one), { count: 4, room: 3 * one })
  assert.deepEqual(posesWithin(roots, [0, 1, 2, 3], source, 3 * one - 1), {
    count: 3,
    room: 2 * one,
  })
})

test('the waves held stay where they were written last, the world goes on', () => {
  const { writer, read, write, wave } = seaWriter()
  write()
  sea.time = sea.world = 2
  write(true)
  assert.equal(wave('phase'), 1)
  assert.equal(read(POSE_AT.palette), 2, 'its world')
  const held = writer.revision()
  const stirred = writer.stirred()
  assert.equal(stirred, held, 'its world is no wave')
  write(true)
  assert.equal(writer.revision(), held, 'nothing moved')
  write()
  assert.equal(wave('phase'), 2)
  assert.notEqual(writer.revision(), held)
  assert.equal(writer.stirred(), stirred, 'the waves alone moved')
})

// Review of #1874, #2 (#1867): the waves of a still view were held whole, so a water given other settings stayed the old one for the path
// tracer, for as long as the view stood still. Held by their phase alone. Red before: the amplitude 0.5 kept.
test('a water whose settings change is met as it is asked, the waves held or not, then held from there', () => {
  const { writer, write, wave } = seaWriter()
  write()
  const before = writer.revision()
  Object.assign(sea, { time: 2, amplitude: 3 })
  write(true)
  assert.deepEqual([wave('amplitude'), wave('phase')], [3, 2])
  assert.notEqual(writer.revision(), before, 'the samples start over once')
  sea.time = 4
  write(true)
  assert.deepEqual([wave('amplitude'), wave('phase')], [3, 2], 'held from there')
})

// Review of #1874, #5 (#1867): one placement that moved in a crowd at rest sent the poses of all. The cost law: the bytes sent by the
// placements that moved, whatever the crowd; and a placement whose record stands (`markOf`) not read at all. Red before: the whole room.
test('a crowd at rest around one that moves sends its pose alone, and reads no record that stands', () => {
  const far = 700
  const { poses, sent, reads, words, image } = crowd(1000, true)
  image()
  assert.ok(sent.bytes >= 1000 * WORDS * 4, 'every pose, once')
  image()
  assert.deepEqual([sent.bytes, reads.poses], [0, 0], 'at rest')
  Object.assign(poses[far], { x: 3, mark: 2 })
  image()
  assert.equal(reads.poses, 1, 'the record that moved')
  assert.ok(sent.bytes > 0 && sent.bytes < 2048, `${sent.bytes} sent`)
  const table = words()
  const at = 2000 + far * WORDS
  assert.equal(new Float32Array(table.buffer)[at + POSE_AT.palette + 3], 3, 'where it lies')
  // As a crowd whose records say nothing would have left it.
  const plain = crowd(1000)
  plain.image()
  plain.poses[far].x = 3
  plain.image()
  assert.deepEqual(table, plain.words())
})
