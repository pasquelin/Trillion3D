// A banked crowd's shadows are told of each change of what it draws, once
// (`updateWebgpuDeformation` → `followReach` → `noteDeformed`: a box in the world's change list,
// which the next plan of any view stales every cached map by, `pagedShadowPlan.ts`, `castBoxes.ts`). The
// change is read against the image before (`BankedRoot.moved`), not against the clock's step
// before. Red without it: a track that ended while frames were not drawn told nothing, so its
// shadows kept the pose of the last image drawn; and an image with no step, after a moving one,
// told the change once more. A crowd's state is decided for every view on screen, the finest any
// asks (`votersOf`, `animatesForAny`). Red without it: two still views on either side of its screen
// size switched it at each image, which told a change each time. Only a view that draws the crowd
// votes for it (`votesFor`): red where a parked view, a view whose cut keeps other objects, or a face
// of the sky meshes' capture whose cut keeps every root (a sky surface with no node) but whose image
// is sky surfaces alone, voted for a crowd it never draws. An image whose view draws no banked crowd
// plays nothing: red where it played the tracks for the views kept, work a still view paid again.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  advanceBankClocks,
  createBankClock,
} from '../../../../sdk-core/src/world/animation/kit.fixture.ts'
import {
  bankTrack,
  type AnimationBanks,
  type DecodedBanks,
} from '../../../../sdk-core/src/scene/core/animationBanks.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { Matrix4 } from '../../../../sdk-core/src/world/math/matrix4.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { ClusterRoot, PageRec } from '../../geometry/selection/types.ts'
import { createBankTracks } from './bankTracks.ts'
import { createDeformationFrame } from './frame.ts'
import { updateWebgpuDeformation } from './webgpuFrame.ts'
import { deformationRuntime, unitRoot } from './deformationRuntime.fixture.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

/** A view looking at the origin from `distance` units away, under no projection's scale. */
const camAt = (distance: number) =>
  ({
    projection: Float64Array.from(IDENTITY_MATRIX4),
    eye: [0, 0, distance],
  }) as unknown as EngineCamera

/** A face of the sky meshes' capture: its image is the sky surfaces alone (`encodeVis.ts`). */
const SKY_FACE = { skyMeshCapture: { depthBuffer: false, empty: () => {} } }

/** One unit cube playing the one track of a bank — a second long, looping where `looping`, of
 *  screen size `size` (negative: it animates at any distance, `animates`) — on the deformation's
 *  runtime (`deformationRuntime`), whose main view looks through `main` and whose persistent views
 *  through `beside`, those `parked` drawing nothing for now, each with the `overrides` of its
 *  passes. `drawn` steps the world by each of its seconds, then draws the deformation of an image of
 *  the view at `cam` (a capture's own where no view looks through it): the boxes its shadows are
 *  told of; `image` an image of the main view; `plays` the times the tracks were played. */
function crowd(
  looping: boolean,
  size = -1,
  main = camAt(5),
  beside: { cam: EngineCamera; parked?: boolean; overrides?: typeof SKY_FACE }[] = [],
) {
  const decoded: DecodedBanks = {
    bakes: [{ joints: 1, frames: 25, inverseAt: 0, keysAt: 12, rate: 24 }],
    items: [
      {
        bake: 0,
        looping,
        position: 0,
        playRate: 1,
        minScreenSize: size,
        mesh: 0,
        bounds: new Float64Array([-1, -1, -1, 1, 1, 1]),
      },
    ],
    pool: new Float32Array(0),
  }
  const banks: AnimationBanks = { ...decoded, clock: createBankClock(decoded) }
  const scene = object.group(),
    owner = object.group()
  scene.add(owner)
  banks.clock.own(owner)
  const world = new Matrix4(),
    frame = createDeformationFrame(),
    tracks = createBankTracks(frame)
  tracks.join(banks)
  const track = bankTrack(banks, 0),
    root = unitRoot(world, {} as PageRec)
  tracks.add(0, root as unknown as ClusterRoot<PageRec>, { bank: track }, 1)
  tracks.shared.set(root.pages, new Map([[track, []]]))
  const deformation = {
    ...{ any: true, frame, base: 0, entryOf: () => -1, recordRanks: [], tracks },
    update: () => frame.update(),
  }
  const { rt, changed } = deformationRuntime(world, frame, [root], { vis: { deformation } })
  // No cut's filter leaves a root out (`castersFilter`): a view draws what its overrides draw.
  const kept = [
    { cam: main, run: {}, overrides: {} },
    ...beside.map((view) => ({ overrides: {}, ...view, run: {} })),
  ]
  const views = { main: kept[0], persistent: kept.slice(1), active: kept[0] }
  Object.assign(rt, { context: {}, views })
  let plays = 0
  const play = tracks.play
  tracks.play = (...args) => (plays++, play(...args))
  const drawn = (cam: EngineCamera, ...steps: number[]) => {
    for (const seconds of steps) advanceBankClocks(scene, seconds)
    views.active = kept.find((view) => view.cam === cam) ?? { cam, run: {}, overrides: {} }
    const before = changed.length
    updateWebgpuDeformation(rt, cam)
    return changed.length - before
  }
  const image = (...steps: number[]) => drawn(main, ...steps)
  return { drawn, image, tracks, plays: () => plays }
}

test('a track that ends while frames are not drawn stales its crowd’s shadows at the first image drawn after, once; a finished track stales nothing more', () => {
  const { image } = crowd(false)
  // Its first image reads the track (its rest pages before), then its seconds 0.25 and 0.5.
  const playing = [image(0.25), image(0.25), image(0.25)]
  // Four steps between two images: 0.75, then its end, held twice: its clock's step before stands.
  const ended = image(0.25, 0.25, 0.25, 0.25)
  assert.deepEqual([...playing, ended, image(0.25), image()], [1, 1, 1, 1, 0, 0])
})

test('an image with no step stales nothing, whatever the step before it moved', () => {
  const { image } = crowd(true)
  assert.deepEqual([image(0.25), image(0.25), image(), image()], [1, 1, 0, 0])
})

test('two still views on either side of a crowd’s screen size both draw it, and its shadows hold it, as the nearer one asks: no image tells a change; a view that crosses the size tells one', () => {
  // Of screen size 0.5 it animates from 2 units away, not from 10 (`animates`).
  const near = camAt(2),
    far = camAt(10)
  const { image, drawn } = crowd(false, 0.5, near, [{ cam: far }])
  // Its track ended before the first image, which reads it (its rest pages before).
  assert.equal(image(0.25, 0.25, 0.25, 0.25, 0.25, 0.25), 1)
  const turns = [drawn(far, 0.25), image(0.25), drawn(far, 0.25), image(0.25)]
  // No box: neither view switches it, and the distant lamps' watch, which reads the boxes, no change.
  assert.deepEqual(turns, [0, 0, 0, 0], 'neither view switches it')
  // The near view moves away past the size: one change, then none.
  near.eye[2] = 10
  assert.deepEqual([image(0.25), drawn(far, 0.25), image(0.25)], [1, 0, 0])
})

test('a looping crowd tells a box at each image of the view that draws it, and none at the images of a view that draws no crowd', () => {
  const face = camAt(2)
  const { image, drawn } = crowd(true, -1, camAt(5), [{ cam: face, overrides: SKY_FACE }])
  const boxes = [image(0.25), drawn(face, 0.25), drawn(face, 0.25), image(0.25), image(0.25)]
  assert.deepEqual(boxes, [1, 0, 0, 1, 1])
})

test('a view votes for the crowds it draws alone: a parked view, a view whose cut leaves the crowd out, vote none; a capture votes for its own image', () => {
  const near = camAt(2),
    far = camAt(10)
  // A planar reflection parked near the crowd: the main view, far, decides; its rest pages stand.
  const parked = crowd(false, 0.5, far, [{ cam: near, parked: true }])
  assert.equal(parked.image(0.25, 0.25), 0, 'no change: it stays on its rest pages')
  // A view whose cut keeps other objects (`castersFilter`, a face of the sky meshes' capture).
  const { tracks } = crowd(false, 0.5, far)
  const voter = (eye: ArrayLike<number>, leftOut?: Uint32Array) => ({
    ...{ eye, multiple2: 1, leftOut, skyAlone: false },
  })
  tracks.write(1, true)
  tracks.play([voter(far.eye), voter(near.eye, new Uint32Array([1]))], -1)
  assert.equal(tracks.playing[0].flipped, false, 'the near view leaves it out: its rest pages')
  tracks.play([voter(far.eye), voter(near.eye)], -1)
  assert.equal(tracks.playing[0].flipped, true, 'drawn by the near view: it animates')
  // A capture near the crowd: its own image animates it, the next image of the views kept takes
  // their state back, then nothing more.
  const capture = crowd(false, 0.5, far)
  assert.deepEqual([capture.drawn(near, 0.25), capture.image(0.25), capture.image(0.25)], [1, 1, 0])
})

test('a face of the sky meshes’ capture draws sky surfaces alone: near a crowd its cut keeps, it votes none and its image plays nothing; a crowd that wears a sky surface it votes for', () => {
  const near = camAt(2),
    far = camAt(10)
  // Its cut keeps every root (a sky surface with no node, `skyOpen`), the crowd 2 units away.
  const face = crowd(false, 0.5, far, [{ cam: near, overrides: SKY_FACE }])
  const images = [face.drawn(near, 0.25), face.image(0.25), face.drawn(near, 0.25)]
  assert.deepEqual(images, [0, 0, 0], 'no change: the crowd stays on its rest pages')
  assert.equal(face.plays(), 1, 'played for the main image alone')
  // A crowd that wears a sky surface: the face draws it, and votes for it.
  const sky = crowd(false, 0.5, far, [{ cam: near, overrides: SKY_FACE }])
  sky.tracks.playing[0].root.worn = { surface: { sky: true } } as never
  assert.deepEqual([sky.drawn(near, 0.25), sky.image(0.25)], [1, 1])
  assert.equal(sky.plays(), 2)
})
