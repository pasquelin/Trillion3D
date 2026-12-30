// Review round 3, #2 (#1867): the nodes' reaches of a deformed placement are a pose's alone (`sceneTraceReaches.ts`), yet every image
// read every set of every posed placement and wrote every pose to the GPU, a crowd at rest included. The cost law, the reads of a
// placement's nodes' sets per image: 0 while its pose is the one it wrote last — wherever it now lies among the poses —, its sets once
// when it moves; and no write of the poses while none moved. Mutants, each red: the reaches measured at every image (reads at rest);
// the poses written at every image; the reaches kept where the pose moved (the table short of the new reach); a placement that moved
// among the poses left without its reaches.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { floats } from '../../../../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { POSE_AT } from './sceneTracePoseLayout.ts'
import { posesWithin } from './poseSource.ts'
import { posesWriter } from './sceneTracePoses.ts'
import {
  SETS,
  WORDS,
  placement,
  sourceOf,
  sea,
  seaWriter,
  crowd,
} from './sceneTracePoses.fixture.ts'

test('a placement at rest reads none of its nodes’ sets and writes nothing; one that moves reads them once', () => {
  const { device } = fakeDevice()
  const placements = 2,
    pose = { x: 1 },
    source = sourceOf(pose)
  const still = placement(),
    other = placement()
  const room = posesWithin([other.root, still.root], [0, 1], source, Infinity).room
  const table = device.createBuffer({
    size: (2 * placements + room) * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  let writes = 0
  const write = device.queue.writeBuffer.bind(device.queue)
  device.queue.writeBuffer = ((...args: Parameters<GPUQueue['writeBuffer']>) => {
    writes++
    write(...args)
  }) as GPUQueue['writeBuffer']
  const reachAt = (pose: number, set: number) =>
    floats((table as unknown as { data: Uint8Array }).data)[2 * placements + pose + WORDS + set]
  const writer = posesWriter(device, table, 0, placements, room)
  const alone = [{}, still.root]
  assert.equal(writer.revision(), 0, 'nothing posed yet')
  writer.write(alone, [1], source)
  const first = writer.revision()
  assert.notEqual(first, 0)
  assert.ok(still.reads.count > 0, 'its first pose measured')
  assert.ok(Math.abs(reachAt(0, 2) - 1) < 1e-3, `moved 1 m: ${reachAt(0, 2)}`)
  // At rest, image after image: no set read, nothing written.
  for (let image = 0; image < 3; image++) {
    still.reads.count = writes = 0
    writer.write(alone, [1], source)
    assert.equal(still.reads.count, 0, `image ${image}: its sets read`)
    assert.equal(writes, 0, `image ${image}: the table written`)
    assert.equal(writer.revision(), first, `image ${image}: said posed otherwise`)
  }
  // Its pose moves: its sets read once, the new reach written.
  pose.x = 2
  writer.write(alone, [1], source)
  assert.ok(still.reads.count > 0 && writes > 0)
  assert.notEqual(writer.revision(), first, 'a pose that moves is said')
  assert.ok(Math.abs(reachAt(0, 2) - 2) < 1e-3, `moved 2 m: ${reachAt(0, 2)}`)
  // Another placement joins before it: its pose lies further on, its reaches carried there, its sets not read.
  still.reads.count = 0
  writer.write([other.root, still.root], [0, 1], source)
  assert.equal(still.reads.count, 0, 'its sets read where it only moved among the poses')
  assert.ok(other.reads.count > 0, 'the one that joined is measured')
  for (let set = 0; set < SETS; set++)
    assert.ok(Math.abs(reachAt(WORDS + SETS, set) - 2) < 1e-3, `set ${set}`)
})

test('the poses past their share are left out, from the first that does not fit', () => {
  const source = sourceOf({ x: 1 })
  const roots = [placement().root, {}, placement().root, placement().root]
  const one = WORDS + SETS
  assert.deepEqual(posesWithin(roots, [0, 1, 2, 3], source, 3 * one), { count: 4, room: 3 * one })
  assert.deepEqual(posesWithin(roots, [0, 1, 2, 3], source, 3 * one - 1), {
    count: 3,
    room: 2 * one,
  })
})

test('the waves held stay where they were written last, their reach with them; the world goes on', () => {
  const { writer, read, write, wave } = seaWriter()
  write()
  sea.time = sea.world = 2
  write(true)
  assert.deepEqual([wave('phase'), read(POSE_AT.waveReach)], [1, 1])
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
  // Waves that swell move how far the whole reaches: they are waves still. Held as they fall, the boxes hold where they stand.
  sea.reach = 5
  sea.time = 3
  write()
  assert.deepEqual([read(POSE_AT.reach), writer.stirred()], [5, stirred])
  sea.reach = 1
  write(true)
  assert.equal(read(POSE_AT.reach), 5)
})

// Review of #1874, #2 (#1867): the waves of a still view were held whole, so a water given other settings stayed the old one for the path
// tracer, for as long as the view stood still. Held by their phase alone. Red before: the amplitude 0.5 kept.
test('a water whose settings change is met as it is asked, the waves held or not, then held from there', () => {
  const { writer, read, write, wave } = seaWriter()
  write()
  const before = writer.revision()
  Object.assign(sea, { time: 2, amplitude: 3 })
  write(true)
  assert.deepEqual([wave('amplitude'), wave('phase'), read(POSE_AT.waveReach)], [3, 2, 2])
  assert.notEqual(writer.revision(), before, 'the samples start over once')
  sea.time = 4
  write(true)
  assert.deepEqual([wave('amplitude'), wave('phase')], [3, 2], 'held from there')
})

// Review of #1874, #5 (#1867): one placement that moved in a crowd at rest sent the poses of all. The cost law: the bytes sent by the
// placements that moved, whatever the crowd; and a placement whose record stands (`markOf`) not read at all. Red before: the whole room.
test('a crowd at rest around one that moves sends its pose alone, and reads no record that stands', () => {
  const far = 700
  const { poses, sent, reads, room, words, image } = crowd(1000, true)
  image()
  assert.ok(sent.bytes >= room * 4, 'every pose, once')
  image()
  assert.deepEqual([sent.bytes, reads.poses], [0, 0], 'at rest')
  Object.assign(poses[far], { x: 3, mark: 2 })
  image()
  assert.equal(reads.poses, 1, 'the record that moved')
  assert.ok(sent.bytes > 0 && sent.bytes < 2048, `${sent.bytes} of ${room * 4}`)
  const table = words()
  const at = 2000 + far * (WORDS + SETS)
  assert.equal(new Float32Array(table.buffer)[at + POSE_AT.palette + 3], 3, 'where it lies')
  // As a crowd whose records say nothing would have left it.
  const plain = crowd(1000)
  plain.image()
  plain.poses[far].x = 3
  plain.image()
  assert.deepEqual(table, plain.words())
})
