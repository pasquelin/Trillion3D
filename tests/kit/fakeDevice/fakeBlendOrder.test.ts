// The double keeps what a paint-order dispatch left, and leaves it again where another reads the
// same words (`fakeComputeBlend.ts`): an eye that comes back finds its own order, an eye that moved
// its new one, each the CPU model's, and no buffer written after a dispatch changes what it keeps.
// Whatever one input a dispatch reads otherwise, it answers as the kernel run directly.
import test from 'node:test'
import assert from 'node:assert/strict'
import { orderBlendPasses } from '../../../packages/sdk-browser/src/blend/order/order.ts'
import {
  BLEND_ORDER_ENTRIES,
  ORDER_BINDING,
  ORDER_UNI,
  ORDER_UNI_WORDS,
} from '../../../packages/sdk-browser/src/blend/order/orderWgsl.ts'
import { PLAN_SHIFT } from '../../../packages/sdk-browser/src/blend/plan/planEntry.ts'
import {
  gpuOf,
  transparentScene,
} from '../../../packages/sdk-browser/src/blend/order/orderKernel.fixture.ts'
import {
  orderKernelOf,
  runOrderDispatch,
} from '../../../packages/sdk-browser/src/blend/order/orderRun.fixture.ts'
import {
  orderBlendPlanCpu,
  refreshEyeKeys,
} from '../../../packages/sdk-browser/src/blend/expand/expandCpu.fixture.ts'
import { vectors } from './fakeBuffers.ts'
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

test('a paint order dispatched on words of which one input changed is the kernel’s on those, never the one kept', () => {
  let seed = 1
  const below = (n: number) => ((seed = (Math.imul(seed, 1103515245) + 12345) >>> 0) >>> 8) % n
  const { uni, plan, keyed, frame, sorted, placed } = ORDER_BINDING
  const filled = (length: number, value: (i: number) => number) =>
    Uint32Array.from({ length }, (_, i) => value(i))
  // The same buffers from one dispatch to the next, as a device's: a kept word is a copy.
  const words: Record<number, Uint32Array> = {
    [uni]: new Uint32Array(ORDER_UNI_WORDS),
    // The first entries are the seeds, each of an item of its own.
    [plan]: filled(1024, (i) => (i < 16 ? i << PLAN_SHIFT : below(8))),
    [keyed]: filled(1024, () => below(8)),
    [frame]: filled(256, () => below(8)),
    [sorted]: filled(2048, (i) => below(i % 4 === 3 ? 16 : 8)),
    [placed]: filled(256, () => below(8)),
  }
  const settings: Record<string, number> = {
    entryCount: 16,
    size: 512,
    orderBase: 100,
    runsBase: 300,
    ownSlotBase: 8,
    ownCount: 3,
    gaps: 1,
    stageFrom: 2,
    stageTo: 4,
    step: 1,
    last: 1,
  }
  for (const [name, value] of Object.entries(settings))
    words[uni][ORDER_UNI[name as keyof typeof ORDER_UNI]] = value
  const start = Object.entries(words).map(
    ([binding, held]) => [Number(binding), held.slice()] as const,
  )
  const bind = {
    entries: Object.entries(words).map(([binding, held]) => ({
      binding: Number(binding),
      resource: { buffer: { data: new Uint8Array(held.buffer) } },
    })),
  }
  /** The kernel run directly on copies of the words: what the double must leave. */
  const direct = (entry: number, groups: number) => {
    const held = Object.fromEntries(Object.entries(words).map(([at, from]) => [at, from.slice()]))
    const fields = Object.entries(ORDER_UNI).map(([name, rank]) => [name, held[uni][rank]])
    const scope = {
      uni: Object.fromEntries(fields) as Record<string, number>,
      plan: held[plan],
      keyed: held[keyed],
      frame: held[frame],
      sorted: vectors(4, held[sorted]),
      placed: held[placed],
      held: [] as number[][],
    }
    runOrderDispatch(orderKernelOf(scope), scope, entry, groups)
    return held
  }
  /** Dispatches on the start words changed by `change`, against the direct run: what is left. */
  const dispatched = (entry: number, groups: number, change: () => void = () => {}) => {
    for (const [binding, held] of start) words[binding].set(held)
    if (fresh) words[uni][ORDER_UNI.fresh] = 1
    change()
    const expected = direct(entry, groups)
    simulateComputeDispatch(
      { entryPoint: BLEND_ORDER_ENTRIES[entry] },
      bind,
      undefined,
      [0],
      groups,
    )
    for (const binding of [plan, sorted, placed])
      assert.deepEqual(words[binding], expected[binding], `entry ${entry}, binding ${binding}`)
    return [plan, sorted, placed].map((binding) => words[binding].join()).join()
  }
  let fresh = false
  /** The inputs one change of which gave another answer: each proves its place in what is compared. */
  const told = new Set<string>()
  for (fresh of [false, true])
    for (const entry of [0, 1, 2]) {
      const same = dispatched(entry, 1)
      assert.equal(dispatched(entry, 1), same)
      const against = (name: string, found: string) => found !== same && told.add(name)
      against('groups', dispatched(entry, 0))
      against('entry', dispatched((entry + 1) % 3, 1))
      for (const name of ['ownCount', 'stageTo', 'orderBase'] as const)
        against(
          'uniform',
          dispatched(entry, 1, () => (words[uni][ORDER_UNI[name]] += 1)),
        )
      for (const [name, binding] of Object.entries({ plan, keyed, frame, sorted }))
        for (let i = 0; i < 12; i++) {
          const at = below(64)
          against(
            name,
            dispatched(entry, 1, () => (words[binding][at] ^= 1 + below(7))),
          )
        }
    }
  assert.deepEqual([...told].sort(), [
    'entry',
    'frame',
    'groups',
    'keyed',
    'plan',
    'sorted',
    'uniform',
  ])
})
