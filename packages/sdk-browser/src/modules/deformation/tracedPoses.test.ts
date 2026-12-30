// #1867, the poses of the deformed placements in the scene trace's table (`sceneTracePoses.ts`): each image, a skinned and morphed
// placement's palette and weights of this frame as its record holds them (`frameRecords.ts`, `layout.ts`), and nothing for
// a rigid one; a placement that plays a bank's track has its palette copied from the float pool, where the GPU posed it. Mutants, each
// red: the last frame's palette or weights taken; a pose written for a rigid placement; the placements' words or poses written again
// though unchanged; a word of a placement pointing at another's pose; a played track's palette read off the CPU's block (zeros).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { words } from '../../../../../tests/kit/fakeDevice/fakeBuffers.ts'
import { PALETTE_FLOATS } from '../../../../sdk-core/src/world/animation/engine.ts'
import { appendRecords, deformationRecords } from './frameRecords.ts'
import type { Deformed } from './frame.ts'
import { KIND_MORPH, KIND_SKIN, RECORD_WORD, recordLayout } from './layout.ts'
import { tracedPoseSource } from './tracedPoses.ts'
import { POSE_AT, poseWordsOf } from '../../lighting/rays/sceneTrace/sceneTracePoseLayout.ts'
import { posesWriter } from '../../lighting/rays/sceneTrace/sceneTracePoses.ts'
import { posesWithin } from '../../lighting/rays/sceneTrace/poseSource.ts'
import { MESH, RIGID_TREE, TREE } from '../../lighting/rays/sceneTrace/sceneTracePoses.fixture.ts'
import { trackOfKeys, type BankKey } from '../../lighting/rays/sceneTrace/bankTrack.fixture.ts'

const SHAPE = { joints: 2, targets: 1, waves: 0 }
const TRACK = { joints: 3, targets: 0, waves: 0 }
const deforms = { rayTracing: TREE },
  rigid = { rayTracing: RIGID_TREE }
/** Every rank of `roots`: each may have a pose. */
const every = (roots: readonly unknown[]) => roots.map((_, rank) => rank)
/** The track root 3 plays: every joint 0.5 m along x, all along. */
const played = trackOfKeys([
  Array.from({ length: TRACK.joints }, (): BankKey => [0.5, 0, 0, 0, 0, 0, 1]),
])
/** Where the block lies in the float pool. */
const BASE = 1000

/** Records of four placements — none, a skinned and morphed one at a pose, none, then a track's record —, the pose's palette and
 *  weight, this frame's then the last one's; root 3 plays the track (`bankTracks.ts`). */
function posed() {
  const r = deformationRecords()
  appendRecords(r, [
    null,
    { shape: SHAPE } as unknown as Deformed,
    null,
    { shape: TRACK, track: true } as unknown as Deformed,
  ])
  const at = r.bases[1] - 1
  const layout = recordLayout(SHAPE)
  r.words[at + RECORD_WORD.kinds] = KIND_SKIN | KIND_MORPH
  r.words[r.bases[3] - 1 + RECORD_WORD.kinds] = KIND_SKIN
  const palette = Float32Array.from({ length: SHAPE.joints * PALETTE_FLOATS }, (_, k) => k + 0.5)
  r.block.set(palette, at + layout.palette)
  r.block.fill(-1, at + layout.palette + palette.length, at + layout.weights)
  r.block.set([0.75, 0.125], at + layout.weights)
  const source = tracedPoseSource({
    frame: r,
    entryOf: (rank) => (rank === 3 ? -1 : rank),
    tracks: { named: (rank) => (rank === 3 ? 3 : undefined), trackOf: () => played },
    base: BASE,
  })
  return { source, palette, track: BASE + r.bases[3] - 1 + recordLayout(TRACK).palette }
}

/** A device whose table's writes are noted, word ranges `[from, to)`. */
function noted(size: number) {
  const { device } = fakeDevice()
  const table = device.createBuffer({
    size: size * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const writes: [number, number][] = []
  const write = device.queue.writeBuffer.bind(device.queue)
  device.queue.writeBuffer = ((buffer, offset, data, dataOffset, length) => {
    // A view's lengths are its elements, a buffer's its bytes.
    const count = ArrayBuffer.isView(data)
      ? (length ?? (data as Uint32Array).length - (dataOffset ?? 0))
      : length! / 4
    writes.push([offset / 4, offset / 4 + count])
    write(buffer, offset, data, dataOffset, length)
  }) as GPUQueue['writeBuffer']
  return {
    device,
    table,
    writes,
    read: () => words((table as unknown as { data: Uint8Array }).data),
  }
}

test("a deformed placement's pose is this frame's palette and weights of its record, a rigid one none", () => {
  const { source, palette } = posed()
  const roots = [rigid, deforms, rigid]
  const room = posesWithin(roots, every(roots), source, Infinity).room
  assert.equal(room, poseWordsOf(SHAPE.joints, SHAPE.targets) + MESH)
  const at = 4,
    { device, table, writes, read } = noted(at + 6 + room)
  const write = posesWriter(device, table, at, 3, room)
  write.write(roots, every(roots), source)
  const table1 = read()
  assert.deepEqual(
    [...table1.slice(at, at + 3)],
    [0, 6, 0],
    'the skinned placement names its pose, the rigid ones none',
  )
  const pose = table1.slice(at + 6, at + 6 + room)
  const floats = new Float32Array(pose.buffer, pose.byteOffset, pose.length)
  assert.deepEqual([...pose.slice(0, 3)], [SHAPE.joints, SHAPE.targets, 0])
  assert.equal(pose[POSE_AT.mesh], 6 + room - MESH, 'its posed mesh, at the end of the room')
  const weight = POSE_AT.palette + palette.length
  assert.deepEqual([...floats.slice(POSE_AT.palette, weight)], [...palette], "this frame's palette")
  assert.equal(floats[weight], 0.75, "this frame's weight")
  assert.deepEqual(writes, [
    [at + 1, at + 2],
    [at + 6, at + 6 + room - MESH],
  ])
  writes.length = 0
  write.write(roots, every(roots), source)
  assert.deepEqual(writes, [], 'nothing again while its pose and its placement stand')
})

test('placements of rigid trees, or deformed ones with no record, write nothing', () => {
  const { source } = posed()
  const { device, table, writes } = noted(16)
  const write = posesWriter(device, table, 0, 3, 0)
  assert.equal(posesWithin([rigid, rigid], [0, 1], source, Infinity).room, 0)
  write.write([rigid, rigid, rigid], [0, 1, 2], source)
  write.write([deforms, rigid, deforms], [0, 1, 2], source)
  assert.deepEqual(writes, [])
})

test("a placement that plays a bank's track has its palette copied from the float pool, where the GPU posed it", () => {
  const { source, track } = posed()
  const roots = [rigid, rigid, rigid, deforms]
  const room = posesWithin(roots, every(roots), source, Infinity).room
  assert.equal(room, poseWordsOf(TRACK.joints, 0) + MESH)
  const { device, table, read } = noted(8 + room)
  const write = posesWriter(device, table, 0, 4, room)
  write.write(roots, every(roots), source)
  const pose = read().slice(8, 8 + room)
  assert.deepEqual([...pose.slice(0, 3)], [TRACK.joints, 0, 0])
  // The table holds the same words, but the GPU's palette is another once the track goes on: said so.
  const before = write.revision()
  write.write(roots, every(roots), source)
  assert.equal(write.revision(), before, 'a paused track')
  played.poseMark = 1
  write.write(roots, every(roots), source)
  assert.notEqual(write.revision(), before, 'a track that goes on')
  const copies: number[][] = []
  const encoder = {
    copyBufferToBuffer: (
      _from: GPUBuffer,
      at: number,
      _to: GPUBuffer,
      into: number,
      bytes: number,
    ) => copies.push([at / 4, into / 4, bytes / 4]),
  } as unknown as GPUCommandEncoder
  write.copy(encoder, {} as GPUBuffer)
  assert.deepEqual(copies, [[track, 8 + POSE_AT.palette, TRACK.joints * PALETTE_FLOATS]])
})

// Review #1: a root that can play a bank's track but plays none reads its own record (`bankedRoots.ts`, `named` gives its own entry):
// the CPU wrote that record, its weights after its palette's two frames (`recordLayout`). Mutant, red: such a root taken as GPU-posed —
// its palette and weights left unwritten, a copy of its palette's and weights' floats in one run off the pool (its weights read where
// the last frame's palette lies).
test('an idle bank root with morph targets is posed off its own record by the CPU: its palette, its weights', () => {
  const r = deformationRecords()
  appendRecords(r, [{ shape: SHAPE } as unknown as Deformed])
  const at = r.bases[0] - 1,
    layout = recordLayout(SHAPE)
  r.words[at + RECORD_WORD.kinds] = KIND_SKIN | KIND_MORPH
  const palette = Float32Array.from({ length: SHAPE.joints * PALETTE_FLOATS }, (_, k) => k + 0.5)
  r.block.set(palette, at + layout.palette)
  r.block.fill(-1, at + layout.palette + palette.length, at + layout.weights)
  r.block.set([0.75, 0.125], at + layout.weights)
  const source = tracedPoseSource({
    frame: r,
    entryOf: () => 0,
    tracks: { named: () => 0, trackOf: () => played },
    base: BASE,
  })
  const roots = [deforms]
  const room = posesWithin(roots, every(roots), source, Infinity).room
  const { device, table, read } = noted(2 + room)
  const write = posesWriter(device, table, 0, 1, room)
  write.write(roots, every(roots), source)
  const pose = read().slice(2, 2 + room)
  const floats = new Float32Array(pose.buffer, pose.byteOffset, pose.length)
  const weight = POSE_AT.palette + palette.length
  assert.deepEqual(
    [...floats.slice(POSE_AT.palette, weight)],
    [...palette],
    'its palette, by the CPU',
  )
  assert.equal(floats[weight], 0.75, 'its weight, by the CPU')
  const copies: number[][] = []
  write.copy(
    {
      copyBufferToBuffer: (...args: number[]) => copies.push(args),
    } as unknown as GPUCommandEncoder,
    {} as GPUBuffer,
  )
  assert.deepEqual(copies, [], 'nothing copied off the pool')
})
