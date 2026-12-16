// A run of a parent's roots linked at new locals — copies of a model's instances written by the wind
// under a still object — costs those roots alone: their world versions, the writes the readers of
// the roots are told of, their entries; the thousands the parent composes besides stand untouched, and the distance fields poll
// those alone (the primitives marked dirty). A parent's move
// still moves them all.
import test from 'node:test'
import assert from 'node:assert/strict'
import { rootsRevision, writtenRank } from '../../geometry/selection/rootsRevision.ts'
import { createChangedRuns } from '../../geometry/residency/ranges.ts'
import { multiplyMatrix4 } from '../../../../math/src/matrix/matrix4.ts'
import { createPlacementRows, type PlacementRows } from '../rows/rows.ts'
import { composeRuntime } from './composeRuntime.fixture.ts'
import { composeWebgpuPlacements } from './gpuCompose.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { createObjectTracker } from '../../lighting/distanceField/objectTracker.ts'
import { atlas, field } from '../../lighting/distanceField/objectTracker.fixture.ts'

const HELD = 4096
const WRITTEN = [7, 8, 9, 2000, 2001, 4095]

/** A local matrix: a translation to (`x`, 0, `z`) leaning by `lean` about z. */
const local = (x: number, z: number, lean = 0) => {
  const c = Math.cos(lean),
    s = Math.sin(lean)
  return [c, s, 0, 0, -s, c, 0, 0, 0, 0, 1, 0, x, 0, z, 1]
}

/** Row `index` of `rows` linked where it stands in the forest (`held`), or written anew: moved
 *  to `z` 9 and leaning 0.1 rad. */
const linkOf = (rows: PlacementRows, index: number, held = true) => ({
  rows,
  index,
  local: held ? local(index % 64, index >> 6) : local(index % 64, 9, 0.1),
})

/** `HELD` blended roots under one parent, every one linked whole, each page an entry of its own,
 *  rows of a partition (`partition`, their cells column made) or a loaded model's; the selection
 *  hears each root touched and each group named. */
function forest(partition = true) {
  const rows = partition ? { ...createPlacementRows(HELD), cells: [] } : createPlacementRows(HELD)
  const roots = Array.from({ length: HELD }, (_, index) => ({
    placement: { rows, index },
    world: { elements: new Float64Array(16) },
    worldAt: 0,
    pages: [{ transparent: true }],
    packedBase: index,
    mesh: 0,
  }))
  const heard = { touched: [] as number[], groups: [] as number[] }
  // The tree's seats: root 0 stands in group `root0` once set, the seating counts the trades and
  // `traded` lists the placements they moved; each group the slot names read counted.
  const seats = { seating: 0, root0: -1, traded: [] as number[], read: 0 }
  const selection = {
    composedPlacement: (rank: number) => void heard.touched.push(rank),
    groupOf: (rank: number) => (
      seats.read++,
      rank === 0 && seats.root0 >= 0 ? seats.root0 : rank >> 6
    ),
    get treeSeating() {
      return seats.seating
    },
    takeTraded(visit: (w: number) => void) {
      for (const w of seats.traded) visit(w)
      seats.traded.length = 0
    },
    groupsMoved: (groups: ArrayLike<number>) => void appendAll(heard.groups, groups),
  }
  const rt = composeRuntime(roots, { gpuSelection: selection })
  const posed = createChangedRuns()
  Object.assign(rt.blendState, {
    table: { entryOf: (page: number) => page },
    occlusionPosed: posed,
  })
  const parent = {},
    world = local(5, -3)
  const links = roots.map((_, index) => linkOf(rows, index))
  composeWebgpuPlacements(rt, parent, world, links, true)
  posed.clear()
  heard.touched.length = heard.groups.length = 0
  return { rt, rows, roots, posed, heard, parent, world, seats }
}

/** The ranks the roots' readers were told of between two revisions, each once. */
function namedSince(from: number) {
  const named = new Set<number>()
  for (let write = from; write < rootsRevision(); write++) named.add(writtenRank(write))
  return { writes: rootsRevision() - from, named: [...named].sort((a, b) => a - b) }
}

test('roots linked at new locals under a still parent cost those roots alone', () => {
  const { rt, rows, roots, posed, heard, parent, world } = forest()
  const versions = roots.map((root) => root.worldAt)
  const from = rootsRevision()
  const written = WRITTEN.map((index) => linkOf(rows, index, false))
  composeWebgpuPlacements(rt, parent, world, written, false)
  const moved = roots.flatMap((root, rank) => (root.worldAt !== versions[rank] ? [rank] : []))
  assert.deepEqual(moved, WRITTEN, 'the world versions of the roots written alone')
  assert.deepEqual(namedSince(from), { writes: WRITTEN.length, named: WRITTEN }, 'one write each')
  assert.deepEqual([...posed.take()], WRITTEN, 'their entries alone posed again')
  assert.deepEqual(heard.touched, WRITTEN, 'their tree leaves alone touched')
  assert.deepEqual(heard.groups, [], 'no group of the slot named whole')
  // Each written root reads its new composed world, the others the one they held.
  const expected = (matrix: number[]) => {
    const out = new Float64Array(16)
    multiplyMatrix4(out, Float64Array.from(world), Float64Array.from(matrix))
    return Array.from(out)
  }
  assert.deepEqual(Array.from(roots[2000].world.elements), expected(local(2000 % 64, 9, 0.1)))
  assert.deepEqual(Array.from(roots[10].world.elements), expected(local(10, 0)))
})

test('the same locals written again move nothing; a parent’s move moves every root it composes', () => {
  const { rt, rows, roots, posed, heard, parent, world } = forest()
  const again = WRITTEN.map((index) => linkOf(rows, index))
  const from = rootsRevision()
  composeWebgpuPlacements(rt, parent, world, again, false)
  assert.equal(rootsRevision(), from, 'a link that stands as held writes nothing')
  assert.deepEqual([...posed.take()], [])
  const versions = roots.map((root) => root.worldAt)
  composeWebgpuPlacements(rt, parent, local(6, -3), [], false)
  assert.ok(
    roots.every((root, rank) => root.worldAt !== versions[rank]),
    'every root moved',
  )
  assert.equal(posed.take().length, HELD, 'every entry posed again')
  assert.equal(heard.groups.length, HELD >> 6, 'every group of the slot fits again')
})

test('a parent’s move names the groups its roots stand in now, the tree’s seats traded since the last', () => {
  const { rt, heard, parent, seats } = forest()
  composeWebgpuPlacements(rt, parent, local(6, -3), [], false)
  heard.groups.length = 0
  // The tree traded root 0 into group 99 (`treeSeats.ts`).
  seats.root0 = 99
  seats.seating++
  seats.traded.push(0)
  seats.read = 0
  composeWebgpuPlacements(rt, parent, local(7, -3), [], false)
  assert.ok(heard.groups.includes(99), 'the group root 0 stands in now fits again')
  assert.ok(heard.groups.includes(0), 'its old group, which holds others of the slot, too')
  assert.equal(heard.groups.length, (HELD >> 6) + 1)
  assert.equal(seats.read, 1, 'the traded root alone read again, not every root of the slot')
})

test('a parent of no partition’s row keeps its groups through the seats’ trades, which never move its roots', () => {
  const { rt, heard, parent, seats } = forest(false)
  composeWebgpuPlacements(rt, parent, local(6, -3), [], false)
  heard.groups.length = 0
  // The seats traded elsewhere: the list the slot named stands, not made again.
  seats.root0 = 99
  seats.seating++
  seats.traded.push(0)
  composeWebgpuPlacements(rt, parent, local(7, -3), [], false)
  assert.ok(!heard.groups.includes(99), 'the list named before the trade')
  assert.equal(heard.groups.length, HELD >> 6)
})

test('the distance fields poll the roots written alone, not the thousands composed beside them', () => {
  const { rt, rows, roots, parent, world } = forest()
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas)
  let polled = 0
  const sync = () => {
    polled = 0
    tracker.sync(roots, () => (polled++, false), 0, 1e9, rootsRevision(), writtenRank)
    return polled
  }
  sync()
  tracker.takeUpload()
  assert.equal(sync(), 0, 'a still frame polls none')
  const written = WRITTEN.map((index) => linkOf(rows, index, false))
  composeWebgpuPlacements(rt, parent, world, written, false)
  assert.equal(sync(), WRITTEN.length, 'the written roots alone polled')
  assert.deepEqual(tracker.takeUpload(), WRITTEN, 'their records alone written again')
})
