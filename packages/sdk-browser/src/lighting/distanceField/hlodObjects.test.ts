// The HLOD cells' fields are placed by stand-ins for their actors' roots: each at its root's
// world, one for each instance of the chain, held only while the cut draws the cell's actor.

import test from 'node:test'
import assert from 'node:assert/strict'
import { setFlagsFromString } from 'node:v8'
import { runInNewContext } from 'node:vm'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { createAtlasState } from './atlasState.ts'
import { createHlodObjects, movingOf, type HlodDraws } from './hlodObjects.ts'
import { OBJECT_FLAGS as F, STAND_IN_OBJECT } from './layout.ts'
import { createPlacementRows } from '../../placement/rows/rows.ts'
import { createObjectTracker, type TrackedRoot } from './objectTracker.ts'
import { IDENTITY_MATRIX4 } from '../../../../math/src/matrix/matrix4.ts'

const box = { min: [-1, -1, -1], max: [1, 1, 1], mostlyTwoSided: false }
// A compiled mesh's field and the fields of two HLOD cells; cell 0 shares its number with mesh 0.
const meshField = { ...box, mesh: 0, hlodCell: false } as unknown as MeshField
const cellField = { ...box, mesh: 0, hlodCell: true } as unknown as MeshField
const farCell = { ...box, mesh: 3, hlodCell: true } as unknown as MeshField
const fields = [meshField, cellField, farCell]

type Root = { -readonly [K in keyof TrackedRoot]: TrackedRoot[K] }
const at = (x: number) => ({
  elements: Float64Array.from(IDENTITY_MATRIX4, (v, k) => (k === 12 ? x : v)),
})
const rootAt = (x: number, extra: Partial<Root> = {}): Root => ({ world: at(x), ...extra })
const rows = createPlacementRows(2)
// An actor's host root carries no mark of its own: the packing adds the world's bit.
const actorOf = (cell: number, x = 0, index = 0): Root =>
  rootAt(x, { hlod: { cell, layer: 1 }, placement: { rows, index } })

/** The actors drawing now, as `instance:cell`, and the world cells that say so. */
function drawing(...actors: [instance: number, cell: number][]) {
  const drawn = new Set(actors.map(([instance, cell]) => `${instance}:${cell}`))
  const cut = { draws: (instance, cell) => drawn.has(`${instance}:${cell}`) } satisfies HlodDraws
  return { drawn, cut }
}

function scene(roots: readonly Root[], world: HlodDraws | undefined) {
  const hlod = createHlodObjects(fields)
  const atlas = createAtlasState()
  const tracker = createObjectTracker(new Map([[0, [meshField]]]), atlas)
  const sync = () => {
    const joined = hlod.join(roots, world)
    tracker.sync(joined, () => false, 0, 1e9)
    return joined
  }
  sync()
  return { hlod, tracker, sync, atlas }
}

test('an actor’s root places the field of its HLOD cell while the cut draws it, apart from the mesh of the same number', () => {
  const { cut } = drawing([0, 0], [0, 3])
  const roots = [rootAt(0, { mesh: 0 }), actorOf(0, 50), actorOf(3, 60), actorOf(8, 70)]
  const { tracker, atlas } = scene(roots, cut)
  // The mesh’s placement, then the two cells’ at their actors’ places; cell 8 has no field.
  assert.equal(tracker.objects.length, 3)
  assert.deepEqual(
    tracker.objects.map((entry) => entry.field),
    [meshField, cellField, farCell],
  )
  assert.equal(new Set(tracker.objects.map((entry) => entry.asset)).size, 3, 'an asset each')
  assert.equal(atlas.assets.length, 3)
  assert.deepEqual(
    tracker.objects.map((entry) => entry.world[12]),
    [0, 50, 60],
  )
  // The shells cast.
  assert.equal(tracker.sourceOf(1).flags & F.castShadow, F.castShadow)
  assert.equal(tracker.sourceOf(1).flags & F.visible, F.visible)
  // Named by its own id — the world's first instance, the first cell —, never by the world's root, which every stand-in shares.
  assert.equal(tracker.sourceOf(1).instance, STAND_IN_OBJECT | 0, 'its own id')
  assert.equal(tracker.sourceOf(2).instance, STAND_IN_OBJECT | 1, 'the next cell’s')
})

test('an actor the cut does not draw holds no placement nor room in the atlas, and comes and goes as the cut draws it', () => {
  const { cut, drawn } = drawing([0, 3])
  const { tracker, sync, atlas } = scene([actorOf(0), actorOf(3)], cut)
  assert.deepEqual(
    tracker.objects.map((entry) => entry.field),
    [farCell],
    'cell 0 shows its own',
  )
  tracker.takeUpload()
  tracker.takeModified()
  // Cell 0 turns to its actor, cell 3 to its own: one placement made, one let go.
  drawn.clear()
  drawn.add('0:0')
  sync()
  assert.deepEqual(
    tracker.objects.map((entry) => entry.field),
    [cellField],
  )
  assert.deepEqual([...atlas.removed], [0], 'cell 3’s asset is freed at the next step')
  assert.deepEqual(tracker.takeUpload(), [0])
  const [stillBoxes, movingBoxes] = tracker.takeModified()
  assert.equal(stillBoxes.length + movingBoxes.length, 12, 'both boxes, six numbers each')
  // Nothing changed: nothing written.
  sync()
  assert.deepEqual(tracker.takeUpload(), [])
  // Every actor let go: no placement.
  drawn.clear()
  sync()
  assert.equal(tracker.objects.length, 0)
})

test('a stand-in follows its root’s world, and each instance of the chain places its own', () => {
  const { cut } = drawing([0, 0], [1, 0])
  const first = actorOf(0, 10)
  const roots = [first, actorOf(0, 10, 1), actorOf(3, 10), actorOf(3, 10, 1)]
  const { tracker, sync, hlod } = scene(roots, cut)
  // Two instances at one place, told apart: one placement each, the second’s cell 3 not drawn.
  assert.equal(tracker.objects.length, 2)
  assert.equal(hlod.count, 2)
  tracker.takeUpload()
  // The first instance moves: its placement follows, the second’s stays.
  first.world = at(70)
  first.worldAt = 1
  sync()
  assert.deepEqual(
    tracker.objects.map((entry) => entry.world[12]),
    [70, 10],
  )
  assert.deepEqual(tracker.takeUpload(), [0])
})

test('a hidden or parked root hides the stand-ins it stands for, and shows them when it is shown again', () => {
  const { cut } = drawing([0, 0])
  const root = actorOf(0)
  const { tracker, sync } = scene([root], cut)
  const shown = () => tracker.sourceOf(0).flags & F.visible
  assert.equal(shown(), F.visible)
  for (const key of ['hidden', 'parked'] as const) {
    root[key] = true
    sync()
    assert.equal(shown(), 0, key)
    root[key] = false
    sync()
    assert.equal(shown(), F.visible, `${key} undone`)
  }
})

test('the stand-ins are made again only when the roots, the world cells or the actors drawn change', () => {
  const { cut, drawn } = drawing([0, 0])
  const roots = [actorOf(0), actorOf(3)]
  const hlod = createHlodObjects(fields)
  const joined = hlod.join(roots, cut)
  assert.equal(joined.length, 3)
  assert.equal(hlod.join(roots, cut), joined, 'the same list while nothing changed')
  drawn.add('0:3')
  const more = hlod.join(roots, cut)
  assert.notEqual(more, joined, 'an actor drawn more')
  assert.equal(more.length, 4)
  assert.equal(more[2].field, cellField)
  roots.push(rootAt(5, { mesh: 0 }))
  const grown = hlod.join(roots, cut)
  assert.notEqual(grown, more)
  assert.equal(grown.length, 5)
  assert.equal(grown[0], roots[0])
  // The same list, as long, naming other roots at its ranks: a compaction of the ranks moved the
  // roots' index.
  const renamed = hlod.join(roots, cut, 1)
  assert.notEqual(renamed, grown, 'the ranks naming other roots')
  assert.equal(hlod.join(roots, cut, 1), renamed)
  roots[0] = actorOf(0)
  assert.notEqual(hlod.join(roots, cut), grown, 'an actor’s root replaced')
  // No world cells, no HLOD cell’s field, no actor’s root, no actor drawn: the cut’s roots as they are.
  assert.equal(hlod.join(roots, undefined), roots)
  assert.equal(createHlodObjects([meshField]).join(roots, cut), roots)
  const bare = [rootAt(0, { mesh: 0 })]
  assert.equal(hlod.join(bare, cut), bare)
  drawn.clear()
  assert.equal(hlod.join(roots, cut), roots)
})

test('an image where no actor’s draw moved asks no actor and reads no root', () => {
  const { cut, drawn } = drawing([0, 0])
  let asked = 0,
    read = 0
  const counted = {
    drawRevision: 0,
    draws: (instance: number, cell: number) => (asked++, cut.draws(instance, cell)),
  }
  const roots = new Proxy([actorOf(0), actorOf(3), rootAt(5, { mesh: 0 })], {
    get: (list, key, self) => {
      if (typeof key === 'string' && /^\d+$/.test(key)) read++
      return Reflect.get(list, key, self)
    },
  })
  const hlod = createHlodObjects(fields)
  const joined = hlod.join(roots, counted)
  assert.ok(asked > 0 && read > 0, 'the first image reads them')
  asked = read = 0
  for (let image = 0; image < 10; image++) assert.equal(hlod.join(roots, counted), joined)
  assert.deepEqual([asked, read], [0, 0])
  drawn.add('0:3')
  counted.drawRevision++
  assert.equal(hlod.join(roots, counted).length, joined.length + 1, 'an actor drawn more')
  assert.ok(asked > 0)
})

test('a stand-in keeps its own id whichever actors join before it, and each instance numbers its cells apart', () => {
  const { cut } = drawing([0, 0], [0, 3], [1, 0], [1, 3])
  const hlod = createHlodObjects(fields)
  const ids = (roots: readonly Root[]) =>
    hlod.join(roots, cut).flatMap(({ standIn }) => (standIn === undefined ? [] : [standIn]))
  const late = actorOf(3)
  assert.deepEqual(ids([late]), [1], 'the one actor whose records are in')
  assert.deepEqual(ids([actorOf(0), late]), [0, 1], 'another joined before it')
  assert.deepEqual(ids([late, actorOf(3, 0, 1), actorOf(0, 0, 1)]), [1, 3, 2])
})

test('a stand-in moves as the root it stands for', () => {
  const { cut } = drawing([0, 0], [0, 3])
  const roots = [rootAt(0, { mesh: 0 }), actorOf(0), actorOf(3)]
  const joined = createHlodObjects(fields).join(roots, cut)
  const moving = (rank: number) => rank === 2
  assert.equal(movingOf(roots, roots, moving), moving, 'no stand-in: the cut’s own')
  const joinedMoving = movingOf(roots, joined, moving)
  assert.deepEqual(
    joined.map((_, rank) => joinedMoving(rank)),
    [false, false, true, false, true],
    'the mesh, the two actors’ roots, then their cells’ stand-ins',
  )
})

test('a list of stand-ins keeps one moving function while the list and its answer stand', () => {
  const { cut } = drawing([0, 0], [0, 3])
  const roots = [rootAt(0, { mesh: 0 }), actorOf(0), actorOf(3)]
  const joined = createHlodObjects(fields).join(roots, cut)
  const moving = () => true
  const held = createHlodObjects(fields).movingOf
  const first = held(roots, joined, moving)
  assert.equal(held(roots, joined, moving), first)
  const other = [...joined]
  const second = held(roots, other, moving)
  assert.notEqual(second, first, 'another list')
  assert.notEqual(
    held(roots, other, () => false),
    second,
    'another answer',
  )
})

test('the cells’ fields set while the scene draws stand in as those it was made with', () => {
  const roots = [actorOf(3)],
    { cut } = drawing([0, 3])
  const joined = createHlodObjects([meshField])
  assert.equal(joined.join(roots, cut), roots)
  joined.setFields(fields)
  const list = joined.join(roots, cut)
  assert.deepEqual(
    list.map(({ field }) => field),
    createHlodObjects(fields)
      .join(roots, cut)
      .map(({ field }) => field),
  )
  assert.equal(joined.join(roots, cut), list, 'one list while nothing moves')
  joined.setFields([meshField])
  assert.equal(joined.join(roots, cut), roots)
})

test('cells whose fields leave hold neither the roots nor the world DAG they stood in for', async () => {
  setFlagsFromString('--expose-gc')
  const collect = runInNewContext('gc') as () => void
  const joined = createHlodObjects(fields)
  const gone = (() => {
    const root = actorOf(3),
      { cut } = drawing([0, 3])
    joined.join([root], cut)
    joined.setFields([meshField])
    return [new WeakRef(root), new WeakRef(cut)]
  })()
  // A weak reference made in this turn holds its object until the turn ends.
  await new Promise(setImmediate)
  collect()
  assert.deepEqual(
    gone.map((held) => held.deref()),
    [undefined, undefined],
  )
  assert.equal(joined.count, 0)
})
