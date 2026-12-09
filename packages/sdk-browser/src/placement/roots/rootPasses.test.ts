// The roots' pass settles its command buffer whatever the end of its compute pass or the drop of the encoder throws
// (`rootPasses.ts`): an encoder left open would hold every resource retired meanwhile. A cut's tree
// has its kernels compiled ahead, no frame waiting for them (`startRootPasses`), and every session
// the root boxes kernel, a session opened on no root included. The root boxes pass names the
// shadows' diff the roots it derives (`rootBoxes.ts`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { destroyRetired, onSettled, retire } from '../../gpu/core/frameRetire.ts'
import { createImagePart } from '../../frame/render/encoder.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { sendRootWorlds } from './rootWorlds.ts'
import { askRootPasses, rootsOnGpu, startRootPasses } from './rootPasses.ts'
import { encodeRootBoxes, noteDerived, rootBoxesKernel } from './rootBoxes.ts'
import { movedList, noteMovedRank, takeMoved } from './rootMoves.ts'
import {
  heldCompiles,
  noteFirstImage,
  pipelinesSettled,
  swapsSettled,
} from '../../lighting/deferred/compileLedger.ts'
import { adoptGrownCut } from '../webgpuGrownCut.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { LEAF_STRIDE_CONSTANT } from '../../geometry/dag/placement/placementTree.ts'
import {
  ROOT_BOXES_PASS,
  TREE_LEAVES_PASS,
  TREE_REFIT_PASS,
} from '../../diagnostic/time/stage/passLabels.ts'
import { tellingGate } from '../../lighting/deferred/gatedDevice.fixture.ts'

/** The roots pass of `f`'s runtime, run on a view that is none. */
const rootsPassOf = (f: { rt: Parameters<typeof rootsOnGpu>[0] }) => () =>
  rootsOnGpu(f.rt).roots({ view: {} as GPUTextureView } as never)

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
  assert.throws(rootsPassOf(f), /end failed/)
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
  assert.throws(rootsPassOf(f), /end failed/)
  assert.deepEqual(f.failures, ['roots-pass-end-failed', 'roots-pass-abandon-failed'])
})

// The shadows' diff walks the roots whose boxes the pass derived (`castDiffList.ts`): the roots named, or every root,
// and the frame's composed ones; every root while a world moved that the pass could not follow, whose digest the diff reads.
test('the roots pass names the shadows’ diff the roots whose boxes it derives, and every root while it cannot derive them', () => {
  const list = movedList()
  list.whole = false
  noteDerived(list, Int32Array.of(2, 5), Int32Array.of(7, 9, 11), 2)
  assert.deepEqual([...takeMoved(list)!], [2, 5, 7, 9], 'the named, the composed the frame listed')
  noteDerived(list, undefined, Int32Array.of(7), 1)
  assert.equal(takeMoved(list), undefined, 'a pass over every root')
  const { device } = fakeDevice()
  const rt = {
    rootWorlds: { worlds: {}, held: 4, roots: movedList() },
  } as never as Parameters<typeof encodeRootBoxes>[0]
  rt.rootWorlds!.roots.whole = false
  noteMovedRank(rt.rootWorlds!.roots, 1)
  // The kernel not compiled yet: the root waits in its list, and the diff walks every root.
  encodeRootBoxes(rt, device as unknown as GPUDevice, {} as never, false, {} as GPUTextureView)
  assert.deepEqual([rt.rootBoxes!.derived.whole, rt.rootBoxes!.written], [true, 0])
  assert.equal(rt.rootWorlds!.roots.ranks.count, 1)
  // A list the diff took since, the kernel still not there: every root again, not the list made with the pass.
  rt.rootBoxes!.derived.whole = false
  encodeRootBoxes(rt, device as unknown as GPUDevice, {} as never, false, {} as GPUTextureView)
  assert.equal(rt.rootBoxes!.derived.whole, true, 'every root once the diff took them')
})

test("what no frame waits for compiles the kernels of its cut's tree, its leaves' and its refit's of its width: the tree fits once they landed, keeping its open boxes meanwhile", async () => {
  const tree: ReadonlySet<string> = new Set([TREE_LEAVES_PASS, TREE_REFIT_PASS])
  /** The kernels of the tree started ahead for a cut whose leaves are wide or not — each pass's
   *  label and width —, and those the frames wait for. */
  async function asked(parented: boolean) {
    const fake = fakeDevice(),
      device = fake.device as unknown as GPUDevice
    const rt = {
      layout: { selectionRoots: [{}] },
      run: { gpuSelection: { treeFollowed: true, treeParented: parented } },
    } as never as Parameters<typeof startRootPasses>[0]
    startRootPasses(rt, device)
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
  ] as const)
    assert.deepEqual(
      await asked(parented),
      { compiled: [`${TREE_LEAVES_PASS} ${width}`, `${TREE_REFIT_PASS} ${width}`], held: [] },
      `${width}: its leaves' and refit's kernels compiled ahead, no frame waiting`,
    )
})

test('a session opened on no root and no cut kept for its first starts the root boxes kernel ahead, no frame waiting: the cut its first roots take after its first image finds it made', async () => {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice
  const rt = { layout: { selectionRoots: [] }, run: {} } as never as Parameters<
    typeof startRootPasses
  >[0]
  const waited = () => heldCompiles(device).filter((label) => label === ROOT_BOXES_PASS)
  startRootPasses(rt, device)
  assert.equal(rootBoxesKernel(device).pending, true, 'started with what no frame waits for')
  assert.deepEqual(waited(), [], 'no frame waits for it')
  await pipelinesSettled(device)
  noteFirstImage(device)
  // Its first roots, in a cut made beside and adopted after its first image.
  Object.assign(rt.layout, { selectionRoots: [{}] })
  askRootPasses(rt, device)
  assert.deepEqual(waited(), [], 'their first frame asks a kernel made, holding none')
})

test("a session's first roots taken after its first image, before the root boxes kernel landed, join once it did: no frame held meanwhile, the image drawn without them, a page's read waiting for it, its landing drawing the view again", async () => {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice
  noteFirstImage(device)
  const gate = tellingGate()
  const { told } = gate
  // Its first root, in a cut made beside: ready, holding it, no copy among it.
  const growth = { ready: { cut: {}, roots: 1 }, roots: [{}], copies: [] }
  const rt = {
    gpu: { device },
    run: { gate },
    layout: { selectionRoots: [] },
    growth,
  } as never as Parameters<typeof adoptGrownCut>[0]
  assert.equal(adoptGrownCut(rt), false, 'not adopted while its kernel compiles')
  assert.equal(growth.ready !== undefined, true, 'the cut kept ready')
  assert.deepEqual(
    heldCompiles(device).filter((label) => label === ROOT_BOXES_PASS),
    [],
    'no frame waits for it',
  )
  const read = swapsSettled(device)
  assert.ok(read, "a page's read waits for it")
  await read
  assert.deepEqual(told, [CAUSE.programLanded], 'its landing draws the view again, once')
  assert.equal(rootBoxesKernel(device).ready, true)
})
