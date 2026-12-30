// What the writer of the poses tells of a placement whose pose moved, was lost or drew back (`sceneTracePoses.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { POSE_AT, POSE_MOVED } from './sceneTracePoseLayout.ts'
import { type PoseSource } from './poseSource.ts'
import { posesWriter } from './sceneTracePoses.ts'
import { trackOfKeys } from './bankTrack.fixture.ts'
import { KEYS_AN_IMAGE } from './trackReaches.ts'
import {
  SETS,
  WORDS,
  placement,
  sourceOf,
  sea,
  seaWriter,
  crowd,
} from './sceneTracePoses.fixture.ts'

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
  assert.equal(new Uint32Array(new Float32Array([water.read(-2)]).buffer)[0], 2, 'its waves alone')
})

// Second review of #1874, B and C (#1867): a placement that lost its pose — too small on the screen, or no room left — went back to its rest and
// was told still, its last light kept; and nothing told how far a pose reached at the last image. Red before: the word 0, no mover.
test('a placement that loses its pose is told moved for one image, with no place, and how far the pose reached', () => {
  const { words, image, writer } = crowd(3)
  image()
  assert.equal(writer.moving(), false, 'the first image has none before it')
  image([0, 2])
  assert.deepEqual(
    [...words().slice(0, 3)].map((word) => word >= POSE_MOVED),
    [false, true, false],
  )
  assert.equal(words()[1], POSE_MOVED, 'no pose there')
  assert.equal(new Float32Array(words().buffer)[3 + 1], 10, 'the reach it had')
  assert.ok(writer.moving())
  image([0, 2])
  assert.deepEqual([words()[1], writer.moving()], [0, false], 'at rest from there')
  image([])
  assert.deepEqual([...words().slice(0, 3)], [POSE_MOVED, 0, POSE_MOVED], 'the last ones too')
  image([])
  assert.deepEqual([[...words().slice(0, 3)], writer.moving()], [[0, 0, 0], false])
})

test('a pose that draws back is told with the reach it had, one that stretches with the reach it has', () => {
  const { writer, read, write } = seaWriter()
  sea.reach = 5
  write()
  Object.assign(sea, { reach: 1, world: 2 })
  write()
  // The word before the pose: the placement's reach.
  assert.deepEqual([read(-1), read(POSE_AT.reach), writer.moving()], [5, 1, true])
  Object.assign(sea, { reach: 7, world: 3 })
  write()
  assert.equal(read(-1), 7)
})

// Second review of #1874, A (#1867): the samples of the path tracer gathered through what stands for a track start over once its measure is whole.
// Red before: the same revision.
test('a track whose measure is whole is another pose for the samples gathered, not for the light', () => {
  const { device } = fakeDevice()
  const { root: one } = placement()
  // A clip too long for one image's keys, standing on one pose.
  const key = [0, 0, 0, 0, 0, 0, 1] as const
  const track = trackOfKeys(Array.from({ length: KEYS_AN_IMAGE }, () => [key, key]))
  const balls = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1])
  const root = { rayTracing: { deformation: { ...one.rayTracing!.deformation!, balls } } }
  const source: PoseSource = {
    ...sourceOf({ x: 0 }),
    trackOf: () => track,
    writePose: (...args) => (sourceOf({ x: 0 }).writePose(...args), 0),
  }
  const room = WORDS + SETS
  const table = device.createBuffer({
    size: (2 + room) * 4,
    usage: GPUBufferUsage.STORAGE | GPUBufferUsage.COPY_DST,
  })
  const writer = posesWriter(device, table, 0, 1, room)
  const image = () => (writer.write([root], [0], source), [writer.revision(), writer.stirred()])
  const [first, stirred] = image()
  const [whole, light] = image()
  assert.notEqual(whole, first)
  assert.equal(light, stirred, 'nothing moved')
  assert.deepEqual(image(), [whole, light], 'once')
})
