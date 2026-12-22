// The double keeps what a paint-order dispatch left, and leaves it again where another reads the
// same words (`fakeComputeBlend.ts`): an eye that comes back finds its own order, an eye that moved
// its new one, each the CPU model's, and no buffer written after a dispatch changes what it keeps.
import test from 'node:test'
import assert from 'node:assert/strict'
import { orderBlendPasses } from '../../../packages/sdk-browser/src/blend/order/order.ts'
import {
  BLEND_ORDER_ENTRIES,
  ORDER_BINDING,
} from '../../../packages/sdk-browser/src/blend/order/orderWgsl.ts'
import {
  gpuOf,
  transparentScene,
} from '../../../packages/sdk-browser/src/blend/order/orderKernel.fixture.ts'
import {
  orderBlendPlanCpu,
  refreshEyeKeys,
} from '../../../packages/sdk-browser/src/blend/expand/expandCpu.fixture.ts'
import { simulateComputeDispatch } from './fakeCompute.ts'

test('a paint order dispatched again on the same words is the one it had, on others the model’s of those', () => {
  const { blendState } = transparentScene(40, 7)
  const entries = blendState.seeds.length
  const orders: number[][] = []
  for (const eye of [
    [9, 2, 30],
    [9, 2, 30],
    [-30, 1, 4],
    [9, 2, 30],
  ]) {
    orderBlendPasses(blendState, eye)
    refreshEyeKeys(blendState, eye)
    const { plan, keyed, frame } = gpuOf(blendState).scope
    const words: Record<number, Uint32Array> = {
      [ORDER_BINDING.uni]: blendState.orderStepWords.slice(),
      [ORDER_BINDING.plan]: Uint32Array.from(plan),
      [ORDER_BINDING.keyed]: Uint32Array.from(keyed),
      [ORDER_BINDING.frame]: Uint32Array.from(frame),
      [ORDER_BINDING.sorted]: new Uint32Array(4 * 512),
      [ORDER_BINDING.placed]: new Uint32Array(entries),
    }
    const bind = {
      entries: Object.entries(words).map(([binding, held]) => ({
        binding: Number(binding),
        resource: { buffer: { data: new Uint8Array(held.buffer) } },
      })),
    }
    for (const { entry, groups, uniform } of blendState.orderSteps)
      simulateComputeDispatch(
        { entryPoint: BLEND_ORDER_ENTRIES[entry] },
        bind,
        undefined,
        [uniform * blendState.uniformStride],
        groups,
      )
    const from = blendState.planRegion.order
    const order = Array.from(words[ORDER_BINDING.plan].subarray(from, from + entries))
    assert.deepEqual(order, Array.from(orderBlendPlanCpu(blendState)), `eye ${eye}`)
    orders.push(order)
    for (const held of Object.values(words)) held.fill(9)
  }
  assert.notDeepEqual(orders[2], orders[0], 'the eye that moved changed the order')
})
