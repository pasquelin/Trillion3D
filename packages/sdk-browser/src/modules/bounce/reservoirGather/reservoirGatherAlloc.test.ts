// An image of the reservoir gather creates nothing (`encodeReservoirGather`): its slots' words written
// by index (`fillImageParams`), its dispatches planned in the view's record (`planSlots`) and run with
// the groups it keeps (`dispatchChain`) — measured as the optimiser compiles it, escape analysis off,
// on a process of its own (`heapGrowth.fixture.ts`, imported first).
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { screenProbeSettings } from '../../../../../sdk-core/src/bounce/screenProbeOptions.fixture.ts'
import { dispatchChain, fillImageParams, heldOf, planSlots } from './frame.ts'

test('an image of the reservoir gather, every pass on, creates nothing', () => {
  const values = {
    ...screenProbeSettings().values,
    reservoirGatherTemporalResampling: true,
    reservoirGatherValidateTemporalReservoirsEveryNFrames: 1,
    reservoirGatherSpatialResampling: true,
    reservoirGatherSpatialResamplingNumPasses: 2,
    reservoirGatherTemporal: true,
    reservoirGatherBilateralFilter: true,
  }
  const set = (frames: boolean) => ({ light: {}, rest: {}, frames: frames ? {} : undefined })
  const resources = {
    size: [64, 32],
    reduced: [32, 16],
    factor: 2,
    params: {},
    pools: [{}, {}],
    upsampled: set(false),
    history: [set(true), set(true)],
    filtered: set(false),
    bytes: 0,
    dispose() {},
  }
  const pipeline = {}
  const kernel = { layouts: [{}], pipeline: () => pipeline }
  const rays = { depthBias: 1, minHitDistance: 2, selfIntersections: 0 }
  const state = heldOf({ gpu: {} } as never)
  Object.assign(state.ready, {
    values,
    resources,
    trace: kernel,
    resample: kernel,
    pixels: kernel,
    reflectionGroup: {},
    rays,
  })
  Object.assign(state.binds, { resources, noise: {}, normals: {}, vectors: {} })
  const viewProjection = new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])
  const pre = { now: 1, previous: 0.5 }
  const device = { createBindGroup: () => ({}) } as unknown as GPUDevice
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    dispatchWorkgroups() {},
  } as unknown as GPUComputePassEncoder
  const image = (i: number) => {
    fillImageParams(state, values, rays as never, viewProjection, i, pre as never)
    planSlots(state, values, i, true, false)
    state.ready.previousLight = resources.history[state.turn] as never
    state.ready.currentLight = resources.history[1 - state.turn] as never
    // What the image's groups bind of them, as `bindGroups` writes it before the chain.
    state.binds.previousLight = state.ready.previousLight
    state.binds.currentLight = state.ready.currentLight
    dispatchChain(device, pass, state)
    state.turn = (1 - state.turn) as 0 | 1
  }
  // Both sets of each pass's groups made.
  image(0)
  image(1)
  const bytes = grown(image, [image, fillImageParams, planSlots, dispatchChain]) / SAMPLES
  assert.ok(bytes < 1, `${bytes} bytes an image`)
})
