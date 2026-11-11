// The roots' pass settles its command buffer whatever the end of its compute pass or the drop of the encoder throws
// (`rootPasses.ts`): an encoder left open would hold every resource retired meanwhile. A tree whose
// leaves hold no group yet has its wide kernels compiled ahead (`askRootPasses`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyRetired, onSettled, retire } from '../../gpu/core/frameRetire.ts'
import { createImagePart } from '../../frame/render/encoder.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { sendRootWorlds } from './rootWorlds.ts'
import { askRootPasses, rootsOnGpu } from './rootPasses.ts'
import { pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
import { LEAF_STRIDE_CONSTANT } from '../../geometry/dag/placement/placementTree.ts'
import { TREE_LEAVES_PASS, TREE_REFIT_PASS } from '../../diagnostic/time/stage/passLabels.ts'

/** A runtime whose roots' pass opens on the part `make` returns and ends as `end` does. */
function rootsRuntime(end: (opened: GPUCommandEncoder) => void) {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice
  const failures: string[] = []
  const rt = {
    gpu: { device },
    run: { lost: false },
    layout: { selectionRoots: [{ world: { elements: new Float64Array(16) } }] },
    compose: {
      roots: 64,
      parentOf: new Uint32Array(64).fill(NO_INDEX),
      parentIds: new Set(),
    },
    timing: { frameEncoder: undefined, gpuTiming: undefined },
    capture: { capturing: false },
    diag: { diagnosticFailure: (code: string) => void failures.push(code) },
  } as never as Parameters<typeof rootsOnGpu>[0]
  let part: GPUCommandEncoder | undefined
  const open = {
    begin(make: () => GPUCommandEncoder) {
      part = make()
      return open
    },
    end() {
      end(part!)
      return part
    },
  }
  sendRootWorlds(rt, device)
  rt.rootWorlds!.pass = {
    open,
    encoder: () => createImagePart(rt, device, false),
  } as never
  return { rt, device, failures }
}

test('a roots pass whose end throws is dropped: the encoder settles and the end error is thrown', () => {
  const held = { destroyed: false, destroy: () => void (held.destroyed = true) }
  const f = rootsRuntime(() => {
    throw new Error('end failed')
  })
  retire(f.device, held)
  assert.throws(() => rootsOnGpu(f.rt).roots({ view: {} as GPUTextureView } as never), /end failed/)
  destroyRetired(f.device)
  assert.equal(held.destroyed, true)
  assert.deepEqual(f.failures, ['roots-pass-end-failed'])
})

test('a roots pass whose encoder cannot be dropped reports the release and keeps the original error', () => {
  const f = rootsRuntime((opened) => {
    onSettled(opened, () => {
      throw new Error('release failed')
    })
    throw new Error('end failed')
  })
  assert.throws(() => rootsOnGpu(f.rt).roots({ view: {} as GPUTextureView } as never), /end failed/)
  assert.deepEqual(f.failures, ['roots-pass-end-failed', 'roots-pass-abandon-failed'])
})

test("a frame's entry compiles the wide kernels of a tree whose leaves hold no group yet, its leaves' and its refit's: the frame where a placement takes an assembly's group waits on none", async () => {
  /** The kernels of the tree compiled on a device whose cut follows a tree, its leaves wide or not:
   *  each pass's label, and whether its leaves are wide. */
  async function compiled(parented: boolean) {
    const fake = fakeDevice(),
      device = fake.device as unknown as GPUDevice
    const rt = {
      layout: { selectionRoots: [{}] },
      run: { gpuSelection: { treeFollowed: true, treeParented: parented } },
    } as never as Parameters<typeof askRootPasses>[0]
    askRootPasses(rt, device)
    await pipelinesSettled(device)
    return fake.computePipelines
      .filter(({ label }) => label === TREE_LEAVES_PASS || label === TREE_REFIT_PASS)
      .map(
        ({ label, compute }) =>
          `${label} ${compute.constants?.[LEAF_STRIDE_CONSTANT] ? 'narrow' : 'wide'}`,
      )
      .sort()
  }
  assert.deepEqual(
    await compiled(false),
    [`${TREE_LEAVES_PASS} narrow`, `${TREE_LEAVES_PASS} wide`, `${TREE_REFIT_PASS} wide`],
    'narrow leaves: the wide kernels compiled ahead beside the one the frame binds',
  )
  assert.deepEqual(await compiled(true), [`${TREE_LEAVES_PASS} wide`], 'wide leaves: the one bound')
})
