// The roots' pass settles its command buffer whatever the end of its compute pass or the drop of the encoder throws
// (`rootPasses.ts`): an encoder left open would hold every resource retired meanwhile. A tree asleep
// in its room has its kernels compiled ahead, no frame waiting for them (`askRootPasses`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyRetired, onSettled, retire } from '../../gpu/core/frameRetire.ts'
import { createImagePart } from '../../frame/render/encoder.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { sendRootWorlds } from './rootWorlds.ts'
import { askRootPasses, rootsOnGpu } from './rootPasses.ts'
import { heldCompiles, pipelinesSettled } from '../../lighting/deferred/compileLedger.ts'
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

test("a tree asleep in its room has its kernels of its width compiled ahead, no frame waiting for them — its leaves widened in place by a group included —; a followed tree's leaves kernel is waited for", async () => {
  const tree: ReadonlySet<string> = new Set([TREE_LEAVES_PASS, TREE_REFIT_PASS])
  /** The kernels of the tree a frame's entry compiles for a cut whose tree sleeps or is followed,
   *  its leaves wide or not — each pass's label and width —, and those the frames wait for. */
  async function asked(asleep: boolean, parented: boolean) {
    const fake = fakeDevice(),
      device = fake.device as unknown as GPUDevice
    const rt = {
      layout: { selectionRoots: [{}] },
      run: { gpuSelection: { treeFollowed: true, treeAsleep: asleep, treeParented: parented } },
    } as never as Parameters<typeof askRootPasses>[0]
    askRootPasses(rt, device)
    const held = heldCompiles(device)
      .filter((label) => tree.has(label))
      .sort()
    await pipelinesSettled(device)
    const compiled = fake.computePipelines
      .filter(({ label }) => tree.has(label!))
      .map(
        ({ label, compute }) =>
          `${label} ${compute.constants?.[LEAF_STRIDE_CONSTANT] ? 'narrow' : 'wide'}`,
      )
      .sort()
    return { compiled, held }
  }
  for (const [parented, width] of [
    [false, 'narrow'],
    [true, 'wide'],
  ] as const) {
    assert.deepEqual(
      await asked(true, parented),
      { compiled: [`${TREE_LEAVES_PASS} ${width}`, `${TREE_REFIT_PASS} ${width}`], held: [] },
      `asleep, ${width}: its leaves' and refit's kernels compiled ahead, no frame waiting`,
    )
    assert.deepEqual(
      await asked(false, parented),
      { compiled: [`${TREE_LEAVES_PASS} ${width}`], held: [TREE_LEAVES_PASS] },
      `followed, ${width}: the leaves kernel the frame binds, waited for`,
    )
  }
})
