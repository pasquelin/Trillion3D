// The shadows' casters at a compaction of the session's ranks (`casterRanks.ts`): the mobility keeps
// each placement's state at its new rank, its arrivals with it, the placements' buffer and the diff's
// memory are copied there run by run, and what the diff follows follows them — the room the
// placement let go leaves is unseen, nothing arrives again, no page is staled.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { FakeBuffer } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { createWebgpuLightState } from '../../../frame/backend/state/lights.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { MOBILITY_OFTEN_MOVING } from '../mobilityBits.ts'
import { holdCasterRanks } from './casterRanks.ts'
import { CAST_STATE_WORDS, createCastChanges, ensureCastState } from './castChanges.ts'
import { ROOT_SECTION, rootWordsLength } from './rootWordsWgsl.ts'
import type { RootWordsSource } from './rootWords.ts'
import { renumberHeld, renumberingOf } from '../../../placement/ranks/rankMap.ts'

/** Placement `rank`'s pose: the identity, moved `rank` along x. */
function poseOf(rank: number) {
  const pose = new Float64Array(16)
  pose[0] = pose[5] = pose[10] = pose[15] = 1
  pose[12] = rank
  return pose
}

/** The words a fake buffer holds. */
const wordsOf = (buffer: GPUBuffer | undefined) => {
  const { data } = buffer as unknown as FakeBuffer
  return new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4)
}

/** Four placements, the last often moving, the third posed by its own move and following a parent
 *  slot; their words on the GPU, each section's word of placement `w` `100 × section + w + 1`, and
 *  the diff's memory of each its rank plus one, in every word. */
function fourPlacements() {
  const { device } = fakeDevice()
  const lights = createWebgpuLightState(),
    layout = {}
  holdCasterRanks({ layout, lights } as unknown as WebgpuPagesRuntime)
  const { mobility } = lights
  mobility.ensure(4, poseOf)
  mobility.writeRoots(() => {}, {
    castFlags: (rank) => (rank === 3 ? MOBILITY_OFTEN_MOVING : 0),
    disableSq: (rank) => rank + 1,
  })
  mobility.follow(2, 0)
  mobility.move(2, poseOf(9), true)
  // Their arrivals sent: the buffer the diff reads holds them.
  mobility.sendArrivals(true, () => {})
  const room = mobility.words.length,
    sections = Object.values(ROOT_SECTION)
  const planted = new Uint32Array(rootWordsLength(room))
  for (const section of sections)
    for (let w = 0; w < 4; w++) planted[section * room + w] = 100 * section + w + 1
  planted[planted.length - 1] = 4
  const usage = GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST | GPUBufferUsage.COPY_SRC
  lights.rootWords = device.createBuffer({ size: planted.byteLength, usage })
  device.queue.writeBuffer(lights.rootWords, 0, planted)
  lights.mobilitySource = { device, count: 4 } as RootWordsSource
  const casts = (lights.casts = createCastChanges(device))
  ensureCastState(casts, device, 4)
  const state = new Uint32Array(casts.stateRoots * CAST_STATE_WORDS)
  for (let w = 0; w < 4; w++) state.fill(w + 1, w * CAST_STATE_WORDS, (w + 1) * CAST_STATE_WORDS)
  device.queue.writeBuffer(casts.state!, 0, state)
  casts.followedRoots = casts.stateFollowedRoots = 4
  casts.named.whole = false
  casts.named.ranks.mark(3)
  return { lights, layout, mobility, casts, room, sections }
}

test('the casters keep every placement that stays at its new rank, on the CPU and on the GPU', () => {
  const { lights, layout, mobility, casts, room, sections } = fourPlacements()
  const words = lights.rootWords,
    state = casts.state
  assert.equal(mobility.arrivals[0], 0b1111, 'the four arrived')
  // The second placement let go.
  const none = renumberingOf(0, () => true)
  renumberHeld(layout, { roots: renumberingOf(4, (old) => old !== 1), packed: none, items: none })
  assert.equal(mobility.count, 3)
  assert.deepEqual(
    [0, 1, 2, 3].map((rank) => mobility.moves(rank)),
    [false, true, true, false],
    'the moved one and the often moving one, at their new ranks; the room past them still',
  )
  assert.ok(mobility.holds(1, poseOf(9)) && !mobility.holds(1, poseOf(1)), 'its pose with it')
  assert.deepEqual(Array.from(mobility.disable.subarray(0, 4)), [1, 3, 4, 0])
  assert.equal(mobility.words[2] & MOBILITY_OFTEN_MOVING, MOBILITY_OFTEN_MOVING)
  assert.equal(mobility.arrivals[0], 0b111, 'the arrivals with their placements')
  const sent: number[][] = []
  mobility.sendArrivals(false, (first, bits) => void sent.push([first, ...bits]))
  assert.deepEqual(sent, [[0, 0b111]], 'every word of them sent again')
  // The GPU's tables, made anew and copied run by run: the old ones go after the frame.
  assert.ok(lights.rootWords !== words && casts.state !== state)
  const placed = wordsOf(lights.rootWords)
  for (const section of sections)
    assert.deepEqual(
      Array.from(placed.subarray(section * room, section * room + 4)),
      [1, 3, 4].map((w) => 100 * section + w).concat(0),
      `section ${section}`,
    )
  assert.equal(placed[placed.length - 1], 3, 'the count that stays')
  assert.equal(lights.mobilitySource!.count, 3)
  const memory = wordsOf(casts.state)
  assert.deepEqual(
    [0, 1, 2, 3].map((w) => memory[w * CAST_STATE_WORDS + CAST_STATE_WORDS - 1]),
    [1, 3, 4, 0],
    'what the diff remembers of each, the room let go unseen',
  )
  assert.deepEqual([casts.followedRoots, casts.stateFollowedRoots], [3, 3])
  assert.deepEqual(Array.from(casts.named.ranks.take()), [2], 'the walk it owes, at its new rank')
})
