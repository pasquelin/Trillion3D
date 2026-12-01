// A run-time field that lands places the placements of its own tree, never reading every root and
// placement again (`placeEnded`, #1606): the table it leaves is the one a whole read of the roots
// leaves — the same placements, in the same order, with the same records and the same regions
// named —, on generated worlds of several trees of many placements each, their fields landing in
// any order, a few at a time, roots moving, hiding and parking between the landings. Where roots
// move in the very image a field lands, the placements are the same, each with the same numbers:
// a whole read finds a moved placement by the world it last took, so it takes it out and adds it
// again at the end, where a poll — every other image's — moves it in place. Its work follows the
// placements of the tree that landed, not the world's.
// Mutants, each red: in `objectTracker.ts`, `s/if (!awaited.read) return false/if (!awaited.read || true) return false/`
// (every landing reads the roots as a whole: the count of roots read); `s/endedRanks.subarray(0, endedCount).sort()/void 0/` (the order);
// `s/if (roots\[held.ranks\[k\]\] !== held.roots\[k\]) return false/void 0/` (roots traded between ranks);
// `s/ranks !== lastRanks/false/` (a root added at the count a compaction left); `s/ended?.read(version)//` (the trees a whole
// read placed held on).
import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import type { RayTracingTree } from '../../../../sdk-core/src/lighting/rayTracingTree.ts'
import type { AtlasState } from './atlasState.ts'
import { createObjectTracker, type EndedFields, type TrackedRoot } from './objectTracker.ts'
import { field, IDENTITY, type Root } from './objectTracker.fixture.ts'

/** Numbers from `seed`, the same each run. */
function numbers(seed: number) {
  let state = seed >>> 0
  return () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0
    return state / 2 ** 32
  }
}

/** An atlas that numbers each field the first time it is referenced, as the scene's does. */
function countingAtlas() {
  const ids = new Map<MeshField, number>()
  return {
    reference: (placed: MeshField) => {
      if (!ids.has(placed)) ids.set(placed, ids.size)
      return ids.get(placed)!
    },
    release: () => undefined,
  } as unknown as AtlasState
}

/** The builds of the run-time fields as the session's are told: a field built for a tree at a time,
 *  the version moving, the trees ended since a version handed once to the one reader. */
function builds() {
  const built = new Map<RayTracingTree, MeshField>()
  const closed: RayTracingTree[] = []
  let closedFrom = 0,
    version = 0,
    asked = 0
  const ended: EndedFields = {
    get version() {
      return version
    },
    endedSince(since) {
      if (!(since >= closedFrom && since <= version)) return undefined
      const trees = closed.slice(since - closedFrom)
      closed.length = 0
      closedFrom = version
      return trees
    },
    readTo(read) {
      const gone = Math.min(read - closedFrom, closed.length)
      if (!(gone > 0)) return
      closed.splice(0, gone)
      closedFrom += gone
    },
  }
  return {
    ended,
    runtime: (root: TrackedRoot) => (asked++, root.rayTracing && built.get(root.rayTracing)),
    land(tree: RayTracingTree, placed: MeshField | undefined) {
      if (placed) built.set(tree, placed)
      version++
      closed.push(tree)
    },
    get asked() {
      return asked
    },
    /** The trees ended the fields still hold for the reader. */
    get held() {
      return closed.length
    },
    /** The log let go, as past what the fields hold. */
    lose() {
      closed.length = 0
      closedFrom = version + 1
    },
  }
}

type World = ReturnType<typeof world>

/** A world of `trees` trees of `each` placements, interleaved, some at the same world as another of
 *  their tree, some retired, some too large to keep, and compiled roots among them; one field a tree,
 *  some failing. */
function world(seed: number, trees: number, each: number) {
  const random = numbers(seed)
  const kinds = Array.from({ length: trees }, (_, k) => ({ id: k }) as unknown as RayTracingTree)
  const fields = kinds.map(
    (_, k) => (k % 7 === 6 ? undefined : { ...field, mesh: -1 - k }) as MeshField | undefined,
  )
  const roots: Root[] = []
  // Two roots placing a tree at one world are one placement: a poll moves it with the first, the
  // second left unplaced till a whole read — a gap of the poll's own, said in #1606, which no move
  // here opens.
  const twins = new Set<Root>()
  const at = (x: number, z: number, scale = 1) => {
    const elements = new Float64Array(IDENTITY)
    for (const k of [0, 5, 10]) elements[k] = scale
    elements[12] = x
    elements[14] = z
    return { elements }
  }
  for (let k = 0; k < trees * each; k++) {
    const tree = kinds[Math.floor(random() * trees)]
    const x = Math.round(random() * 1000),
      z = Math.round(random() * 1000)
    const scale = random() < 0.03 ? 1e6 : 1
    roots.push({ runtime: true, rayTracing: tree, world: at(x, z, scale), worldAt: 0 })
    if (random() < 0.08) {
      twins.add(roots[roots.length - 1])
      roots.push({ runtime: true, rayTracing: tree, world: at(x, z, scale), worldAt: 0 })
      twins.add(roots[roots.length - 1])
    }
    if (random() < 0.04)
      roots.push({ runtime: true, rayTracing: tree, retired: true, world: at(x, z), worldAt: 0 })
    if (random() < 0.1) roots.push({ mesh: 0, world: at(x + 0.5, z), worldAt: 0 })
  }
  return { random, kinds, fields, roots, twins }
}

/** What a placement is in a table: its root, by rank in `roots`, and every number its records take. */
const tableOf = (tracker: ReturnType<typeof createObjectTracker>, roots: readonly TrackedRoot[]) =>
  tracker.objects.map((entry) => ({
    root: roots.indexOf(entry.root),
    ...{ rank: entry.rank, instance: entry.instance, mesh: entry.field.mesh, asset: entry.asset },
    ...{ version: entry.version, visible: entry.visible, parked: entry.parked },
    ...{ moving: entry.moving, mark: entry.mark, drawDistance: entry.drawDistance },
    box: Array.from(entry.box),
    world: Array.from(entry.world),
  }))

/** Two trackers over `w`: `placed`, told the builds that end, and `whole`, which reads the roots
 *  again as a whole at each one, as the scene did — its epoch the builds' version. */
function pair(w: World) {
  const told = builds()
  const fields = new Map([[0, [field]]])
  const placed = createObjectTracker(fields, countingAtlas(), told.runtime, told.ended)
  const whole = createObjectTracker(fields, countingAtlas(), told.runtime)
  let revision = 0
  const moving = (rank: number) => rank % 5 === 0
  const sync = (moved: boolean) => {
    if (moved) revision++
    placed.sync(w.roots, moving, 0, 1e5, revision)
    whole.sync(w.roots, moving, told.ended.version, 1e5, revision)
  }
  const same = (step: string) => {
    assert.deepEqual(tableOf(placed, w.roots), tableOf(whole, w.roots), `${step}: the placements`)
    assert.deepEqual(placed.takeModified(), whole.takeModified(), `${step}: the regions named`)
    const written = new Set(whole.takeUpload())
    for (const at of placed.takeUpload())
      assert.ok(written.has(at), `${step}: record ${at} written where the whole read writes it`)
  }
  return { told, placed, whole, sync, same }
}

/** Moves, hides or parks a few roots, their worlds' numbers moved as the engine moves them. */
function stir(w: World) {
  for (let k = 0; k < 6; k++) {
    const root = w.roots[Math.floor(w.random() * w.roots.length)]
    const pick = w.random()
    if (pick < 0.6 && !w.twins.has(root)) {
      ;(root.world.elements as Float64Array)[12] += 3
      root.worldAt = (root.worldAt ?? 0) + 1
    } else if (pick < 0.8) root.hidden = !root.hidden
    else root.parked = !root.parked
  }
}

for (const seed of [1, 2, 3, 4]) {
  test(`fields landing in any order leave the table a whole read leaves (world ${seed})`, () => {
    const w = world(seed, 24, 30)
    const { told, sync, same } = pair(w)
    sync(false)
    same('opened')
    const order = w.kinds.map((tree, k) => ({ tree, k, at: w.random() }))
    order.sort((a, b) => a.at - b.at)
    for (let next = 0; next < order.length;) {
      // One to three builds end between two images; some images move roots too, some only land.
      const many = 1 + Math.floor(w.random() * 3)
      for (const { tree, k } of order.slice(next, next + many)) told.land(tree, w.fields[k])
      next += many
      sync(false)
      same(`after ${next} landed`)
      if (w.random() < 0.5) {
        stir(w)
        sync(true)
        same(`moved after ${next} landed`)
      }
    }
    assert.ok(w.roots.length > 700, 'a world of many placements')
  })
}

/** The placements of a table, ordered by their roots and fields: what they are, wherever they lie. */
const placementsOf = (
  tracker: ReturnType<typeof createObjectTracker>,
  roots: readonly TrackedRoot[],
) =>
  tableOf(tracker, roots)
    .map(({ asset: _asset, ...placement }) => placement)
    .sort((a, b) => a.rank - b.rank || a.mesh - b.mesh)

test('fields landing as roots move in the same image leave the placements a whole read leaves', () => {
  for (const seed of [5, 6]) {
    const w = world(seed, 24, 30)
    const { told, placed, whole, sync } = pair(w)
    sync(false)
    w.kinds.forEach((tree, k) => {
      told.land(tree, w.fields[k])
      stir(w)
      sync(true)
      assert.deepEqual(placementsOf(placed, w.roots), placementsOf(whole, w.roots), `${k} landed`)
    })
  }
})

test('a field that lands reads the placements of its tree alone, not the world', () => {
  const w = world(7, 50, 40)
  const { told, placed, sync } = pair(w)
  sync(false)
  const tree = w.kinds[3]
  const ofTree = w.roots.filter((root) => root.rayTracing === tree && !root.retired).length
  assert.ok(ofTree > 10 && w.roots.length > 2000, `${ofTree} of ${w.roots.length} roots`)
  let moved = 0
  const counted = (rank: number) => (moved++, rank % 5 === 0)
  const before = told.asked
  told.land(tree, w.fields[3])
  placed.sync(w.roots, counted, 0, 1e5, 0)
  assert.equal(told.asked - before, ofTree, 'its roots asked their field, no other root')
  assert.ok(moved <= ofTree, `${moved} placements taken, its own at most`)
  assert.ok(
    placed.objects.some((entry) => entry.field.mesh === -4),
    'its placements added',
  )
})

test('roots traded between ranks since the whole read, or the builds no longer held, reads the roots as a whole', () => {
  for (const change of ['replaced', 'lost'] as const) {
    const w = world(11, 6, 10)
    const { told, sync, same } = pair(w)
    sync(false)
    // Two roots awaiting their fields trade ranks in the same list, as a compaction that left its
    // count may: the one of the tree that lands now stands where no root of it was read.
    const rank = w.roots.findIndex((root) => root.rayTracing === w.kinds[2] && !root.retired)
    const other = w.roots.findIndex((root) => root.rayTracing === w.kinds[4] && !root.retired)
    if (change === 'replaced') [w.roots[rank], w.roots[other]] = [w.roots[other], w.roots[rank]]
    told.land(w.kinds[1], w.fields[1])
    told.land(w.kinds[2], w.fields[2])
    if (change === 'lost') told.lose()
    sync(false)
    same(change)
  }
})

test('roots retired, compacted away and added at the same count while their trees await leave the placements a whole read leaves', () => {
  // A compaction keeps the list and, roots added after it, its count: only the layout's `ranksEpoch`
  // says its ranks name other roots. A root added so, of a tree read awaiting or already built, is
  // placed as a whole read places it — no poll finds it, no placement being its.
  for (const seed of [12, 13, 14, 15]) {
    const w = world(seed, 12, 20)
    const told = builds()
    const fields = new Map([[0, [field]]])
    const placed = createObjectTracker(fields, countingAtlas(), told.runtime, told.ended)
    const whole = createObjectTracker(fields, countingAtlas(), told.runtime)
    const moving = (rank: number) => rank % 5 === 0
    let ranksEpoch = 0,
      reads = 0,
      revision = 0
    const sync = (step: string) => {
      placed.sync(w.roots, moving, 0, 1e5, revision, undefined, ranksEpoch)
      whole.sync(w.roots, moving, ++reads, 1e5, revision)
      assert.deepEqual(placementsOf(placed, w.roots), placementsOf(whole, w.roots), step)
    }
    sync('opened')
    const order = w.kinds.map((tree, k) => ({ tree, k, at: w.random() }))
    order.sort((a, b) => a.at - b.at)
    for (let next = 0; next < order.length;) {
      // A few roots retired, most among the last ranks, where retiring and compacting shifts none.
      for (let k = 1 + Math.floor(w.random() * 3); k > 0; k--) {
        const rank =
          w.random() < 0.8
            ? w.roots.length - 1 - Math.floor(w.random() * 3)
            : Math.floor(w.random() * w.roots.length)
        w.roots[rank].retired = true
      }
      revision++
      sync(`retired after ${next} landed`)
      // Compacted in place, then as many roots added, of any tree, awaited or built.
      const count = w.roots.length
      let kept = 0
      for (const root of w.roots) if (!root.retired) w.roots[kept++] = root
      w.roots.length = kept
      while (w.roots.length < count) {
        const elements = new Float64Array(IDENTITY)
        elements[12] = Math.round(w.random() * 1000)
        elements[14] = Math.round(w.random() * 1000)
        const tree = w.kinds[Math.floor(w.random() * w.kinds.length)]
        w.roots.push({ runtime: true, rayTracing: tree, world: { elements }, worldAt: 0 })
      }
      ranksEpoch++
      revision++
      const many = 1 + Math.floor(w.random() * 2)
      for (const { tree, k } of order.slice(next, next + many)) told.land(tree, w.fields[k])
      next += many
      sync(`compacted and added as ${next} landed`)
    }
  }
})

test('a whole read lets go of the trees whose builds ended up to the version it read', () => {
  // The ended trees are held for the reader till it takes them; a whole read places their fields as
  // it finds them, so holding them on keeps meshes no reader will take — the roots read as a whole
  // till the next landing, or never again.
  const w = world(16, 6, 10)
  const told = builds()
  const placed = createObjectTracker(
    new Map([[0, [field]]]),
    countingAtlas(),
    told.runtime,
    told.ended,
  )
  placed.sync(w.roots, () => false, 0, 1e5, 0)
  told.land(w.kinds[0], w.fields[0])
  told.land(w.kinds[1], w.fields[1])
  // The scene changed shape at the image they landed: read as a whole.
  placed.sync(w.roots, () => false, 1, 1e5, 0)
  assert.equal(told.held, 0, 'the trees placed by the whole read let go')
  assert.ok(
    placed.objects.some((entry) => entry.field.mesh === -1),
    'their placements added by the whole read',
  )
  told.land(w.kinds[2], w.fields[2])
  placed.sync(w.roots, () => false, 1, 1e5, 0)
  assert.ok(
    placed.objects.some((entry) => entry.field.mesh === -3),
    'the next landing placed from the version the whole read held',
  )
  assert.equal(told.held, 0)
})
