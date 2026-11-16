// A playing heterogeneous volume advances by the world's time, as Unreal's component ticks by the
// world's delta: none at the first image, none while the world is paused, a dilated second's worth
// under a dilation, never back; the real time, which runs on, read never. A volume plays on while
// its frame would move with the world's time — looping, or short of its end —: what the hold draws
// the view again for (`placeVolumes`, `State.animated`), known without copying the volume.
import test from 'node:test'
import assert from 'node:assert/strict'
import { placeVolumes, placementOf, playbackSeconds, type State } from './liveShadingState.ts'
import type { SparseVolumes } from './file/sparseVolumeLoad.ts'
import type { ResolvedHeterogeneousVolume } from '../../../../sdk-core/src/scene/heterogeneousVolume/contracts.ts'
import { WORLD_TIME } from '../../materials/graph/clocks.ts'

test('a playing volume advances by the world’s seconds since the last image that placed one', () => {
  const scene = { lastClock: NaN }
  // The image's clocks: the world's time, and the real one far ahead of it.
  const at = (time: number) => ({ time, realTime: time + 100 })
  assert.equal(playbackSeconds(scene, at(3), true), 0, 'the first image advances nothing')
  assert.equal(scene.lastClock, 3, 'the world’s time kept')
  assert.equal(
    playbackSeconds(scene, at(3), true),
    0,
    'a paused world: its time stood, the volume too',
  )
  assert.equal(playbackSeconds(scene, at(3.25), false), 0.25, 'a real second at a dilation of 0.25')
  assert.equal(scene.lastClock, 3, 'an image that placed none keeps the last')
  assert.equal(playbackSeconds(scene, at(2), true), 0, 'never back')
  scene.lastClock = 0
  assert.equal(
    playbackSeconds(scene, at(0.5), true),
    0.5,
    'a last advance at the world’s time 0 is one',
  )
})

const identity = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]
// Four frames of a volume of 4³ voxels.
const entry = { resolution: [4, 4, 4], frames: [0, 1, 2, 3].map(() => ({ matrix: identity })) }
const sparse = { volumeOfNode: () => entry } as unknown as SparseVolumes

/** A volume playing at 10 frames a second from `frame`, its four frames to the end, then `more`. */
const smoke = (frame: number, more: Partial<ResolvedHeterogeneousVolume> = {}) =>
  ({
    id: 'smoke',
    source: 1,
    matrix: identity,
    frame,
    frameRate: 10,
    startFrame: 0,
    endFrame: undefined,
    playing: true,
    looping: false,
    pivotAtCentroid: false,
    ...more,
  }) as ResolvedHeterogeneousVolume

/** A view's state whose volumes show no frame yet. */
const heldNone = () => ({ scene: { frames: new Map() }, animated: 0, placed: [] }) as unknown as State

test('a volume plays on while its frame moves with the world’s time: looping, or short of its end', () => {
  /** Whether a volume that starts where `frame` is, none shown yet, plays on. */
  const fresh = (frame: number, more?: Partial<ResolvedHeterogeneousVolume>) =>
    placementOf(heldNone(), sparse, smoke(frame, more), 0).moving
  assert.equal(fresh(1), true, 'playing, short of its end')
  assert.equal(fresh(3), false, 'at its end: it stands')
  assert.equal(fresh(3, { looping: true }), true, 'looping: it plays on')
  assert.equal(fresh(1, { playing: false }), false, 'stopped')
  assert.equal(fresh(1, { frameRate: 0 }), false, 'at no pace')
  assert.equal(fresh(1, { endFrame: 1 }), false, 'at the end it names')
})

test('the volumes a view places tell it the world’s time while one plays on, none once all stand', () => {
  const held = heldNone()
  placeVolumes(held, sparse, [smoke(3, { id: 'still' }), smoke(1)], 0)
  assert.equal(held.animated, WORLD_TIME, 'one plays on')
  // The world's time runs: the playing one reaches its end.
  placeVolumes(held, sparse, [smoke(3, { id: 'still' }), smoke(1)], 1)
  assert.equal(held.animated, 0, 'both at their end: the view asks nothing')
  placeVolumes(held, sparse, [smoke(1, { id: 'new' })], 0)
  assert.equal(held.animated, WORLD_TIME)
  placeVolumes(held, sparse, [], 0)
  assert.equal(held.animated, 0, 'none placed')
})

test('a placement never copies a volume, to carry on from the frame it showed nor to know whether it plays on', () => {
  let copies = 0
  // A copy lists the volume's own fields (`ownKeys`): the frame it showed is handed apart.
  const volume = new Proxy(smoke(1), {
    ownKeys(target) {
      copies++
      return Reflect.ownKeys(target)
    },
  })
  assert.equal(placementOf(heldNone(), sparse, volume, 0.05).moving, true)
  assert.equal(copies, 0)
})
