// The clusters whose finer group came in, in a packing whose HLOD actors take slots in turn
// (`finerPages.ts`, `pack/packSlots.ts`): a slot no actor sits in names nothing, and an actor's
// clusters are told under its own placements, whatever slot it sits in and whoever sat there before.
import test from 'node:test'
import assert from 'node:assert/strict'
import { packings } from './pack/packSlots.fixture.ts'
import { SLOT_CLUSTERS, seatActor, slotInfoBase, slotsOf, unseatActor } from './pack/packSlots.ts'
import { createFinerPages, type FinerPages, type FinerShare } from './finerPages.ts'
import type { DagRoot } from './types.ts'

/** The shares a take hands over, all of them told. */
function taking(finer: Pick<FinerPages, 'take'>) {
  const shares: FinerShare[] = []
  finer.take((share) => shares.push(share) > 0)
  return shares
}

const placementsIn = (share: FinerShare) => {
  const seen: number[] = []
  share.visit((w) => seen.push(w))
  return seen.sort((a, b) => a - b)
}

/** World `seed`, `scale` times as large, of 24 free slots, its finer pages, and its actors by falling
 *  size: the eighth's are placed twice each. */
function world(seed = 8, scale = 1) {
  const { cut, placementsOf } = packings(seed, 24, scale)
  const actors = [...placementsOf.values()].sort((a, b) => sizeOf(b[0]) - sizeOf(a[0]))
  function sizeOf(w: number) {
    return cut.cutLinks[w].pageCount
  }
  return { cut, actors, sizeOf, finer: createFinerPages(cut) }
}

test('slots no actor sits in name nothing, whatever else is named', () => {
  const { cut, finer } = world()
  assert.ok(cut.shares.includes(-1), 'the packing keeps empty slots')
  finer.note(0)
  const [share, ...others] = taking(finer)
  assert.equal(share.first, cut.shares[0])
  assert.deepEqual(others, [])
  assert.equal(finer.waiting, false)
  finer.note(slotInfoBase(cut.slots!, 0))
  assert.deepEqual(taking(finer), [], 'a cluster of an actor that left')
  assert.equal(finer.waiting, false)
})

test('an actor is told under its own placements, in any slot, after any other', () => {
  const { cut, actors, sizeOf, finer } = world(),
    slots = cut.slots!,
    [large, small] = [actors[0], actors.at(-1)!]
  finer.note(0)
  taking(finer)
  for (const [placements, at] of [
    [small, 0],
    [large, 0],
    [small, slotsOf(cut.worldSources[large[0]] as DagRoot)],
  ] as const) {
    seatActor(cut, at, placements)
    const last = sizeOf(placements[0]) - 1
    finer.note(slotInfoBase(slots, at) + last)
    const shares = taking(finer)
    assert.deepEqual(
      shares.map((share) => [share.first, share.ranks, share.pageCount, placementsIn(share)]),
      [[placements[0], [last], last + 1, [...placements]]],
    )
    for (const w of placements) assert.equal(finer.firstOf(w), placements[0])
    unseatActor(cut, at, placements)
  }
})

test('a cluster past an actor’s first slot is told under that actor', () => {
  const { cut, actors, sizeOf, finer } = world(2, 8)
  assert.ok(sizeOf(actors[0][0]) > SLOT_CLUSTERS, 'an actor of more than one slot')
  seatActor(cut, 1, actors[0])
  finer.note(slotInfoBase(cut.slots!, 2))
  assert.deepEqual(
    taking(finer).map(({ first, ranks }) => [first, ranks]),
    [[actors[0][0], [SLOT_CLUSTERS]]],
  )
})
