// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { resolveSettings } from '../../../../../sdk-core/src/contracts/settingRules.ts'
import { CAPSULE_SHADOW_RULES } from '../../../../../sdk-core/src/contracts/capsuleShadowOptions.ts'
import { pipelinesSettled } from '../../../lighting/deferred/compileLedger.ts'
import {
  CAPSULE_BLENDS,
  beginCapsuleImage,
  createCapsuleState,
  encodeCapsuleDirectShadows,
  encodeCapsuleIndirectShadows,
  type CapsuleImage,
  type CapsuleSources,
} from './frame.ts'
import type { CapsuleLight } from './plan.ts'

// The passes of an image's capsule shadows — a light's and the indirect one, each in its slot of the
// view — are encoded allocating nothing once the view's groups stand: the pass, its program's key,
// its slot's offsets, its grid, its uniforms' words, the groups' values and the upsample's pass are
// written over in place, a group kept by slot and program, the upsample's pipeline found by its
// targets — where each pass made the pass's record, a key, a key's name, texts and lists of values
// to compare the groups by, offsets, a grid, the uniforms' lists and the composition's group.

const identity = () => new Float64Array([1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1])

/** A view's image, its sources — read by no check of the kit's: made by none of its devices —, a
 *  light and a shape to trace, and an encoder whose passes do nothing. */
function frameOf() {
  const { device } = fakeDevice()
  const image: CapsuleImage = {
    view: [64, 64],
    extent: [64, 64],
    projection: identity(),
    world: identity(),
    perspective: true,
    near: 0.1,
    far: 100,
    preViewTranslation: [0, 0, 0],
  }
  const sources = {
    depth: { resources: [{}, {}, { buffer: {} }] },
    flags: {},
    gate: { resourcesChanged: () => {} },
  } as unknown as CapsuleSources
  const light: CapsuleLight = {
    directional: false,
    position: [0, 0, 2],
    direction: [0, 0, 1],
    invRadius: 0.1,
    sourceRadius: 0,
    sourceAngle: 0,
  }
  const shapes = new Float32Array([0, 0, 1, 0.5, 0, 0, 1, 0])
  const attachments = [{ view: {} as GPUTextureView, loadOp: 'load', storeOp: 'store' } as const]
  const settings = resolveSettings(CAPSULE_SHADOW_RULES, {})
  const direct = {
    image,
    settings,
    sources,
    light,
    data: { shapes, count: 1 },
    output: {
      targets: [{ format: 'rgba8unorm', blend: CAPSULE_BLENDS.attenuation }] as const,
      attachments,
    },
  }
  const indirect = {
    image,
    settings,
    sources,
    data: { shapes, count: 1, records: new Uint32Array(4) },
    output: {
      targets: [{ format: 'rgba8unorm', blend: CAPSULE_BLENDS.modulate }] as const,
      attachments,
    },
  }
  const pass = {
    setPipeline() {},
    setBindGroup() {},
    dispatchWorkgroups() {},
    setViewport() {},
    setScissorRect() {},
    draw() {},
    end() {},
  }
  const encoder = {
    beginComputePass: () => pass,
    beginRenderPass: () => pass,
    clearBuffer() {},
  } as unknown as GPUCommandEncoder
  const state = createCapsuleState()
  /** An image: the light's pass, then the indirect one; whether both were drawn. */
  const drawImage = () => {
    beginCapsuleImage(state)
    const lit = encodeCapsuleDirectShadows(state, device, encoder, direct)
    return encodeCapsuleIndirectShadows(state, device, encoder, indirect) && lit
  }
  return { device, draw: drawImage }
}

test("an image's capsule shadow passes are encoded allocating nothing once the view's groups stand", async () => {
  const { device, draw } = frameOf()
  draw() // asks the programs
  await pipelinesSettled(device)
  assert.equal(draw(), true, 'both passes drawn, their view and groups made')
  // The queue's writes are the kit's to record: the measure is of the passes' own work.
  device.queue.writeBuffer = () => {}
  let other = 0
  const bytes = grown(() => {
    if (!draw()) other++
  }, [encodeCapsuleDirectShadows, encodeCapsuleIndirectShadows])
  assert.equal(other, 0, 'both passes drawn at every image')
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} images`)
})
