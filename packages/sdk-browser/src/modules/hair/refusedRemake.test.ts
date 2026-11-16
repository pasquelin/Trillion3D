// A set of the strands the device's budget refuses to make again gives back the one held (`ledgerAdmitted`): the pass then
// holds none — never the set given back, which the next image would give back a second time, count as held where the ledger
// does not, or find held again and bind destroyed —, and the record of the image's resources names none of them.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuDeviceLedger } from '../../gpu/core/deviceLedger.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import type { HeldSet } from '../../gpu/core/heldTextures.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { createHairDeepShadowState, ensureDeepShadow } from './deepShadowPass.ts'
import { environmentOf } from './environment.ts'
import type { HairVoxelSettings } from './inputs.ts'
import { ensureHairLightingSet } from './lighting.ts'
import { ensureSkyAo } from './skyAoPass.ts'
import { ensureSurfaceShadowSet } from './surfaceShadowPass.ts'
import { ensureHairResources, type HairViewGpu } from './viewGpu.ts'
import { createHairVoxelState, ensureVoxels, type HairVoxelFrame } from './voxelPass.ts'

/** A device whose budget is unbounded until `close` sets it at what the device holds, its ledger and every `destroy` in order. */
function budgeted() {
  const gpu = fakeDevice()
  let limit: number | undefined
  const ledger = installGpuDeviceLedger(gpu.device, { limit: () => limit })
  return {
    device: gpu.device as unknown as GPUDevice,
    ledger,
    destroyed: gpu.destroyed,
    close: () => void (limit = ledger.bytes),
  }
}

/** A pass of the strands as the image asks it: its set at the first size or at a larger one (`grown`), the set it holds, and what
 *  the image does beside where the set is refused (the deep shadows are let go). */
interface Pass {
  ask(grown: boolean): HeldSet | undefined
  held(): HeldSet | undefined
  refused?(): void
}

const view = () => ({ inputs: { size: [256, 128] } }) as unknown as HairViewGpu
const told: unknown[] = []
const fail = (error: unknown) => void told.push(error)

const PASSES: Record<string, (device: GPUDevice) => Pass> = {
  'the sky occlusion': (device) => {
    const on = view()
    return {
      ask: (grown) => ensureSkyAo(on, device, grown ? [512, 256] : [256, 128]),
      held: () => on.skyAo,
    }
  },
  'the shadow on the surfaces': (device) => {
    const on = view()
    return {
      ask: (grown) => ensureSurfaceShadowSet(on, device, 256, 128, grown ? 9 : 3),
      held: () => on.surfaceShadow,
    }
  },
  'the environment grid': (device) => {
    const on = view()
    return {
      ask: (grown) => environmentOf(on, device, grown ? 64 : 32),
      held: () => on.environment,
    }
  },
  'the light': (device) => {
    const on = view()
    const rt = { diag: { diagnosticFailure: fail } } as unknown as WebgpuPagesRuntime
    const sizes = { stride: 1024, perBatch: 8, lights: 8, batches: 1, ranks: 8, room: 64, count: 3 }
    return {
      ask: (grown) => ensureHairLightingSet(rt, device, on, { ...sizes, side: grown ? 64 : 32 }),
      held: () => on.lighting,
    }
  },
  'the deep shadows': (device) => {
    const state = createHairDeepShadowState()
    return {
      ask: (grown) => ensureDeepShadow(device, state, grown ? 128 : 64, fail),
      held: () => state.set,
      // An image whose deep shadows are not made lets them go (`encodeVolumes`).
      refused: () => state.dispose(),
    }
  },
  'the voxels': (device) => {
    const state = createHairVoxelState()
    const frame = (pageCountPerDim: number) =>
      ({
        settings: {
          worldSize: 0.01,
          pageResolution: 8,
          pageCountPerDim,
          maxPageIndexResolution: 8,
          aabbScale: 1,
          adaptive: false,
          gpuDriven: true,
        } as unknown as HairVoxelSettings,
        macroGroups: [],
        fail,
      }) as unknown as HairVoxelFrame
    return {
      ask: (grown) => ensureVoxels(device, state, frame(grown ? 3 : 2)),
      held: () => state.set,
    }
  },
}

for (const [name, passOn] of Object.entries(PASSES))
  test(`${name}: a remake the budget refuses leaves the pass holding nothing given back`, () => {
    const gpu = budgeted()
    const pass = passOn(gpu.device)
    const first = pass.ask(false)
    assert.ok(first, 'made')
    assert.equal(pass.held(), first, 'held')
    assert.equal(gpu.ledger.bytes, first.bytes, 'the ledger counts the set held')
    // The budget closed at what the device holds: the larger set is refused, the one held given back.
    gpu.close()
    assert.equal(pass.ask(true), undefined, 'the larger set refused')
    assert.equal(pass.held(), undefined, 'the pass holds none, not the set given back')
    pass.refused?.()
    destroyRetired(gpu.device)
    assert.equal(gpu.ledger.bytes, 0, 'the set given back is destroyed, the pass holding none')
    // The next image asks the larger set again: refused again, past the budget, and nothing given back a second time.
    assert.equal(pass.ask(true), undefined, 'refused again')
    pass.refused?.()
    destroyRetired(gpu.device)
    assert.equal(gpu.ledger.bytes, 0, 'nothing made past the budget')
    assert.equal(new Set(gpu.destroyed).size, gpu.destroyed.length, 'no resource destroyed twice')
    // The first size asked again: a set made anew, never the one given back found held.
    const again = pass.ask(false)
    assert.ok(again && again !== first, 'made anew')
    assert.equal(pass.held(), again)
    assert.equal(gpu.ledger.bytes, again.bytes, 'the ledger counts what the pass holds')
  })

test('the strands’ resources the budget refuses let go of the record that named those given back', () => {
  const gpu = budgeted()
  const state = {
    told: new Map(),
    readback: { buffers: 0, textures: 0 },
    imageBlock: { buffer: {} as GPUBuffer },
    viewBlock: { buffer: {} as GPUBuffer },
  } as unknown as HairViewGpu
  const demand = (side: number) => ({
    size: [side, side] as const,
    allocated: [side, side] as const,
    samples: 4 as const,
    blendable: true,
    hardware: false,
    mapped: false,
    forward: false,
    needed: 1024,
  })
  const record = ensureHairResources(gpu.device, state, demand(64), fail)
  assert.ok(record && state.record === record, 'made')
  // A larger image under the budget closed: its targets and samples are refused, the ones held given back; the compacted samples
  // fit and stay.
  gpu.close()
  const before = told.length
  assert.equal(ensureHairResources(gpu.device, state, demand(128), fail), undefined, 'refused')
  assert.equal(told.length, before + 1, 'the refusal told')
  assert.equal(state.targets, undefined)
  assert.equal(state.buffers, undefined)
  assert.ok(state.nodes, 'the compacted samples held')
  assert.equal(state.record, undefined, 'no record names the sets given back')
  destroyRetired(gpu.device)
  assert.equal(gpu.ledger.bytes, state.nodes.bytes, 'the ledger counts what the view holds')
})
