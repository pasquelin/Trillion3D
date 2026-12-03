// The roots' tables replaced — outgrown by the roots, or made again at a compaction of their ranks
// (`rootWorlds.ts`) — are reached by no group a pass made over the old ones and keeps while it does
// not run: the root boxes' and the tree leaves' (`rootListPass.ts`, both dispatches, the leaves of
// copies too), the composition's (`../compose/gpuComposeEncode.ts`), the shadows' diff of the boxes
// and the casters' decode (`castDiff.ts`, `casterFeed.ts`); a still scene runs none of them, and a
// compaction moves no root. Each group is made again at its pass's next run, over the new tables. A
// device that keeps none of what it makes: what reaches the old tables is the session's.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  SHADOW_CHANGE_BOXES,
  createShadowChanges,
} from '../../../../sdk-core/src/scene/light/shadow/changes.ts'
import { ComputeRun } from '../../gpu/core/lazyComputePass.ts'
import { createShadowMobility } from '../../lighting/shadows/casters/mobility.ts'
import {
  castDiffStages,
  encodeCastDiff,
  followRoots,
} from '../../lighting/shadows/casters/castDiff.ts'
import {
  bindCasterInputs,
  encodeCasterDecode,
  ensureCasterFeed,
  casterDecode,
} from '../../lighting/shadows/casters/casterFeed.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { composeGroup } from '../../gpu/bind/bindIdentity.ts'
import { liveBuffer } from '../../gpu/bind/liveEntries.ts'
import { sendRootWorlds } from './rootWorlds.ts'
import { createRootList, rootListEntries, type RootList } from './rootListPass.ts'
import { createComposeGpu } from '../compose/gpuComposeGpu.ts'
import { rootEntries, worldEntries } from '../compose/gpuComposeEntries.ts'
import { renumberHeld, renumberingOf } from '../ranks/rankMap.ts'

const at = (x: number) => ({
  world: { elements: Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1) },
})

/** A device that holds nothing it made, nor what it was handed. */
const keepingNothing = () =>
  ({
    limits: { maxBufferSize: 2 ** 30 },
    createBuffer: ({ label, size, usage }: GPUBufferDescriptor) => ({
      label,
      size,
      usage,
      destroy() {},
    }),
    createBindGroup: () => ({}),
    createCommandEncoder: () => ({ copyBufferToBuffer() {}, finish: () => ({}) }),
    queue: { writeBuffer() {}, submit() {} },
  }) as unknown as GPUDevice

type Runtime = Parameters<typeof sendRootWorlds>[0]

/** A pass over listed roots whose groups read `reads` of `rt`'s tables, as the root boxes' and the
 *  leaves' do (`rootBoxes.ts`, `../tree/treeLeaves.ts`). */
const listOver = (
  device: GPUDevice,
  rt: Runtime,
  reads: readonly ('worlds' | 'locals' | 'boxes')[],
) =>
  createRootList(device, 'pass', (list, g) =>
    rootListEntries(
      list,
      g,
      reads.map((table) => liveBuffer(() => rt.rootWorlds?.[table])),
      () => undefined,
    ),
  )

/** Every group of the passes bound as their runs bind them (`dispatchRootList`, `composeGroup`). */
function bindAll(device: GPUDevice, lists: readonly RootList[], rt: Runtime) {
  const pipeline = { getBindGroupLayout: () => ({}) } as unknown as GPUComputePipeline
  for (const list of lists)
    list.groups.forEach((held, g) => {
      held.identity.entries[0] ??= list.entries(list, g)
      composeGroup(device, held, pipeline)
    })
  const gpu = rt.compose!.gpu!
  gpu.rootGroup.identity.entries[0] ??= rootEntries(rt, gpu)
  gpu.worldsGroup.identity.entries[0] ??= worldEntries(rt, gpu)
  composeGroup(device, gpu.rootGroup, pipeline)
  composeGroup(device, gpu.worldsGroup, pipeline)
}

/** `rt`'s three tables, weakly. */
const tablesOf = ({ rootWorlds }: Runtime) =>
  [rootWorlds!.worlds!, rootWorlds!.boxes!, rootWorlds!.locals!].map((table) => new WeakRef(table))

test('root tables outgrown or compacted are reached by no group of the root boxes, the tree leaves or the composition, which a still scene does not run', async () => {
  installGpuGlobals()
  const device = keepingNothing()
  const selectionRoots = [at(1), at(2), at(3), at(4)]
  const rt = { layout: { selectionRoots } } as never as Runtime
  const boxes = listOver(device, rt, ['worlds', 'locals', 'boxes']),
    leaves = listOver(device, rt, ['worlds']),
    copies = listOver(device, rt, ['worlds'])
  rt.rootBoxes = { pass: boxes } as never
  rt.treeLeaves = { pass: leaves, copies } as never
  rt.compose = { roots: 0, parentOf: new Uint32Array(0), gpu: createComposeGpu(device, 4) } as never
  const lists = [boxes, leaves, copies]
  sendRootWorlds(rt, device)
  bindAll(device, lists, rt)
  const first = tablesOf(rt)
  // The tables outgrown: nothing the passes follow moved, none runs.
  for (let x = 5; x <= 40; x++) selectionRoots.push(at(x))
  sendRootWorlds(rt, device)
  destroyRetired(device)
  assert.ok(
    await collectUntil(() => first.every((table) => !table.deref())),
    'the outgrown tables reached by none',
  )
  for (const list of lists)
    assert.ok(
      list.groups.every((held) => !held.group),
      'groups let go',
    )
  // Their next run makes them again, over the grown tables.
  bindAll(device, lists, rt)
  const grown = tablesOf(rt)
  // A compaction remakes the tables, the second root let go: the same.
  const none = renumberingOf(0, () => true)
  renumberHeld(rt.layout, {
    roots: renumberingOf(selectionRoots.length, (old) => old !== 1),
    packed: none,
    items: none,
  })
  destroyRetired(device)
  assert.ok(
    await collectUntil(() => grown.every((table) => !table.deref())),
    'the compacted tables reached by none',
  )
})

/** The shadows' diff of the boxes and the casters' decode run once over `rt`'s tables, as a frame
 *  that casts runs them (`encodeCastDiff`, `encodeCasterDecode`). */
function castOver(rt: Runtime, device: GPUDevice) {
  const ask = followRoots(rt, device)
  assert.ok(ask?.diff, 'the diff asked')
  const encoder = device.createCommandEncoder()
  const steps = new ComputeRun().begin(encoder)
  encodeCastDiff(rt, device, steps, ask, encoder)
  steps.end()
  const feed = ensureCasterFeed(rt, device, 8)
  assert.ok(bindCasterInputs(rt, feed), 'the casters bound')
  const pass = device.createCommandEncoder().beginComputePass()
  encodeCasterDecode(rt, pass, feed)
  pass.end()
}

/** Every list the fake device keeps of what it made and was handed let go: what reaches the old
 *  tables then is the session's. */
function forgetRecords(gpu: ReturnType<typeof fakeDevice>) {
  for (const list of Object.values(gpu)) if (Array.isArray(list)) list.length = 0
}

// The diff of the boxes runs only once something moved, the casters' decode only in a frame that
// casts: each kept the tables it last named — the diff its entries and its two groups, the casters
// the worlds their inputs name and the decode's group over them —, retired and destroyed, until it
// ran again. Mutants: no let-go of the diff, of the casters' inputs, or of the decode's groups: red.
test('root tables compacted are reached by neither the shadows’ diff of the boxes nor the casters’ decode, which a still scene does not run', async () => {
  const gpu = fakeDevice()
  const { device } = gpu
  await Promise.all([
    ...castDiffStages(device).map((stage) => stage.prepare()),
    casterDecode(device).prepare(),
  ])
  const buffer = () => device.createBuffer({ size: 256, usage: GPUBufferUsage.STORAGE })
  const selectionRoots = [at(1), at(2), at(3), at(4)].map((root) => ({ ...root, pages: [{}] }))
  const rt = {
    layout: { selectionRoots, placement: { packedCount: selectionRoots.length } },
    lights: { mobility: createShadowMobility(), changes: createShadowChanges(SHADOW_CHANGE_BOXES) },
    rootBoxes: { written: 0 },
    run: { gpuSelection: { info: buffer() } },
    vis: {
      rootOffsets: { rowOf: () => undefined },
      placementGpu: { buffer: buffer(), outputs: buffer(), fades: buffer() },
    },
    context: {},
    gpu: { device },
  } as never as Runtime
  sendRootWorlds(rt, device)
  castOver(rt, device)
  const held = tablesOf(rt)
  // A compaction remakes the tables, the second root let go; nothing moves, no light casts.
  const none = renumberingOf(0, () => true)
  renumberHeld(rt.layout, {
    roots: renumberingOf(selectionRoots.length, (old) => old !== 1),
    packed: none,
    items: none,
  })
  destroyRetired(device)
  forgetRecords(gpu)
  assert.ok(
    await collectUntil(() => held.every((table) => !table.deref())),
    'the compacted tables reached by none',
  )
  assert.equal(rt.lights.casters!.inputs.rootWorlds, undefined, "out of the casters' inputs")
})
