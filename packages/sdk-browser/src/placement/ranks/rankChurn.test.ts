// Sources placed by rows join a running session and are let go for good, round after round, half of
// them blended: the roots let go come to outnumber those that stay, a cut is made beside the running
// one over these alone (`../growth/grownCutStart.ts`, `compactionDue`) and its adoption lets their
// ranks go (`compactSession.ts`). The tables a rank names — the roots, the catalogue's records, the
// transparent items and the transparent table's entries — hold at most twice the most that were
// ever live and 64 more (64 items' ranges for the entries), and every root that stays keeps its
// park, its mark and its world at its new rank, in the cut that draws it.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  emptySession,
  imagesUntil,
  rowSource,
  still,
  surfaceOf,
} from '../append/classMove.fixture.ts'
import { primitive } from '../append/appendSession.fixture.ts'
import { addWebgpuPlacements } from '../append/webgpuAppend.ts'
import { releaseWebgpuPlacements } from '../append/webgpuRelease.ts'
import { growthInFlight } from '../growth/growthOf.ts'
import { compactionDue } from '../growth/grownCutStart.ts'
import { rootMark } from '../../geometry/dag/placement/rootReach.ts'
import { TRANSPARENT_GROUP } from '../../blend/transparent/table.ts'
import { MATRIX_VALUES } from '../../../../math/src/batch/strides.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { GpuSelection } from '../../gpu/core/selection.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'

/** The rounds, and the rows of each of the two sources a round brings. */
const ROUNDS = 40
const ROWS = 4

/** What the session's tables by rank hold, and the live part of it — not let go for good —: the
 *  roots, the records, the items, the transparent table's entries. */
function held(rt: WebgpuPagesRuntime) {
  const { selectionRoots: roots } = rt.layout,
    { blendGpu: items, table } = rt.blendState,
    records = rt.setup.allPages
  // An item's entries are its range, aligned on a group (`TransparentTable.itemRanges`).
  let entries = 0
  for (const [rank, item] of (table?.pagedItems ?? []).entries())
    if (!item.left)
      entries += Math.ceil(table!.itemRanges[rank * 2 + 1] / TRANSPARENT_GROUP) * TRANSPARENT_GROUP
  return {
    roots: [roots.length, roots.filter((root) => !root.left).length],
    records: [records.length, records.filter((rec) => !rec.left).length],
    items: [items.length, items.filter((item) => !item.left).length],
    entries: [table?.length ?? 0, entries],
  }
}

/** The park and the mark words each cut made beside was last given, by rank: its swap gives every
 *  root's, a row's follow those it moves; a root it takes in place brings its own. */
type Given = { parks: Map<number, boolean>; marks: Map<number, number> }
const words = new WeakMap<GpuSelection, Given>()

/** The cut `rt` holds ready heard: what it is given from its swap on. */
function hear(rt: WebgpuPagesRuntime) {
  const cut = rt.growth?.ready?.cut
  if (!cut || words.has(cut)) return
  const given: Given = { parks: new Map(), marks: new Map() },
    park = cut.parkWorld.bind(cut),
    mark = cut.markWorld.bind(cut)
  words.set(cut, given)
  cut.parkWorld = (rank, parked) => {
    given.parks.set(rank, parked)
    park(rank, parked)
  }
  cut.markWorld = (rank, word) => {
    given.marks.set(rank, word)
    mark(rank, word)
  }
}

/** Every root of `rt` that stays at its rank in the cut that draws it — its park and its mark,
 *  where that cut was made beside — and in the worlds the host sends. */
function assertRanks(rt: WebgpuPagesRuntime, round: number) {
  const given = rt.run.gpuSelection && words.get(rt.run.gpuSelection)
  if (given) assert.ok(given.parks.size && given.marks.size, `round ${round}: its swap gave them`)
  rt.layout.selectionRoots.forEach((root, rank) => {
    if (root.left) return
    const at = `round ${round}, rank ${rank}`
    if (given?.parks.has(rank)) assert.equal(given.parks.get(rank), !!root.parked, `${at}: park`)
    if (given?.marks.has(rank)) assert.equal(given.marks.get(rank), rootMark(root), `${at}: mark`)
    assert.deepEqual(
      Array.from(rt.layout.worldUpdates.subarray(rank * MATRIX_VALUES, (rank + 1) * MATRIX_VALUES)),
      Array.from(Float32Array.from(root.world.elements)),
      `${at}: world`,
    )
  })
}

/** Images drawn, each cut made beside heard, until `done` holds. */
const drawnUntil = (rt: WebgpuPagesRuntime, done: () => boolean) =>
  imagesUntil(rt, done, 40, () => (hear(rt), () => hear(rt)))

test('sources joined and let go round after round hold the tables a rank names within twice the live ones', async () => {
  const { rt } = await emptySession()
  const drawn = primitive(7, 'held')
  const peak = { roots: 0, records: 0, items: 0, entries: 0 }
  let last: DrawSource[] = []
  for (let round = 1; round <= ROUNDS; round++) {
    const sources = [rowSource(surfaceOf(), ROWS), rowSource(surfaceOf(0.5), ROWS)]
    for (const source of sources)
      assert.equal(await addWebgpuPlacements(rt, source, drawn), undefined, 'joined')
    const live = () => rt.layout.selectionRoots.filter((root) => !root.left).length
    await drawnUntil(rt, () => live() === ROWS * (sources.length + last.length) && still(rt))
    for (const key of Object.keys(peak) as (keyof typeof peak)[])
      peak[key] = Math.max(peak[key], held(rt)[key][1])
    for (const source of last) {
      source.rows!.live.fill(0)
      releaseWebgpuPlacements(rt, source)
    }
    last = sources
    await drawnUntil(rt, () => still(rt) && !growthInFlight(rt.growth) && !compactionDue(rt))
    const now = held(rt)
    for (const key of ['roots', 'records', 'items'] as const)
      assert.ok(now[key][0] <= 2 * peak[key] + 64, `round ${round}: ${key} ${now[key]}`)
    const entries = 2 * peak.entries + 64 * TRANSPARENT_GROUP
    assert.ok(now.entries[0] <= entries, `round ${round}: entries ${now.entries}`)
    assertRanks(rt, round)
  }
  assert.ok(words.has(rt.run.gpuSelection!), 'a cut made beside draws')
})
