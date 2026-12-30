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
import { WAVE_FIELDS, WAVE_FLOATS } from '../../../../../sdk-core/src/fluids/waves.ts'
import { NODE_SET_AT } from '../../../../../sdk-core/src/lighting/rayTracingDeformationNodes.ts'
import { shifted } from './sceneTraceDeform.fixture.ts'
import { POSE_AT, POSE_MOVED, poseWordsOf } from './sceneTracePoseLayout.ts'
import { posesWithin, type PosedRoot, type PoseSource } from './poseSource.ts'
import { posesWriter } from './sceneTracePoses.ts'

const SETS = 3
/** The words of the one joint's pose. */
const WORDS = poseWordsOf(1, 0)

/** A deformed placement whose nodes share `SETS` sets, each naming joint 0, whose ball at rest is the unit ball about the origin; its sets'
 *  words read counted in `reads`. */
function placement() {
  const sets = new Uint32Array(SETS + SETS * (NODE_SET_AT.items + 1))
  for (let n = 0; n < SETS; n++) {
    const at = SETS + n * (NODE_SET_AT.items + 1)
    sets[n] = at
    sets[at + NODE_SET_AT.joints] = 1
  }
  const reads = { count: 0 }
  const nodeSets = new Proxy(sets, {
    get(target, key) {
      if (typeof key === 'string' && /^\d+$/.test(key)) reads.count++
      return Reflect.get(target, key) as unknown
    },
  })
  const balls = new Float32Array([0, 0, 0, 1])
  const root: PosedRoot = { rayTracing: { deformation: { sets: SETS, nodeSets, balls } } }
  return { root, reads }
}

/** Every placement posed by its one joint moved `pose.x` along x, reaching 10 m as a whole. */
function sourceOf(pose: { x: number }): PoseSource {
  return {
    trackOf: () => undefined,
    markOf: () => undefined,
    poseWords: () => WORDS,
    writePose(_rank, _deforms, out, poseFloats, o) {
      out[o + POSE_AT.joints] = 1
      out[o + POSE_AT.targets] = 0
      poseFloats[o + POSE_AT.reach] = 10
      poseFloats.set(shifted(pose.x), o + POSE_AT.palette)
      return -1
    },
  }
}

test('a placement at rest reads none of its nodes’ sets and writes nothing; one that moves reads them once', () => {
  const { device } = fakeDevice()
  const placements = 2,
    pose = { x: 1 },
    source = sourceOf(pose)
  const still = placement(),
    other = placement()
  const room = posesWithin([other.root, still.root], [0, 1], source, Infinity).room
  const table = device.createBuffer({
    size: (placements + room) * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  let writes = 0
  const write = device.queue.writeBuffer.bind(device.queue)
  device.queue.writeBuffer = ((...args: Parameters<GPUQueue['writeBuffer']>) => {
    writes++
    write(...args)
  }) as GPUQueue['writeBuffer']
  const reachAt = (pose: number, set: number) =>
    floats((table as unknown as { data: Uint8Array }).data)[placements + pose + WORDS + set]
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

/** The one wave of a placement at the phase `sea.time`, `sea.amplitude` high, its world and how far it reaches. */
const sea = { time: 1, amplitude: 0.5, world: 1, reach: 0 }
const SEA_WORDS = poseWordsOf(0, 0, 1)
const seaSource: PoseSource = {
  trackOf: () => undefined,
  markOf: () => undefined,
  poseWords: () => SEA_WORDS,
  writePose(_rank, _deforms, out, poseFloats, o) {
    out.set([0, 0], o)
    out[o + POSE_AT.waves] = 1
    poseFloats.fill(sea.world, o + POSE_AT.palette, o + SEA_WORDS - WAVE_FLOATS)
    const fields = { dirX: 1, dirZ: 0, k: 2, amplitude: sea.amplitude, lateral: 0, phase: sea.time }
    poseFloats.set(
      WAVE_FIELDS.map((field) => fields[field]),
      o + SEA_WORDS - WAVE_FLOATS,
    )
    poseFloats[o + POSE_AT.waveReach] = sea.time
    poseFloats[o + POSE_AT.reach] = sea.reach
    return -1
  },
}

/** The writer of the one placement the sea carries, and the floats of its pose in the table. */
function seaWriter() {
  Object.assign(sea, { time: 1, amplitude: 0.5, world: 1, reach: 0 })
  const { device } = fakeDevice()
  const table = device.createBuffer({
    size: (1 + SEA_WORDS) * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const writer = posesWriter(device, table, 0, 1, SEA_WORDS)
  const read = (at: number) => floats((table as unknown as { data: Uint8Array }).data)[1 + at]
  const write = (hold = false) => writer.write([{ rayTracing: {} }], [0], seaSource, hold)
  const wave = (field: (typeof WAVE_FIELDS)[number]) =>
    read(SEA_WORDS - WAVE_FLOATS + WAVE_FIELDS.indexOf(field))
  return { writer, read, write, wave }
}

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

/** A crowd of `count` placements of one tree, each posed by its own `pose`, its writer and the bytes the last write sent. */
function crowd(count: number, marked = false) {
  const { device } = fakeDevice()
  const poses = Array.from({ length: count }, () => ({ x: 1, mark: 1 }))
  const one = placement()
  const reads = { poses: 0 }
  const source: PoseSource = {
    ...sourceOf({ x: 0 }),
    markOf: (rank) => (marked ? poses[rank].mark : undefined),
    writePose(rank, ...args) {
      reads.poses++
      return sourceOf(poses[rank]).writePose(rank, ...args)
    },
  }
  const roots = poses.map(() => one.root),
    ranks = roots.map((_, rank) => rank)
  const { room } = posesWithin(roots, ranks, source, Infinity)
  const table = device.createBuffer({
    size: (count + room) * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const write = device.queue.writeBuffer.bind(device.queue)
  const sent = { bytes: 0 }
  device.queue.writeBuffer = ((buffer, offset, data, from, size) => {
    sent.bytes += ArrayBuffer.isView(data) ? size! * 4 : size!
    write(buffer, offset, data, from, size)
  }) as GPUQueue['writeBuffer']
  const writer = posesWriter(device, table, 0, count, room)
  return {
    ...{ poses, sent, reads, room },
    words: () => new Uint32Array((table as unknown as { data: Uint8Array }).data.slice().buffer),
    image() {
      sent.bytes = reads.poses = 0
      writer.write(roots, ranks, source)
    },
  }
}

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
  const at = 1000 + far * (WORDS + SETS)
  assert.equal(new Float32Array(table.buffer)[at + POSE_AT.palette + 3], 3, 'where it lies')
  // As a crowd whose records say nothing would have left it.
  const plain = crowd(1000)
  plain.image()
  plain.poses[far].x = 3
  plain.image()
  assert.deepEqual(table, plain.words())
})

// Review of #1874, #3 (#1867): a placement's word says its pose moved since the last image, for the culling's word (`sceneCullWgsl.ts`):
// raised as it moves, down again once it stands; never by the first image, nor by waves alone. Red before: never raised.
test('a placement’s word says whether its pose moved since the last image, not whether its waves did', () => {
  const { poses, words, image } = crowd(2)
  const moved = () => [0, 1].map((rank) => words()[rank] >= POSE_MOVED)
  image()
  assert.deepEqual(moved(), [false, false], 'the first image')
  poses[1].x = 2
  image()
  assert.deepEqual(moved(), [false, true])
  image()
  assert.deepEqual(moved(), [false, false], 'it stands again')
  const water = seaWriter()
  water.write()
  sea.time = 2
  water.write()
  assert.equal(new Uint32Array(new Float32Array([water.read(-1)]).buffer)[0], 1, 'its waves alone')
})
