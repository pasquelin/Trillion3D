// Five hundred steps of a world drawn from a fixed seed, each one write of what the primed draw's
// far-field set reads: by the engine's own writers — the five of a row's source (`own` through
// `seatOn`, `park` through `unseat`, a model's `draw` and `forget`, a streamed cell's `seatRow`), a
// row's flag, a node's flag, a table grown, a page list let go, a pose moved —, or replayed as a
// session's join and compaction write the roots (`joinRoots`, `compactSession`, which a session
// alone drives: `primeFarFieldSession.test.ts`); the set read after each step the walk of every
// root's (`oracle`). A step plays a write only where it writes something; each sort is played, and
// counted.
import test from 'node:test'
import assert from 'node:assert/strict'
import { seatFarField, writePlacementRow, type PlacementRows } from '../../placement/rows/rows.ts'
import { seatOn, unseat } from '../../session/world/seats.ts'
import { seatRow } from '../../geometry/partition/placements.ts'
import { sizeRows } from '../../geometry/partition/rows.ts'
import { leaveCatalogue } from '../prepare/catalogueGrowth.ts'
import { growRowRoots } from '../../placement/growth/growth.ts'
import { compactList, renumberingOf } from '../../placement/ranks/rankMap.ts'
import { pagesOf, rootOf, sameNodes } from './primeFarField.fixture.ts'
import {
  PLACED_RANK,
  readAgainst,
  rootsOf,
  rowRoot,
  tablesOf,
  worldOf,
  type World,
} from './primeFarFieldWriters.fixture.ts'

/** One of `list`, drawn from the world's seed. */
const pickOf = <T>(world: World, list: readonly T[]) =>
  list[Math.floor(world.random() * list.length)]
/** A row of `rows`, drawn from the world's seed. */
const rowOf = (world: World, rows: PlacementRows) => Math.floor(world.random() * rows.capacity)

/** A table grows to this many rows at most. */
const MOST_ROWS = 64
/** A pose a moved row takes. */
const pose = new Float64Array(16)

/** The roots that read `from` read `to`, and one per new row joins the cut (`growRowRoots`). */
function joinGrown(world: World, from: PlacementRows, to: PlacementRows) {
  const roots = rootsOf(world)
  for (const root of growRowRoots(roots, from, to)) roots.push(root)
  return true
}

/** Each sort of write: true where it wrote, false where the world held nothing for it to write. */
const STEPS: Record<string, (world: World) => boolean> = {
  // A mesh seated, or taking hidden rows of another batch as it moves: never one it is drawn from
  // or moves to, whose seat it holds.
  own: (world) => {
    const { state } = world,
      mesh = pickOf(world, world.meshes),
      batch = pickOf(world, world.batches)
    if (!batch.free.length || state.seats.get(mesh)?.batch === batch) return false
    if (state.next.get(mesh)?.some((seat) => seat.batch === batch)) return false
    seatOn(state, mesh, batch)
    return true
  },
  park: (world) => {
    const seated = Array.from(world.state.seats.keys())
    if (!seated.length) return false
    unseat(world.state, pickOf(world, seated))
    return true
  },
  draw: (world) => {
    const { model } = world,
      row = rowOf(world, model.rows),
      object = pickOf(world, world.meshes)
    if (model.rows.sources![row] === object) return false
    model.draw(row, object)
    return true
  },
  forget: (world) => {
    const { model } = world,
      from = rowOf(world, model.rows),
      to = Math.min(model.rows.capacity, from + 1 + Math.floor(world.random() * 3)),
      held = model.rows.sources!.slice(from, to)
    if (held.every((drawn) => drawn === world.meshes[1])) return false
    model.forget(from, to)
    return true
  },
  seatRow: (world) => {
    const rows = world.link.placements!,
      row = rowOf(world, rows),
      drawn = world.random() < 0.7 ? pickOf(world, world.meshes) : null
    if ((rows.sources![row] ?? null) === drawn) return false
    seatRow(world.placed, row, -1, drawn ? [drawn] : undefined)
    return true
  },
  rowFlag: (world) => {
    const rows = pickOf(world, tablesOf(world)),
      row = rowOf(world, rows)
    seatFarField(rows, row, rows.farField?.[row] !== 1)
    return true
  },
  objectFlag: (world) => {
    const mesh = pickOf(world, world.meshes)
    mesh.farField = !mesh.farField
    return true
  },
  // A root joining, replayed as the cut's join pushes it (`joinRoots`).
  joined: (world) => {
    const rows = pickOf(world, tablesOf(world)),
      roots = rootsOf(world)
    if (world.random() < 0.5) roots.push(rootOf(pagesOf(pickOf(world, world.meshes))))
    else roots.push(rowRoot(rows, rowOf(world, rows), pagesOf()))
    return true
  },
  // Replayed as a compaction packs out the roots let go (`compactSession`), and one more.
  compacted: (world) => {
    const roots = rootsOf(world),
      more = Math.floor(world.random() * roots.length)
    if (!roots.length) return false
    const kept = renumberingOf(roots.length, (old) => !roots[old].left && old !== more)
    compactList(roots, kept)
    world.rt.layout.ranksEpoch++
    return true
  },
  grown: (world) => {
    const { model, link, placed } = world,
      by = 1 + Math.floor(world.random() * 4)
    if (world.random() < 0.5) {
      const from = model.rows
      if (from.capacity + by > MOST_ROWS) return false
      model.rows = model.grown(from.capacity + by)
      return joinGrown(world, from, model.rows)
    }
    const from = link.placements!
    if (from.capacity + by > MOST_ROWS) return false
    sizeRows(new Map([[PLACED_RANK, placed]]), new Map([[PLACED_RANK, from.capacity + by]]))
    return joinGrown(world, from, link.placements!)
  },
  // As a generation let go for good leaves the catalogue (`letGoForGood`).
  left: (world) => {
    const root = pickOf(world, rootsOf(world))
    if (!root || root.left || root.pages.every((page) => page.left)) return false
    root.left = true
    leaveCatalogue(world.rt, root.pages)
    return true
  },
  posed: (world) => {
    const rows = pickOf(world, tablesOf(world)),
      row = rowOf(world, rows),
      mesh = pickOf(world, world.meshes)
    pose[12] = world.random()
    writePlacementRow(rows, row, pose, rows.live[row] === 1, rows.casting[row])
    mesh.position.x += 1
    mesh.matrixWorldNeedsUpdate = true
    world.rt.run.gate.revisions.scene++
    return true
  },
}

test('five hundred seeded writes, a join and a compaction replayed, read the walk’s set', () => {
  const world = worldOf(2026),
    names = Object.keys(STEPS),
    played: Record<string, number> = Object.fromEntries(names.map((name) => [name, 0]))
  let last = readAgainst(world, 'the first image'),
    changed = 0
  for (let step = 0; step < 500; step++) {
    let name = pickOf(world, names)
    while (!STEPS[name](world)) name = pickOf(world, names)
    played[name]++
    const at = `step ${step} (${name})`,
      read = readAgainst(world, at, last)
    assert.ok(sameNodes(rootsOf(world)), `${at}: the nodes the roots draw`)
    if (read.want !== last.want) changed++
    last = read
  }
  console.log(`TRY sorts played ${JSON.stringify(played)}; the set changed at ${changed} steps`)
  for (const name of names) assert.ok(played[name] > 0, `${name}: played ${played[name]} times`)
  assert.ok(changed > 0, 'the set changed')
})
