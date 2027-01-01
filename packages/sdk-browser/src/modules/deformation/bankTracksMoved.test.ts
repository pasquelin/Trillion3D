// Whether what a banked root draws changed at an image (`BankedRoot.moved`), which its shadows are
// told of by a change box (`followReach`) that the distant lamps' world watch reads
// (`distantFollow.ts`): while a track a root reads is posed otherwise than by the image before —
// playing, looping, its keys blended otherwise —, or a root reads another; never from the first
// image after every track it reads stands — finished, paused, stopped —, whatever the world's clock
// does. Red without it: no such answer, and the watch moved the distant lamps' stamp while the
// world's clock ran with any track joined, a finished one too.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  advanceBankClocks,
  createBankClock,
} from '../../../../sdk-core/src/world/animation/kit.fixture.ts'
import {
  bankTrack,
  type AnimationBanks,
  type BankTrack,
  type DecodedBanks,
} from '../../../../sdk-core/src/scene/core/animationBanks.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { IDENTITY_WORLD } from '../../session/host/matrixElements.ts'
import { createBankTracks, type BankVoter } from './bankTracks.ts'
import { createDeformationFrame } from './frame.ts'

/** The one view, from 5 units away under no projection's scale, drawing every root: a root under a
 *  screen size of 1000 rests there (`animates`). */
const VOTERS: BankVoter[] = [{ eye: [0, 0, 5], multiple2: 1, leftOut: undefined, skyAlone: false }]

/** One root playing the one track of a bank — a second long at 24 keys a second, looping where
 *  `looping` —, its clock owned under a scene of its own; the root reads the track where `read`
 *  (the track's result blocks shared with it), its rest pages else. `image` steps the world by each
 *  of its seconds, then draws an image as the deformation does (`playTracks`): whether what the
 *  root draws changed at it. */
function crowd(looping: boolean, read = true) {
  const decoded: DecodedBanks = {
    bakes: [{ joints: 1, frames: 25, inverseAt: 0, keysAt: 12, rate: 24 }],
    items: [
      {
        bake: 0,
        looping,
        position: 0,
        playRate: 1,
        minScreenSize: 0,
        mesh: 0,
        bounds: new Float64Array(6),
      },
    ],
    pool: new Float32Array(0),
  }
  const banks: AnimationBanks = { ...decoded, clock: createBankClock(decoded) }
  const scene = object.group(),
    owner = object.group()
  scene.add(owner)
  banks.clock.own(owner)
  const tracks = createBankTracks(createDeformationFrame())
  tracks.join(banks)
  const track = bankTrack(banks, 0)
  const root = {
    ...{ pages: [], localBox: new Float64Array(6), world: IDENTITY_WORLD },
  } as unknown as ClusterRoot<PageRec>
  const mesh: { bank?: BankTrack } = { bank: track }
  tracks.add(0, root, mesh, 1)
  if (read) tracks.shared.set(root.pages, new Map([[track, []]]))
  const settings = { scale: 1, blend: true, minScreenSize: -1 }
  const image = (...steps: number[]) => {
    for (const seconds of steps) advanceBankClocks(scene, seconds)
    tracks.write(settings.scale, settings.blend)
    const { poses } = tracks
    tracks.play(VOTERS, settings.minScreenSize)
    const moved = tracks.playing.some((banked) => banked.moved)
    assert.equal(tracks.poses > poses, moved, 'the count of the poses moves with them, and stands')
    return moved
  }
  return { image, owner, mesh, settings, track, tracks, root }
}

/** `count` images, each after one step of `seconds`. */
const images = (image: (...steps: number[]) => boolean, count: number, seconds = 0.25) =>
  Array.from({ length: count }, () => image(seconds))

test('a one-shot track moves what its root draws while it plays and stands from the first image after its last second; a looping one moves for ever', () => {
  // A step draws the second the one before reached: 0, 0.25, 0.5, 0.75, then the end, held.
  const once = crowd(false)
  assert.deepEqual(images(once.image, 8), [true, true, true, true, true, false, false, false])
  const looped = crowd(true)
  assert.deepEqual(images(looped.image, 12), new Array<boolean>(12).fill(true))
})

test('a paused clock shows its pending second once, then stands; resumed, it moves from the image its pose moves; a time scale of 0 stands as a pause', () => {
  const { image, settings } = crowd(true)
  assert.deepEqual(images(image, 3), [true, true, true])
  assert.deepEqual(images(image, 3, 0), [true, false, false], 'paused')
  assert.deepEqual(images(image, 2), [false, true], 'resumed: its first step draws the held second')
  settings.scale = 0
  assert.deepEqual(
    images(image, 4),
    [true, true, false, false],
    'the scale read from the next step on',
  )
})

test('steps between two images are seen as the image sees them: several (frames not drawn) move it once, none moves nothing; a clock whose owners are gone stands', () => {
  const once = crowd(false)
  assert.deepEqual(images(once.image, 3), [true, true, true])
  // The track ends while frames are not drawn: its clock's step before stands, its pose moved.
  assert.deepEqual([once.image(0.25, 0.25, 0.25, 0.25), once.image(0.25)], [true, false])
  const looped = crowd(true)
  assert.deepEqual(
    [looped.image(0.25), looped.image(0.25), looped.image(), looped.image()],
    [true, true, false, false],
  )
  looped.owner.destroy()
  assert.deepEqual(images(looped.image, 3), [false, false, false], 'its clock no longer steps')
})

test('every other way a root comes to draw another pose moves it once: its keys blended otherwise, its screen size, its mesh’s track; a track no root reads moves nothing', () => {
  const { image, settings, mesh, track } = crowd(false)
  images(image, 8)
  settings.blend = false
  assert.deepEqual([image(0.25), image(0.25)], [true, false], 'the keys no longer blended')
  settings.minScreenSize = 1000
  assert.deepEqual(
    [image(0.25), image(0.25)],
    [true, false],
    'under its screen size: its rest pages',
  )
  settings.minScreenSize = -1
  assert.deepEqual([image(0.25), image(0.25)], [true, false], 'back over it')
  mesh.bank = undefined
  assert.deepEqual([image(0.25), image(0.25)], [true, false], 'its mesh plays no track')
  mesh.bank = track
  assert.deepEqual([image(0.25), image(0.25)], [true, false], 'and plays it again')
  const unread = crowd(true, false)
  assert.deepEqual(images(unread.image, 6), new Array<boolean>(6).fill(false))
})

// Quality review of #1874 (#1867): each track counted its own marks, so a root that came to play another track of the same count kept the pose of the
// first in the rays. Red before: the same mark.
test('two tracks never hold the same mark', () => {
  const { image, tracks } = crowd(true)
  const { track, root } = crowd(true)
  tracks.join(track.banks)
  tracks.add(1, root, { bank: track }, 1)
  tracks.shared.set(root.pages, new Map([[track, []]]))
  image(0.25)
  const [one, other] = [0, 1].map((rank) => tracks.trackOf(rank)!.poseMark)
  assert.notEqual(one, other)
})
