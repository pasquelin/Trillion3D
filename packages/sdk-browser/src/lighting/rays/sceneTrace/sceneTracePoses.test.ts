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
import { NODE_SET_AT } from '../../../../../sdk-core/src/lighting/rayTracingDeformationNodes.ts'
import { shifted } from './sceneTraceDeform.fixture.ts'
import { POSE_AT, poseWordsOf } from './sceneTracePoseLayout.ts'
import { posesWithin, type PosedRoot, type PoseSource } from './poseSource.ts'
import { posesWriter } from './sceneTracePoses.ts'

const NODES = 3
/** The words of the one joint's pose. */
const WORDS = poseWordsOf(1, 0)

/** A deformed placement of `NODES` nodes, each naming joint 0, whose ball at rest is the unit ball about the origin; its sets'
 *  words read counted in `reads`. */
function placement() {
  const sets = new Uint32Array(NODES + NODES * (NODE_SET_AT.items + 1))
  for (let n = 0; n < NODES; n++) {
    const at = NODES + n * (NODE_SET_AT.items + 1)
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
  const root: PosedRoot = { rayTracing: { deformation: { nodes: NODES, nodeSets, balls } } }
  return { root, reads }
}

/** Every placement posed by its one joint moved `pose.x` along x, reaching 10 m as a whole. */
function sourceOf(pose: { x: number }): PoseSource {
  return {
    trackOf: () => undefined,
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
  const reachAt = (pose: number, node: number) =>
    floats((table as unknown as { data: Uint8Array }).data)[placements + pose + WORDS + node]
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
  for (let node = 0; node < NODES; node++)
    assert.ok(Math.abs(reachAt(WORDS + NODES, node) - 2) < 1e-3, `node ${node}`)
})

test('the poses past their share are left out, from the first that does not fit', () => {
  const source = sourceOf({ x: 1 })
  const roots = [placement().root, {}, placement().root, placement().root]
  const one = WORDS + NODES
  assert.deepEqual(posesWithin(roots, [0, 1, 2, 3], source, 3 * one), { count: 4, room: 3 * one })
  assert.deepEqual(posesWithin(roots, [0, 1, 2, 3], source, 3 * one - 1), {
    count: 3,
    room: 2 * one,
  })
})

test('the waves held stay those written last, their reach with them; the world goes on', () => {
  const { device } = fakeDevice()
  const words = poseWordsOf(0, 0, 1)
  let time = 1,
    reach = 0
  const source: PoseSource = {
    trackOf: () => undefined,
    poseWords: () => words,
    writePose(_rank, _deforms, out, poseFloats, o) {
      out.set([0, 0], o)
      out[o + POSE_AT.waves] = 1
      poseFloats.fill(time, o + POSE_AT.palette, o + words)
      poseFloats[o + POSE_AT.waveReach] = time
      poseFloats[o + POSE_AT.reach] = reach
      return -1
    },
  }
  const table = device.createBuffer({
    size: (1 + words) * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const writer = posesWriter(device, table, 0, 1, words)
  const read = (at: number) => floats((table as unknown as { data: Uint8Array }).data)[1 + at]
  const roots = [{ rayTracing: {} }]
  writer.write(roots, [0], source)
  time = 2
  writer.write(roots, [0], source, true)
  assert.deepEqual([read(words - 1), read(POSE_AT.waveReach)], [1, 1])
  assert.equal(read(POSE_AT.palette), 2, 'its world')
  const held = writer.revision()
  const stirred = writer.stirred()
  assert.equal(stirred, held, 'its world is no wave')
  writer.write(roots, [0], source, true)
  assert.equal(writer.revision(), held, 'nothing moved')
  writer.write(roots, [0], source)
  assert.equal(read(words - 1), 2)
  assert.notEqual(writer.revision(), held)
  assert.equal(writer.stirred(), stirred, 'the waves alone moved')
  // Waves that swell move how far the whole reaches: they are waves still. Held as they fall, the boxes hold where they stand.
  reach = 5
  writer.write(roots, [0], source)
  assert.deepEqual([read(POSE_AT.reach), writer.stirred()], [5, stirred])
  reach = 1
  writer.write(roots, [0], source, true)
  assert.equal(read(POSE_AT.reach), 5)
})
