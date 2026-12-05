// The placement tree followed by the cut's run: whatever moved since it was last read — a pose a
// send moved, a park, a mark, a composition, an append — is refitted by the one GPU pass before the
// next cut reads it, over the groups it touched alone, its leaves named to the GPU's one writer of
// them. The pass's words are proven bitwise against the CPU fit in `treeRefitWgsl.test.ts`, the
// leaves' in `../../../placement/tree/treeLeavesWgsl.test.ts`; here, what is named and encoded, and that no
// leaf is ever taken on the CPU. On a generated field.
import test from 'node:test'
import assert from 'node:assert/strict'
import { placementField } from '../placement/placementTree.fixture.ts'
import { packDagSelection } from '../pack/pack.ts'
import { dagRootCounts } from '../pack/packCapacity.ts'
import { createDagResources } from '../resources.ts'
import { createDagRuntime } from '../runtime/runtime.ts'
import type { RootsOnGpu } from '../runtime/runtimeOps.ts'
import { createSelectionUniforms } from '../../../gpu/core/selection.ts'
import { TREE_REFIT_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { BACKEND } from '../../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { commandArgs } from '../../../../../../tests/kit/fakeDevice/fakeRenderPass.ts'
import { heldCompiles, pipelinesSettled } from '../../../lighting/deferred/compileLedger.ts'
import { hostStretches } from '../hostStretches.fixture.ts'
import { armed } from '../../../frame/loop/framePipelines.fixture.ts'
import { startProgramsAhead } from '../../../frame/loop/framePipelines.ts'
import { cutRecordsBound } from '../shader/copyCull.fixture.ts'
import { OCCLUSION_TREE_STALE } from '../shader/occlusionWgsl.ts'
import { viewWord } from '../viewLayout.ts'

/** A field of `side`² placements cut on a mock device, its tree followed by the run itself
 *  (`createDagRuntime`) over a writer of leaves that records what each fit names — `ready` once
 *  the worlds are on the GPU — one of them an instance of an assembly, in a packing with room, when
 *  `wide`: its leaves hold the balls of the groups above instances' roots —, its leaves holding the
 *  copies' cull points while `copies` says so; what the run sent and encoded, and `cut`. */
async function followed(side = 40, ready = { now: true }, wide = false, copies = { now: false }) {
  installGpuGlobals()
  const roots = placementField(side, 6)
  if (wide) roots[0].rootParent = { error: 2, sphere: [0, 0, 0, 4] }
  const packed = packDagSelection(
      roots,
      wide ? { ...dagRootCounts(roots), ahead: true } : undefined,
    ),
    gpu = fakeDevice({
      ...BACKEND,
      packed,
      limits: { maxBufferSize: 2 ** 30, maxStorageBufferBindingSize: 2 ** 28 },
    })
  const named: { ranks: number[]; whole: boolean; copies: boolean }[] = []
  const onGpu: RootsOnGpu = {
    roots: hostStretches(packed).roots,
    leaves: {
      ready: () => ready.now,
      copies: () => copies.now,
      encode: (_encoder, tables, { ranks, count, whole }) =>
        void named.push({
          ranks: Array.from(ranks.subarray(0, count)),
          whole,
          copies: tables.copies,
        }),
    },
  }
  const resources = (await createDagResources(gpu.device, packed))!
  const selection = createDagRuntime(resources, onGpu)
  const sent = (label: string) =>
    gpu.writes
      .filter((write) => write.buffer.label === label)
      .reduce((n, w) => n + w.data.byteLength, 0)
  const state = () => ({
    leafBytes: sent('Trillion3D placement tree leaf boxes'),
    fits: named.length,
    nodes: sent('Trillion3D placement tree refit ids') / 4,
    passes: gpu.commands.filter((command) => command === `compute ${TREE_REFIT_PASS}`).length,
  })
  const cut = () => selection.dispatch(createSelectionUniforms())
  // The first cut starts the kernels (no frame waits for them) and fits nothing; the next fits.
  cut()
  const heldAtFirst = heldCompiles(gpu.device)
  await pipelinesSettled(gpu.device)
  cut()
  await selection.flush()
  const moved = (w: number) => {
    const next = packed.worlds.slice()
    ;(roots[w].world.elements as Float64Array)[12] += 1000
    next[w * 16 + 12] += 1000
    return next
  }
  return { packed, selection, state, cut, moved, named, heldAtFirst, gpu }
}

test('no change, no refit: a cut over a still tree sends and encodes nothing', async () => {
  const { state, cut } = await followed()
  const before = state()
  cut()
  assert.deepEqual(state(), before)
})

test('the first fit names every leaf, and no leaf is ever sent from the CPU', async () => {
  const { selection, state, cut, moved, named } = await followed()
  assert.equal(named[0].whole, true, 'every leaf, at the first fit')
  selection.updateWorlds(moved(70), Int32Array.of(70))
  cut()
  assert.equal(named.at(-1)!.whole, false)
  assert.equal(state().leafBytes, 0, 'the leaves are the GPU’s alone')
})

test('nothing fits before the worlds the leaves read are on the GPU', async () => {
  const ready = { now: false },
    { state, cut } = await followed(40, ready)
  assert.equal(state().passes, 0, 'the nodes stay open: no plane rejects them')
  ready.now = true
  cut()
  assert.equal(state().passes, 1, 'the first fit, once they are')
})

// A move the tree cannot fit yet — its kernels not ready — leaves its cells' boxes not their
// members': the cut is told so in its occlusion word (#1618, I5), and reads none of them till a fit.
test('a cut over a tree whose fit is owed says it stale in its occlusion word, a fit clears it', async () => {
  const ready = { now: true },
    { selection, cut, moved, gpu } = await followed(40, ready)
  const stale = () => {
    const sent = gpu.writes.filter((write) => write.buffer.label === 'Trillion3D DAG uniforms')
    const data = sent.at(-1)!.data
    const words = new Uint32Array(data.buffer, data.byteOffset, data.byteLength / 4)
    return (words[viewWord('occlusion')] & OCCLUSION_TREE_STALE) !== 0
  }
  assert.equal(stale(), false, 'fitted')
  ready.now = false
  selection.updateWorlds(moved(7), Int32Array.of(7))
  cut()
  assert.equal(stale(), true, 'a move, no fit')
  ready.now = true
  cut()
  assert.equal(stale(), false, 'fitted again')
})

test('a pose a send moves refits its group and the nodes above it, never the whole tree', async () => {
  const { packed, selection, state, cut, moved, named } = await followed(160)
  const tree = packed.placementTree!,
    total = tree.levels.reduce((sum, { count }) => sum + count, 0),
    before = state()
  selection.updateWorlds(moved(70), Int32Array.of(70))
  cut()
  let after = state()
  assert.deepEqual(named.at(-1)!.ranks, [70], 'the moved placement’s leaf named')
  assert.equal(after.passes - before.passes, 1, 'one pass')
  assert.equal(after.nodes - before.nodes, tree.levels.length, 'a node per level of the tree')
  assert.ok(tree.levels.length < total / 6)
  // A host walk names none: the poses its send moved refit their groups alone, as a call's.
  const walked = after
  selection.updateWorlds(moved(70))
  cut()
  after = state()
  assert.deepEqual(named.at(-1)!.ranks, [70])
  assert.equal(after.nodes - walked.nodes, tree.levels.length)
})

test('a park, a mark past what a box holds, and an append each fit their group at the next cut', async () => {
  const { selection, state, cut } = await followed()
  let before = state()
  selection.markWorld(70, 1 << 16)
  cut()
  assert.equal(state().passes - before.passes, 1, 'the mark')
  before = state()
  selection.parkWorld(70, true)
  cut()
  assert.equal(state().passes - before.passes, 1, 'the park')
  before = state()
  cut()
  assert.equal(state().passes, before.passes, 'a still cut after')
})

test('a root a parent composes has its leaf named like any other, its parent’s move its groups', async () => {
  const { selection, state, cut, named } = await followed(40)
  const before = state()
  selection.composedPlacement(70, true)
  cut()
  const after = state()
  assert.deepEqual(named.at(-1)!.ranks, [70], 'its leaf, from the world the GPU composed')
  assert.equal(after.passes - before.passes, 1)
  // The parent moved: the groups its roots stand in are named, and fit with no placement named.
  const group = selection.groupOf(70)
  assert.ok(group >= 0)
  selection.groupsMoved([group])
  cut()
  assert.equal(state().passes - after.passes, 1)
  assert.deepEqual(named.at(-1)!.ranks, [], 'the composed leaves are the pass’s own list')
  assert.equal(state().nodes - after.nodes, 2 /* levels of a 1600-placement tree */)
})

test('a group set above an instance’s root, taken back or changed, fits the leaf that holds its ball at the next cut, a group read again none', async () => {
  const { selection, state, cut, named } = await followed(40, { now: true }, true)
  const group = { error: 6.5, sphere: [1.25, -2, 3, 40] as const }
  let before = state()
  assert.equal(selection.rootParentWorld(70, group), true)
  cut()
  assert.deepEqual(named.at(-1)!.ranks, [70], 'its leaf, written again with the ball')
  assert.equal(state().passes - before.passes, 1)
  before = state()
  assert.equal(selection.rootParentWorld(70, { ...group }), true)
  cut()
  assert.equal(state().passes, before.passes, 'the same group: nothing to fit')
  assert.equal(selection.rootParentWorld(70, { ...group, error: 3 }), true)
  cut()
  assert.equal(state().passes - before.passes, 1, 'another group')
  before = state()
  selection.rootParentWorld(70, undefined)
  cut()
  assert.equal(state().passes - before.passes, 1, 'the group taken back')
})

test('a cut whose leaves are narrow takes no group above an instance’s root; a wide one does', async () => {
  const { selection, packed, state, cut } = await followed(40)
  assert.equal(packed.parentNode, undefined, 'its packing names none')
  const before = state()
  assert.equal(selection.treeParented, false, 'the narrow kernel is asked for')
  assert.equal(selection.rootParentWorld(70, { error: 6.5, sphere: [1, 2, 3, 4] }), false)
  cut()
  assert.equal(state().passes, before.passes, 'nothing was written, nothing fits')
  assert.equal(selection.rootParentWorld(70, undefined), true)
  assert.equal(packed.parentNode, undefined, 'no column was made in place')
  const wide = await followed(40, { now: true }, true)
  assert.equal(wide.selection.treeParented, true)
  assert.equal(wide.selection.rootParentWorld(70, { error: 6.5, sphere: [1, 2, 3, 4] }), true)
})

test('a tree has its refit compiled once `startProgramsAhead` ran, never at its cut’s making, no frame waiting for it: asleep in its room, no pass binds it until an append wakes it; followed, a cut fits nothing until it landed, the tree keeping its open boxes', async () => {
  for (const room of [true, false]) {
    installGpuGlobals()
    const roots = placementField(room ? 2 : 40, 6),
      packed = packDagSelection(roots, room ? { ...dagRootCounts(roots), worlds: 1024 } : undefined)
    assert.equal(!!packed.roomTree && !packed.placementTree, room, 'its tree sleeps in its room')
    const gpu = fakeDevice({ ...BACKEND, packed })
    const resources = (await createDagResources(gpu.device, packed))!
    const selection = createDagRuntime(resources, {
      roots: hostStretches(packed).roots,
      leaves: { ready: () => false, encode: () => undefined },
    })
    const compiled = () => gpu.computePipelines.some(({ label }) => label === TREE_REFIT_PASS)
    await pipelinesSettled(gpu.device)
    assert.ok(!compiled(), 'none at its cut’s making, where the first image’s programs compile')
    const { rt } = armed()
    Object.assign(rt.gpu, { device: gpu.device })
    Object.assign(rt.run, { gpuSelection: selection })
    Object.assign(rt.layout, { selectionRoots: [{}] })
    startProgramsAhead(rt)
    assert.ok(!heldCompiles(gpu.device).includes(TREE_REFIT_PASS), 'no frame waits for its refit')
    await pipelinesSettled(gpu.device)
    assert.ok(compiled(), 'its refit compiled once `startProgramsAhead` ran')
  }
  const seated = await followed(40)
  assert.ok(
    !seated.heldAtFirst.includes(TREE_REFIT_PASS),
    "no frame waits for a followed tree's refit",
  )
})

/** The cut's variant for copies asked over records of its own, its making let land; and whether a
 *  pass of the cuts so far set a cut's group over them: the variant ran. Its making makes such a
 *  group already, which runs once taken. */
async function askedCopies({ selection, gpu }: Awaited<ReturnType<typeof followed>>) {
  const records = { label: 'records' } as unknown as GPUBuffer
  selection.drawCopies(records)
  for (let k = 0; k < 50; k++) await new Promise((resolve) => setImmediate(resolve))
  const ran = () =>
    cutRecordsBound(
      gpu.computePasses.flatMap(({ commands }) =>
        commandArgs(commands, 'setBindGroup').map(([, group]) => group as GPUBindGroupDescriptor),
      ),
    ).includes(records)
  return { records, ran }
}

test('a cut whose placements take no tree runs its variant for copies once made: no group waits for a cull point', async () => {
  const field = await followed(8)
  assert.equal(field.packed.placementTree, undefined, 'one group would hold its 64 placements')
  const { ran } = await askedCopies(field)
  field.cut()
  assert.equal(ran(), true)
})

test('leaves that come to hold the copies’ cull points are all written again in one fit, and the cut takes its variant for copies only once they are', async () => {
  const copies = { now: false }
  const field = await followed(40, { now: true }, false, copies)
  const { selection, cut, named, packed } = field
  assert.ok(packed.placementTree, 'its placements take a tree')
  const { records, ran } = await askedCopies(field)
  cut()
  assert.equal(ran(), false, 'made, held: the groups hold no copy’s cull point yet')
  copies.now = true
  cut()
  assert.deepEqual(
    [named.at(-1)!.whole, named.at(-1)!.copies],
    [true, true],
    'every leaf written again, with the cull points',
  )
  selection.drawCopies(records)
  const fits = named.length
  cut()
  assert.equal(ran(), true, 'the variant runs from the next image')
  assert.equal(named.length, fits, 'one whole fit, then none while nothing moves')
})
