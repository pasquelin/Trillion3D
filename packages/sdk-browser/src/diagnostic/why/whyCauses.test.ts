// The causes an image names (`world.diagnostic.why`): stamped at their origins while a reader is
// open, the world's named once by each view on its first image after them, a view's own on its
// images till it keeps one (`image.ts`). The real bricks: `holdWebgpuFrame` on a settled runtime,
// the gate's origins, the world's frames stepping a clip.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { establishedRt, keptImage } from '../../frame/loop/hold.fixture.ts'
import { holdWebgpuFrame } from '../../frame/loop/hold.ts'
import { stampCause } from './record.ts'
import { openWhy } from './window.ts'
import { CAUSE, VIEW_ROLE } from './names.ts'
import { createWorldFrames } from '../../session/world/frames/frames.ts'
import { animation } from '../../../../sdk-core/src/world/animation/engine.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'

installGpuGlobals()

test('an image names the causes stamped since its own view’s last image: drawn by the revision they moved, its own break till its keep', () => {
  const { rt, device, why } = establishedRt()
  const { gate } = rt.run,
    main = rt.views.main,
    side = { ...main, role: VIEW_ROLE.skyFace, index: 3 }
  // A view beside the main one that kept an image before the causes: its hold is its own (`useViewHold`).
  const mainHold = gate.useViewHold(undefined)
  keptImage(rt)
  const sideHold = gate.useViewHold(mainHold)
  const reader = openWhy(why)
  gate.resourcesChanged(CAUSE.pageLanded)
  gate.movedInPlace(CAUSE.materialChanged)
  assert.equal(holdWebgpuFrame(rt, device), false)
  assert.equal(rt.run.drawnBecause, 'scene', 'the first revision moved')
  keptImage(rt)
  holdWebgpuFrame(rt, device)
  Object.assign(rt.views, { active: side })
  gate.useViewHold(sideHold)
  holdWebgpuFrame(rt, device)
  const window = reader.read()!
  assert.deepEqual(
    window.images.map(({ role, view, because, causes }) => [role, view, because, causes]),
    [
      ['main', 0, 'scene', ['materialChanged', 'pageLanded']],
      ['main', 0, 'confirming', []],
      ['skyFace', 3, 'scene', ['materialChanged', 'pageLanded']],
    ],
  )
  assert.deepEqual(
    [window.counts.main?.verdicts, window.counts.skyFace?.verdicts],
    [{ drawn: 2 }, { drawn: 1 }],
    'counted by role: the engine’s own views apart from the main one',
  )
  gate.breakView(CAUSE.skyFaceWaiting)
  holdWebgpuFrame(rt, device)
  holdWebgpuFrame(rt, device)
  assert.deepEqual(
    reader.read()!.images.map(({ causes }) => causes),
    [['skyFaceWaiting'], ['skyFaceWaiting']],
    'its own break on each image till it keeps one; the world’s, named on its image before, not again',
  )
})

test('a page’s ask on a still world is named by one image of the main view, once', () => {
  const { rt, device, why } = establishedRt()
  const reader = openWhy(why)
  stampCause(why, CAUSE.invalidate)
  for (let i = 0; i < 3; i++) assert.equal(holdWebgpuFrame(rt, device), true, 'still: held')
  const window = reader.read()!
  assert.deepEqual(
    window.images.map(({ verdict, causes }) => [verdict, causes]),
    [
      ['still', ['invalidate']],
      ['still', []],
      ['still', []],
    ],
  )
  assert.equal(window.counts.main?.causes.invalidate, 1)
})

test('a view’s first image is drawn for being its first, naming no cause from before it was made', () => {
  const { rt, device, why } = establishedRt()
  const reader = openWhy(why)
  rt.run.gate.resourcesChanged(CAUSE.pageLanded)
  rt.run.gate.useViewHold(undefined)
  Object.assign(rt.views, { active: { ...rt.views.main, role: VIEW_ROLE.pageView, index: 1 } })
  assert.equal(holdWebgpuFrame(rt, device), false)
  assert.deepEqual(
    reader.read()!.images.map(({ role, because, causes }) => [role, because, causes]),
    [['pageView', 'firstImage', []]],
  )
})

test('a clip that plays is a cause of the image its pose moved, drawn with no term asked', () => {
  const { rt, device, why } = establishedRt()
  const reader = openWhy(why)
  const frames = createWorldFrames(why)
  const rig = object.group(),
    arm = object.group()
  arm.name = 'arm'
  rig.add(arm)
  const clip = animation.clip('slide', 1, [
    animation.numberTrack('arm.position.x', [0, 1], [0, 10]),
  ])
  animation.createMixer(rig).clipAction(clip).play()
  const scene = object.group()
  scene.add(rig)
  assert.equal(frames.step(null, scene), true, 'the clip plays')
  // The engine writes the pose the clip moved: the scene's revision moves (`movedBatch.ts`).
  rt.run.gate.movedInPlace(CAUSE.posesMoved)
  assert.equal(holdWebgpuFrame(rt, device), false, 'drawn')
  const [image] = reader.read()!.images
  assert.deepEqual(
    [image.verdict, image.term, image.causes],
    ['drawn', null, ['posesMoved', 'animation']],
  )
})
