// The ray-traced sky light's programs, swapped in (`skyLightTracedPlan`): the trace's stage over the
// set of graph masks the hold keeps (`sceneMaskStageOf`, `isSwapped`) and the chain beside it
// (`chainSwapped`). The session's first image waits for them; after it no frame is held while they
// compile — the sky lit by the harmonics meanwhile —, a page's read waits for them and their landing
// draws a view at rest again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { gatedDevice } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
  type LandingGate,
} from '../../../lighting/deferred/compileLedger.ts'
import {
  createMaskHold,
  isPending,
  isSwapped,
} from '../../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import { NO_SCENE_MASKS } from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import { skyLightTracedKit } from './skyLightTracedKit.ts'
import { SKY_TRACE_ENTRY } from './skyLightTracedWgsl.ts'

installGpuGlobals()

/** The kit of `device` and an image's plan of its programs as the frame makes it: the trace's stage
 *  over the hold's set, the chain beside it, both asked whatever the other answers; the trace's
 *  pipeline once all landed. `told` keeps what the gate hears. */
function planner(device: GPUDevice) {
  const kit = skyLightTracedKit(device)
  const told: number[] = []
  const gate: LandingGate = { resourcesChanged: (cause) => void told.push(cause) }
  const hold = createMaskHold()
  let frame = 0
  const plan = () => {
    hold.settle(NO_SCENE_MASKS, frame++, undefined, gate)
    const stage = hold.use('ray traced sky light', '', kit.stageOf, isSwapped, isPending)?.kernel
    const chain = kit.chainSwapped(gate)
    return stage?.ready && chain ? stage.pipelineOf(SKY_TRACE_ENTRY) : undefined
  }
  return { plan, told }
}

test("the traced sky light's programs compiling after the session's first image hold no frame: a page's read waits for them, and their landing draws the view again", async () => {
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const { plan, told } = planner(device)
  assert.equal(plan(), undefined, 'compiling: the sky lit by the harmonics')
  assert.equal(plan(), undefined, 'asked again by the next image')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  assert.ok(swapsSettled(device), "a page's read waits for them")
  for (let tries = 0; tries < 10 && plan() === undefined; tries++) await land()
  assert.ok(plan(), 'landed: the rays light the sky')
  assert.ok(told.length > 0, 'their landing draws the view again')
  assert.ok(
    told.every((cause) => cause === CAUSE.programLanded),
    'told as programs landed',
  )
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
  const heard = told.length
  plan()
  assert.equal(told.length, heard, 'compiled programs are only read')
})

test("the session's first image waits for the traced sky light's programs", async () => {
  const { device, land } = gatedDevice()
  const { plan, told } = planner(device)
  assert.equal(plan(), undefined)
  assert.equal(pipelinesCompiling(device), true, 'the first image is drawn with them')
  for (let tries = 0; tries < 10 && plan() === undefined; tries++) await land()
  assert.ok(plan(), 'landed')
  assert.equal(pipelinesCompiling(device), false)
  assert.equal(told.length, 0, 'no image drew without them: nothing to draw again')
})
