// A banked crowd's shadows are told of each change of what it draws, once
// (`updateWebgpuDeformation` → `followReach` → `noteDeformed`: a box in the world's change list,
// which the next plan of any view stales every cached map by, `vsmPlan.ts`, `castBoxes.ts`). The
// change is read against the image before (`BankedRoot.moved`), not against the clock's step
// before. Red without it: a track that ended while frames were not drawn told nothing, so its
// shadows kept the pose of the last image drawn; and an image with no step, after a moving one,
// told the change once more.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  advanceBankClocks,
  createBankClock,
} from '../../../sdk-core/src/world/animation/bankClock.ts'
import {
  bankTrack,
  type AnimationBanks,
  type DecodedBanks,
} from '../../../sdk-core/src/scene/core/animationBanks.ts'
import { object } from '../../../sdk-core/src/world/object/index.ts'
import { Matrix4 } from '../../../sdk-core/src/world/math/matrix4.ts'
import type { EngineCamera } from '../camera/engineCamera.ts'
import type { ClusterRoot, PageRec } from '../geometry/selection/types.ts'
import { createBankTracks } from './bankTracks.ts'
import { createDeformationFrame } from './frame.ts'
import { updateWebgpuDeformation } from './webgpuFrame.ts'
import { deformationRuntime, unitRoot } from './deformationRuntime.fixture.ts'

/** A view from 5 units away. */
const CAM = {
  projection: new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1]),
  eye: [0, 0, 5],
} as unknown as EngineCamera

/** One unit cube playing the one track of a bank — a second long, looping where `looping` — on
 *  the deformation's runtime (`deformationRuntime`). `image` steps the world by each of its seconds,
 *  then draws an image's deformation: the boxes its shadows are told of. */
function crowd(looping: boolean) {
  const decoded: DecodedBanks = {
    bakes: [{ joints: 1, frames: 25, inverseAt: 0, keysAt: 12, rate: 24 }],
    items: [
      // A negative screen size: it animates at any distance (`animates`).
      {
        bake: 0,
        looping,
        position: 0,
        playRate: 1,
        minScreenSize: -1,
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
  Object.assign(rt, { context: {} })
  return (...steps: number[]) => {
    for (const seconds of steps) advanceBankClocks(scene, seconds)
    const before = changed.length
    updateWebgpuDeformation(rt, CAM)
    return changed.length - before
  }
}

test('a track that ends while frames are not drawn stales its crowd’s shadows at the first image drawn after, once; a finished track stales nothing more', () => {
  const image = crowd(false)
  // Its first image reads the track (its rest pages before), then its seconds 0.25 and 0.5.
  const playing = [image(0.25), image(0.25), image(0.25)]
  // Four steps between two images: 0.75, then its end, held twice: its clock's step before stands.
  const ended = image(0.25, 0.25, 0.25, 0.25)
  assert.deepEqual([...playing, ended, image(0.25), image()], [1, 1, 1, 1, 0, 0])
})

test('an image with no step stales nothing, whatever the step before it moved', () => {
  const image = crowd(true)
  assert.deepEqual([image(0.25), image(0.25), image(), image()], [1, 1, 0, 0])
})
