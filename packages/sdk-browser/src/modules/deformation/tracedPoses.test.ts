// #1867, the poses of the deformed placements in the scene trace's table (`sceneTracePoses.ts`): each image, a skinned and morphed
// placement's palette and weights of this frame as its record holds them (`frameRecords.ts`, `layout.ts`), its reach, and nothing for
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
import { createDeformationFrame } from './frame.ts'
import { deformedOf } from './source.ts'
import { WaterSurface } from '../../../../sdk-core/src/fluids/waterSurface.ts'
import { POSE_AT, poseWordsOf } from '../../lighting/rays/sceneTrace/sceneTracePoseLayout.ts'
import { posesWriter } from '../../lighting/rays/sceneTrace/sceneTracePoses.ts'
import { posesWithin } from '../../lighting/rays/sceneTrace/poseSource.ts'
import { trackOfKeys, type BankKey } from '../../lighting/rays/sceneTrace/bankTrack.fixture.ts'

const SHAPE = { joints: 2, targets: 1, waves: 0 }
const TRACK = { joints: 3, targets: 0, waves: 0 }
/** A tree that deforms, its nodes sharing one set that names nothing. */
const deforms = {
  rayTracing: {
    deformation: { sets: 1, nodeSets: new Uint32Array([1, 0, 0, 0]), balls: new Float32Array(12) },
  },
}
const rigid = { rayTracing: {} }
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
  r.reach[1] = 0.25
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
  // The pose, then a float a set of its tree's nodes: its one set's reach.
  assert.equal(room, poseWordsOf(SHAPE.joints, SHAPE.targets) + 1)
  const at = 4,
    { device, table, writes, read } = noted(at + 3 + room)
  const write = posesWriter(device, table, at, 3, room)
  write.write(roots, every(roots), source)
  const table1 = read()
  assert.deepEqual(
    [...table1.slice(at, at + 3)],
    [0, 3, 0],
    'the skinned placement names its pose, the rigid ones none',
  )
  const pose = table1.slice(at + 3, at + 3 + room)
  const floats = new Float32Array(pose.buffer, pose.byteOffset, pose.length)
  assert.deepEqual([...pose.slice(0, POSE_AT.reach)], [SHAPE.joints, SHAPE.targets])
  assert.equal(floats[POSE_AT.reach], 0.25, 'its reach')
  const weight = POSE_AT.palette + palette.length
  assert.deepEqual([...floats.slice(POSE_AT.palette, weight)], [...palette], "this frame's palette")
  assert.equal(floats[weight], 0.75, "this frame's weight")
  assert.deepEqual(writes, [
    [at + 1, at + 2],
    [at + 3, at + 3 + room],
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
  assert.equal(room, poseWordsOf(TRACK.joints, 0) + 1)
  const { device, table, read } = noted(4 + room)
  const write = posesWriter(device, table, 0, 4, room)
  write.write(roots, every(roots), source)
  const pose = read().slice(4, 4 + room)
  assert.deepEqual([...pose.slice(0, POSE_AT.reach)], [TRACK.joints, 0])
  const { [POSE_AT.reach]: reach } = new Float32Array(pose.buffer, pose.byteOffset, 4)
  assert.ok(reach >= 0.5 && reach < 0.501, `the track's reach: ${reach}`)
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
  assert.deepEqual(copies, [[track, 4 + POSE_AT.palette, TRACK.joints * PALETTE_FLOATS]])
})

// Review #1: a root that can play a bank's track but plays none reads its own record (`bankedRoots.ts`, `named` gives its own entry):
// the CPU wrote that record, its weights after its palette's two frames (`recordLayout`). Mutant, red: such a root taken as GPU-posed —
// its palette and weights left unwritten, a copy of its palette's and weights' floats in one run off the pool (its weights read where
// the last frame's palette lies), the track's reach.
test('an idle bank root with morph targets is posed off its own record by the CPU: its palette, its weights, its own reach', () => {
  const r = deformationRecords()
  appendRecords(r, [{ shape: SHAPE } as unknown as Deformed])
  const at = r.bases[0] - 1,
    layout = recordLayout(SHAPE)
  r.words[at + RECORD_WORD.kinds] = KIND_SKIN | KIND_MORPH
  const palette = Float32Array.from({ length: SHAPE.joints * PALETTE_FLOATS }, (_, k) => k + 0.5)
  r.block.set(palette, at + layout.palette)
  r.block.fill(-1, at + layout.palette + palette.length, at + layout.weights)
  r.block.set([0.75, 0.125], at + layout.weights)
  r.reach[0] = 0.25
  const source = tracedPoseSource({
    frame: r,
    entryOf: () => 0,
    tracks: { named: () => 0, trackOf: () => played },
    base: BASE,
  })
  const roots = [deforms]
  const room = posesWithin(roots, every(roots), source, Infinity).room
  const { device, table, read } = noted(1 + room)
  const write = posesWriter(device, table, 0, 1, room)
  write.write(roots, every(roots), source)
  const pose = read().slice(1, 1 + room)
  const floats = new Float32Array(pose.buffer, pose.byteOffset, pose.length)
  assert.equal(floats[POSE_AT.reach], 0.25, 'its own reach, not the track’s')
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

// Review #1 and #4: how far a pose's waves move a vertex is written for every pose, 0 for one without waves — the poses' buffer is
// reused from one image to the next, and the walk reads it whatever the waves —, and is the frame's own measure of it. Mutants, each
// red: written only with waves (a pose without them keeps the last image's float); measured again by another formula.
test('a pose writes how far its waves reach, 0 without waves, the frame’s own measure with them', () => {
  const garbage = () => {
    const words = new Uint32Array(64).fill(0x40e00000) // 7.0 as a float
    return { words, floats: new Float32Array(words.buffer) }
  }
  const { source } = posed()
  const still = garbage()
  source.writePose(1, true, still.words, still.floats, 0)
  assert.equal(still.floats[POSE_AT.waveReach], 0, 'no waves, no reach: never the last image’s')
  const surface = new WaterSurface({
    level: 0,
    waves: [{ direction: [1, 0], wavelength: 8, amplitude: 0.5, steepness: 0.2 }],
  })
  const world = { elements: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]) }
  const frame = createDeformationFrame([deformedOf({ waves: surface }, undefined, world)!])
  frame.update()
  const waved = tracedPoseSource({
    frame,
    entryOf: () => 0,
    tracks: { named: () => undefined, trackOf: () => undefined },
    base: 0,
  })
  const pose = garbage()
  waved.writePose(0, false, pose.words, pose.floats, 0)
  assert.equal(pose.words[POSE_AT.waves], 1)
  assert.equal(pose.floats[POSE_AT.waveReach], Math.fround(frame.waveReach[0]))
  assert.ok(frame.waveReach[0] > 0)
})
