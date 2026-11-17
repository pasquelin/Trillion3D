// The stage a ray traced kernel is cut by (`sceneMaskStageOf`: the ray-traced shadows', the ray-traced
// occlusion's, the sampled casters') is swapped in as the mask hold asks (`isSwapped`): after the
// session's first image no frame is held while it compiles, a page's read waits for it and its
// landing draws a view at rest again; it is asked for the first image, which waits for it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { gatedDevice } from '../../deferred/gatedDevice.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
  type LandingGate,
} from '../../deferred/compileLedger.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { isSwapped } from './sceneMaskHold.ts'
import { NO_SCENE_MASKS } from './sceneMaskPrograms.ts'
import { sceneMaskStageOf } from './sceneMaskStage.ts'

const stageOn = (device: GPUDevice) =>
  sceneMaskStageOf(
    device,
    () => [],
    () => '',
    'mainCs',
    'test traced stage',
  )(NO_SCENE_MASKS)

test("a traced stage compiling after the session's first image holds no frame: a page's read waits for it, its landing draws the view again", async () => {
  installGpuGlobals()
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const told: number[] = []
  const gate: LandingGate = { resourcesChanged: (cause) => void told.push(cause) }
  const stage = stageOn(device)
  assert.equal(isSwapped(stage, gate), false, 'compiling: the image drawn without its rays')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  assert.ok(swapsSettled(device), "a page's read waits for it")
  for (let tries = 0; tries < 5 && !stage.ready; tries++) await land()
  await land()
  assert.ok(stage.ready, 'landed')
  assert.deepEqual(told, [CAUSE.programLanded], 'its landing draws the view again, once')
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
  assert.equal(isSwapped(stage, gate), true)
  assert.ok(stage.pipelineOf('mainCs'), 'its pipeline read once it landed')
})

test("the session's first image waits for the traced stage", () => {
  installGpuGlobals()
  const { device } = gatedDevice()
  const stage = stageOn(device)
  const gate: LandingGate = { resourcesChanged() {} }
  assert.equal(isSwapped(stage, gate), false)
  assert.equal(pipelinesCompiling(device), true, 'the first image is drawn with its rays')
})
