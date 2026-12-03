// The sky pass opens no pass without prepared transparents nor without a sky surface in the plan; what
// goes first in it (the sky module's backdrop) is drawn in the pass itself, ahead of its runs, told
// whether its texture-feedback target is bound — no pass of its own —, the pass saying whether it drew.
import test from 'node:test'
import assert from 'node:assert/strict'
import { createWebgpuBlendState } from '../../blend/state.ts'
import { SKY_VIEW } from '../../blend/expand/expansionViews.ts'
import { encodeSkyPass } from './encodeSkyPass.ts'
import { skyPass } from '../../blend/skyDraw.ts'
import { skyDrawn } from './skyRoots.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'

/** A camera no pass reads: the image holds no backdrop. */
const CAM = {} as EngineCamera

const opened: string[] = []
const encoder = {
  beginRenderPass: (descriptor: GPURenderPassDescriptor) => {
    opened.push(descriptor.label ?? '')
    throw new Error('NOT_EXPECTED')
  },
} as unknown as GPUCommandEncoder

test('no key, or no sky view in the plan: no pass is opened', () => {
  const blendState = createWebgpuBlendState()
  const rt = { blendState, gpu: {}, vis: {} } as unknown as WebgpuPagesRuntime
  encodeSkyPass(rt, {} as GPUDevice, encoder, CAM, [], true)
  blendState.frameViews[SKY_VIEW].active = true
  encodeSkyPass(rt, {} as GPUDevice, encoder, CAM, [], false)
  // The view is open but the plan has no run, no arguments and no target yet.
  encodeSkyPass(rt, {} as GPUDevice, encoder, CAM, [], true)
  assert.deepEqual(opened, [])
})

test('the sky pass drew nothing in an image that opened no pass', () => {
  const blendState = createWebgpuBlendState()
  const rt = { blendState, gpu: {}, vis: {} } as unknown as WebgpuPagesRuntime
  assert.equal(skyDrawn(rt), false)
  encodeSkyPass(rt, {} as GPUDevice, encoder, CAM, [], false)
  assert.equal(skyDrawn(rt), false)
})

test('what goes first in the sky pass is drawn in it, ahead of its runs, told whether its feedback target is bound', () => {
  const commands: string[] = []
  const pass = { setViewport: () => commands.push('viewport'), end: () => commands.push('end') }
  const opening = {
    beginRenderPass: (descriptor: GPURenderPassDescriptor) => {
      const [, feedback] = [...descriptor.colorAttachments]
      commands.push(feedback ? 'begin with feedback' : 'begin')
      return pass
    },
  } as unknown as GPUCommandEncoder
  const draw = skyPass('sky', { view: {} } as never, { view: {} } as never)
  const firsts: boolean[] = []
  for (const writesFeedback of [false, true]) {
    const rt = {
      vis: { writesFeedback },
      gpu: { targetSize: [4, 4], feedbackView: {} },
      run: { gpuDrawCalls: 0, blendDrawCalls: 0, feedbackWritten: false },
      blendState: { argsBuffer: {} },
    } as unknown as WebgpuPagesRuntime
    // No view of the plan kept: the runs draw nothing, the pass is still the one it is drawn in.
    const drawn = draw(
      rt,
      {} as GPUDevice,
      opening,
      {} as never,
      -1,
      (_rt, _device, _pass, feedback) => {
        commands.push(`first ${feedback}`)
        return feedback
      },
    )
    firsts.push(drawn.first)
  }
  assert.deepEqual(firsts, [false, true], 'whether what went first drew')
  assert.deepEqual(commands, [
    'begin',
    'viewport',
    'first false',
    'end',
    'begin with feedback',
    'viewport',
    'first true',
    'end',
  ])
})
