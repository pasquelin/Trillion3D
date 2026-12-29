// A source let go while its roots wait for the cut that takes them (`leavingRoots.ts`): they leave
// the wait, with their pages and their primitive, before that cut is packed; where a cut holds them
// already, they leave as it is adopted. Left waiting, the 48 000 copies of a mesh handed over to its
// own cut before any image drew its stand-in were packed twice, past what the device holds: nothing
// that waited with them was drawn (#1606).
import test from 'node:test'
import assert from 'node:assert/strict'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { primitive, session } from '../append/appendSession.fixture.ts'
import { releaseWebgpuPlacements } from '../append/webgpuRelease.ts'
import { sourcePrimitive } from '../append/classMoves.ts'
import { adoptGrownCut } from '../webgpuGrownCut.ts'
import { startGrownCut } from './grownCutStart.ts'
import { askNodeRoom } from './growthOf.ts'

type World = Awaited<ReturnType<typeof session>>

/** `world` with two meshes joined, their roots waiting, the pages of the first told as they go. */
async function waiting(world: World) {
  const { rt, add } = world
  const forgotten: string[] = []
  rt.context.readPage = async () => new Uint32Array([0, 1, 2])
  rt.context.forgetPages = (urls) => void appendAll(forgotten, urls)
  const standIn = await add(3, primitive(8, 'fresh')),
    own = await add(3, primitive(9, 'own'))
  assert.equal(standIn.refused ?? own.refused, undefined)
  const waits = (rows: unknown) =>
    (rt.growth?.roots ?? []).filter((root) => root.placement?.rows === rows).length
  return { rt, standIn, own, forgotten, waits }
}

/** The cut over the roots that wait, made and adopted. */
async function adopted(rt: World['rt']) {
  startGrownCut(rt)
  await rt.growth?.making
  assert.ok(adoptGrownCut(rt), 'the roots that wait joined')
}

/** `standIn` gone, `own` alone drawn: its three roots beside the one the session opened on. */
function gone({ rt, standIn, own, forgotten }: Awaited<ReturnType<typeof waiting>>) {
  const live = rt.layout.selectionRoots.filter((root) => !root.left)
  assert.equal(live.length, 1 + 3)
  assert.equal(live.filter((root) => root.placement?.rows === own.rows).length, 3)
  assert.ok(forgotten.includes('fresh') && !forgotten.includes('own'), 'its pages alone')
  assert.ok(!rt.setup.coverUrls.has('fresh') && rt.setup.coverUrls.has('own'))
  assert.equal(sourcePrimitive(rt, standIn.source), undefined, 'its primitive left')
  assert.equal(rt.growth?.leaving, undefined, 'nothing kept of it')
}

// Mutant, red: the roots of a source let go left in the wait.
test('the roots of a source let go while they wait are packed in no cut', async () => {
  const world = await session(1)
  try {
    const all = await waiting(world)
    const { rt, standIn, own, waits } = all
    assert.equal(waits(standIn.rows), 3)
    releaseWebgpuPlacements(rt, standIn.source)
    startGrownCut(rt)
    assert.deepEqual([waits(standIn.rows), waits(own.rows)], [0, 3])
    await rt.growth?.making
    assert.ok(adoptGrownCut(rt))
    assert.equal(rt.layout.selectionRoots.length, 1 + 3, 'no rank for them')
    gone(all)
  } finally {
    world.dispose()
  }
})

// Mutant, red: the sources noted never let go once adopted.
test('those a cut holds already leave as it is adopted', async () => {
  const world = await session(1)
  try {
    const all = await waiting(world)
    startGrownCut(all.rt) // taken in place, or a cut made over them
    releaseWebgpuPlacements(all.rt, all.standIn.source)
    assert.equal(all.waits(all.standIn.rows), 3, 'kept in the order the cut packed')
    if (!adoptGrownCut(all.rt)) await adopted(all.rt)
    gone(all)
  } finally {
    world.dispose()
  }
})

// Mutant, red: the landed cut released only after the roots let go were packed again.
test('a cut landed over them with no room for the rest goes first: the next packs them no more', async () => {
  const world = await session(1)
  try {
    const all = await waiting(world)
    const { rt, standIn, own, waits } = all
    let disposed = 0
    const full = { appendRoots: () => false, dispose: () => void disposed++ }
    rt.growth!.ready = { cut: full as never, roots: 1 + 3 }
    askNodeRoom(rt) // the running cut takes none in place
    releaseWebgpuPlacements(rt, standIn.source)
    startGrownCut(rt)
    assert.deepEqual([disposed, waits(standIn.rows), waits(own.rows)], [1, 0, 3])
    await rt.growth?.making
    assert.ok(adoptGrownCut(rt))
    gone(all)
  } finally {
    world.dispose()
  }
})
