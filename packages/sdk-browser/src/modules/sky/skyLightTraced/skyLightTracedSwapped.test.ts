// The ray-traced sky light's programs, swapped in (`skyLightTracedPlan`): the trace's stage over the
// set of graph masks the hold keeps (`sceneMaskStageOf`, `isSwapped`) and the chain beside it
// (`chainSwapped`). The session's first image waits for them; after it no frame is held while they
// compile — the sky lit by the harmonics meanwhile —, a page's read waits for them and their landing
// draws a view at rest again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { gatedDevice, tellingGate } from '../../../lighting/deferred/gatedDevice.fixture.ts'
import { noteFirstImage } from '../../../lighting/deferred/compileLedger.ts'
import {
  askedAgain,
  firstImageWaits,
  landUntil,
  swappedAfterFirstImage,
} from '../../../lighting/deferred/swapIn.fixture.ts'
import {
  createMaskHold,
  isPending,
  isSwapped,
} from '../../../lighting/rays/sceneTrace/sceneMaskHold.ts'
import { NO_SCENE_MASKS } from '../../../lighting/rays/sceneTrace/sceneMaskPrograms.ts'
import { skyLightTracedKit } from './skyLightTracedKit.ts'
import { SKY_TRACE_ENTRY } from './skyLightTracedWgsl.ts'

installGpuGlobals()

/** The kit of the gated `device` and an image's plan of its programs as the frame makes it: the
 *  trace's stage over the hold's set, the chain beside it, both asked whatever the other answers;
 *  the trace's pipeline once all landed. `told` keeps what the gate hears; `landed` lands the
 *  programs until the plan reads the trace's pipeline. */
function planner({ device, land }: ReturnType<typeof gatedDevice>) {
  const kit = skyLightTracedKit(device)
  const gate = tellingGate()
  const { told } = gate
  const hold = createMaskHold()
  let frame = 0
  const plan = () => {
    hold.settle(NO_SCENE_MASKS, frame++, undefined, gate)
    const stage = hold.use('ray traced sky light', '', kit.stageOf, isSwapped, isPending)?.kernel
    const chain = kit.chainSwapped(gate)
    return stage?.ready && chain ? stage.pipelineOf(SKY_TRACE_ENTRY) : undefined
  }
  const landed = async () => {
    await landUntil(land, () => plan() !== undefined, 10)
    assert.ok(plan(), 'landed: the rays light the sky')
  }
  return { plan, told, landed }
}

test("the traced sky light's programs compiling after the session's first image hold no frame: a page's read waits for them, and their landing draws the view again", async () => {
  const kit = gatedDevice()
  noteFirstImage(kit.device)
  const { plan, told, landed } = planner(kit)
  assert.equal(plan(), undefined, 'compiling: the sky lit by the harmonics')
  askedAgain(kit.device, plan(), undefined)
  await swappedAfterFirstImage(kit.device, told, landed)
  const heard = told.length
  plan()
  assert.equal(told.length, heard, 'compiled programs are only read')
})

test("the session's first image waits for the traced sky light's programs", async () => {
  const kit = gatedDevice()
  const { plan, told, landed } = planner(kit)
  assert.equal(plan(), undefined)
  await firstImageWaits(kit.device, told, landed)
})
