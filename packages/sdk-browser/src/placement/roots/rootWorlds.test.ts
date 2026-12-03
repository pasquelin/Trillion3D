// The roots' double worlds grow on the GPU (`rootWorlds.ts`): a world the composition wrote — one
// the CPU never sends — survives the tables outgrowing their roots, as the world boxes do, so no
// pass reads a zeroed world between the growth and the next composition; and roots the running cut
// took in place before they join are sent at their ranks and listed for the root boxes pass, the
// one writer of their stretch; a compaction of the ranks keeps every table of a root that stays at
// its new rank, copied on the GPU, and what is still to send at it; and the old tables, replaced by a
// growth or a compaction, are named no more by the group the transparent entries' pass made over
// them, which a still scene never runs again. Generated roots, one composed under a parent.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { NO_INDEX } from '../../../../math/src/constants.ts'
import { packDoubles } from '../../../../math/src/float/splitDouble.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import { noteRootWorld, sendRootWorlds } from './rootWorlds.ts'
import { ROOT_WORLD_WORDS } from './rootWorldSends.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { renumberHeld, renumberingOf } from '../ranks/rankMap.ts'
import { createEntryCorners } from '../../blend/transparent/entryCorners.ts'
import { liveBuffer } from '../../gpu/bind/liveEntries.ts'

const at = (x: number) => ({
  world: { elements: Float64Array.of(1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1) },
})

test('a composed world survives the root tables growing', () => {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice
  const selectionRoots = [at(1), at(2)],
    parentOf = new Uint32Array(64).fill(NO_INDEX)
  // Root 1 is composed: its world is the GPU's, never the CPU's.
  parentOf[1] = 0
  const rt = {
    layout: { selectionRoots },
    compose: { roots: 64, parentOf },
  } as never as Parameters<typeof sendRootWorlds>[0]
  sendRootWorlds(rt, device)
  // The composition writes root 1's world on the GPU.
  const composed = Uint32Array.from({ length: ROOT_WORLD_WORDS }, (_, k) => 0x1000 + k)
  const before = rt.rootWorlds!.worlds!
  device.queue.writeBuffer(before, ROOT_WORLD_WORDS * 4, composed)
  for (let x = 3; x <= 40; x++) selectionRoots.push(at(x))
  sendRootWorlds(rt, device)
  const after = rt.rootWorlds!.worlds!
  assert.notEqual(after, before, 'the tables grew')
  // The image being encoded may still name the old tables: retired, freed after its submit.
  assert.ok(!fake.destroyed.includes(before), 'the old worlds are not destroyed at the growth')
  destroyRetired(device)
  assert.ok(fake.destroyed.includes(before), 'and go once the frame is submitted')
  const words = new Uint32Array((after as unknown as { data: Uint8Array }).data.buffer)
  assert.deepEqual(
    Array.from(words.subarray(ROOT_WORLD_WORDS, 2 * ROOT_WORLD_WORDS)),
    Array.from(composed),
    'the composed world, copied on the GPU',
  )
})

test('roots a cut took in place before they join are sent and listed for the root boxes pass', () => {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice
  const growth = { roots: [at(3), at(4)], appended: 0 }
  const rt = {
    layout: { selectionRoots: [at(1), at(2)] },
    growth,
  } as never as Parameters<typeof sendRootWorlds>[0]
  sendRootWorlds(rt, device)
  const held = rt.rootWorlds!
  held.roots.whole = false
  // The running cut appends both in place (`startGrownCut`): their stretch is the pass's to write.
  growth.appended = 2
  sendRootWorlds(rt, device)
  assert.deepEqual(Array.from(held.roots.ranks.take()), [2, 3])
  assert.deepEqual([held.sent, held.held], [2, 4])
  const words = new Uint32Array((held.worlds as unknown as { data: Uint8Array }).data.buffer),
    expected = new Uint32Array(ROOT_WORLD_WORDS)
  packDoubles(expected, 0, growth.roots[1].world.elements)
  assert.deepEqual(
    Array.from(words.subarray(3 * ROOT_WORLD_WORDS, 4 * ROOT_WORLD_WORDS)),
    Array.from(expected),
    'the world of the second, at its rank',
  )
})

test('roots taken in place are not sent again when they join: the one the cut never took alone is', () => {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice
  const growth = { roots: [at(3), at(4)], appended: 0 }
  const selectionRoots = [at(1), at(2)]
  const rt = {
    layout: { selectionRoots },
    growth,
  } as never as Parameters<typeof sendRootWorlds>[0]
  sendRootWorlds(rt, device)
  const held = rt.rootWorlds!
  held.roots.whole = false
  growth.appended = 2
  sendRootWorlds(rt, device)
  held.roots.ranks.clear()
  // They join at the ranks they were taken at, with a third the cut never took.
  appendAll(selectionRoots, growth.roots)
  selectionRoots.push(at(5))
  growth.appended = 0
  fake.writes.length = 0
  sendRootWorlds(rt, device)
  const label = (write: (typeof fake.writes)[number]) => (write.buffer as { label?: string }).label
  assert.deepEqual(
    fake.writes.filter((write) => label(write) === 'Trillion3D root worlds').map((w) => w.offset),
    [4 * ROOT_WORLD_WORDS * 4],
    'the one the cut never took',
  )
  assert.deepEqual(Array.from(held.roots.ranks.take()), [4])
})

test('a compaction keeps each root that stays at its new rank: its composed world copied, its move still to send', () => {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice
  const selectionRoots = [at(1), at(2), at(3), at(4)],
    parentOf = new Uint32Array(64).fill(NO_INDEX)
  // Root 2 is composed: its world is the GPU's, never the CPU's.
  parentOf[2] = 0
  const rt = {
    layout: { selectionRoots },
    compose: { roots: 64, parentOf },
  } as never as Parameters<typeof sendRootWorlds>[0]
  sendRootWorlds(rt, device)
  const held = rt.rootWorlds!,
    before = held.worlds!
  const composed = Uint32Array.from({ length: ROOT_WORLD_WORDS }, (_, k) => 0x1000 + k)
  device.queue.writeBuffer(before, 2 * ROOT_WORLD_WORDS * 4, composed)
  const sent = new Uint32Array((before as unknown as { data: Uint8Array }).data.buffer.slice(0))
  noteRootWorld(rt, 3)
  // The second root let go.
  const none = renumberingOf(0, () => true)
  renumberHeld(rt.layout, {
    roots: renumberingOf(4, (old) => old !== 1),
    packed: none,
    items: none,
  })
  assert.notEqual(held.worlds, before, 'copied into new tables')
  assert.ok(!fake.destroyed.includes(before), 'the old ones retired, not destroyed at once')
  const words = new Uint32Array((held.worlds as unknown as { data: Uint8Array }).data.buffer)
  const rank = (table: Uint32Array, at: number) =>
    Array.from(table.subarray(at * ROOT_WORLD_WORDS, (at + 1) * ROOT_WORLD_WORDS))
  assert.deepEqual(rank(words, 1), Array.from(composed), 'the composed world, at its new rank')
  assert.deepEqual(rank(words, 2), rank(sent, 3), 'the last world, at its new rank')
  assert.deepEqual([held.sent, held.held], [3, 3], 'the roots that stay')
  assert.deepEqual(Array.from(held.moved.take()), [2], 'the move still to send, at its new rank')
})

/** The transparent entries' pass's state over `rt`'s worlds, its group bound as its run binds it
 *  (`encodeEntryCorners`, `composeGroup`): what the group names, its identity holds. */
function entriesOver(rt: { rootWorlds?: { worlds?: GPUBuffer } }) {
  const entries = createEntryCorners()
  entries.group.identity.entries[0] = [
    { binding: 1, resource: liveBuffer(() => rt.rootWorlds?.worlds) },
  ]
  return entries
}
const bound = (entries: ReturnType<typeof entriesOver>) => {
  const moved = entries.group.identity.entriesMoved('pipeline')
  entries.group.group = {} as GPUBindGroup
  return moved
}

test('root tables replaced are named no more by the transparent entries pass, which a still scene does not run', () => {
  const fake = fakeDevice(),
    device = fake.device as unknown as GPUDevice
  const selectionRoots = [at(1), at(2), at(3), at(4)]
  const rt = { layout: { selectionRoots } } as never as Parameters<typeof sendRootWorlds>[0]
  const entries = entriesOver(rt)
  rt.blendState = { occlusionEntries: entries } as never
  sendRootWorlds(rt, device)
  const first = rt.rootWorlds!.worlds!
  bound(entries)
  assert.ok(entries.group.identity.next.includes(first), 'its group names the worlds')
  // The tables outgrown: no entry moved, the pass does not run.
  for (let x = 5; x <= 40; x++) selectionRoots.push(at(x))
  sendRootWorlds(rt, device)
  const grown = rt.rootWorlds!.worlds!
  assert.notEqual(grown, first, 'the tables grew')
  assert.equal(entries.group.group, undefined, 'its group let go')
  assert.ok(!entries.group.identity.next.includes(first), 'and the worlds it named')
  assert.ok(bound(entries), 'made again at its next run')
  assert.ok(entries.group.identity.next.includes(grown), 'over the new worlds')
  // A compaction remakes them: the same.
  const none = renumberingOf(0, () => true)
  renumberHeld(rt.layout, {
    roots: renumberingOf(selectionRoots.length, (old) => old !== 1),
    packed: none,
    items: none,
  })
  assert.notEqual(rt.rootWorlds!.worlds, grown, 'copied into new tables')
  assert.equal(entries.group.group, undefined, 'its group let go at the compaction')
  assert.ok(!entries.group.identity.next.includes(grown), 'and the worlds it named')
})
