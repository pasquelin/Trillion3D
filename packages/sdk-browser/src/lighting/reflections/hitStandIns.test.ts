// A field's hit on a merged HLOD cell finds that cell's imprints (#1342): every stand-in of the world's cells named one
// root in the field's records, which all their placements answered to, so the table told it no placement and every such hit took the
// light a surface no imprint lights is taken to give — far towers and buildings flat and pale, in the reflections and the scene view.
// Each stand-in now names its own id, which the rows streaming before it in the roots' list never move.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { shaderRun } from '../../materials/texture/shaderRun.fixture.ts'
import { WORD_LIGHT_FORMAT } from '../../gpu/core/lightAtlasFormat.ts'
import { surfaceHitImprintsWgsl } from '../surfaceAtlas/hitWgsl.ts'
import { createHlodObjects } from '../distanceField/hlodObjects.ts'
import { atlas, field, rootAt } from '../distanceField/objectTracker.fixture.ts'
import { createObjectTracker, type TrackedRoot } from '../distanceField/objectTracker.ts'
import { REFLECTION_HIT_BINDINGS } from './trace/traceBindings.ts'
import { createInstanceWords } from './hitInstances.ts'
import { createPlacementRows } from '../../placement/rows/rows.ts'

const rows = createPlacementRows(2)
/** The root of the actor of HLOD cell `cell` in instance `index` of the chain, at `x`. */
function actorAt(x: number, cell: number, index = 0) {
  const root = rootAt(x)
  root.hlod = { cell, layer: 1 }
  root.placement = { rows, index }
  delete root.mesh
  return root
}

/** The placement a hit on the object of the grid named `instance` reads, by the shipped `scHitPlacement` over the table `words`. */
function placementOf(
  words: Uint32Array,
  instance: number,
  entry: 'scHitPlacement' | 'scHitPose' = 'scHitPlacement',
) {
  const run = shaderRun<Record<typeof entry, (instance: number) => number>>(
    wgslModule(surfaceHitImprintsWgsl(REFLECTION_HIT_BINDINGS, WORD_LIGHT_FORMAT)),
    [entry],
    { hitInstances: [...words] },
  )
  return run[entry](instance) >>> 0
}

/** The table of the cache's `placements`, each its number and its root, over the roots `joined` of the field's scene. */
function wordsOf(placements: ReadonlyMap<number, TrackedRoot>, joined: readonly TrackedRoot[]) {
  const ranks = new Map(joined.map((root, rank) => [root, rank] as const))
  return createInstanceWords()(
    placements.keys(),
    (id) => [placements.get(id)!],
    (root) => ranks.get(root),
    joined,
  )
}

/** The instance the records of `root` name in `tracker`. */
const instanceIn = (tracker: ReturnType<typeof createObjectTracker>, root: TrackedRoot) =>
  tracker.objects.find((entry) => entry.root === root)!.instance

// Mutant: a stand-in's records name the root it stands for (`standsFor`), as they did.
test('a field’s hit on each merged HLOD cell finds that cell’s placement, and rows streamed before them move none of their records', () => {
  const cells = [7, 8].map((mesh) => ({ ...field, mesh, hlodCell: true }) as unknown as MeshField)
  const roots = [rootAt(0), rootAt(100), actorAt(200, 7), actorAt(200, 8)]
  const hlod = createHlodObjects([field, ...cells])
  const world = { draws: () => true }
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas)
  const sync = (list: readonly TrackedRoot[]) => {
    const joined = hlod.join(list, world)
    tracker.sync(joined, () => false, 0, 1e9)
    return joined
  }
  const joined = sync(roots)
  const standIns = joined.filter((root) => root.standsFor !== undefined)
  assert.equal(standIns.length, 2)
  // The cache's placements: 10 and 11 the two cells', 4 the first root's.
  const placements = new Map<number, TrackedRoot>([
    [10, standIns[0]!],
    [11, standIns[1]!],
    [4, roots[0]!],
  ])
  const words = wordsOf(placements, joined)
  const instanceOf = (root: TrackedRoot) => instanceIn(tracker, root)
  assert.deepEqual(
    standIns.map((root) => placementOf(words, instanceOf(root))),
    [10, 11],
    'each cell its own imprints',
  )
  assert.equal(placementOf(words, instanceOf(roots[0]!)), 4, 'a root of the cut its own')
  assert.deepEqual(
    [...standIns, roots[0]!].map((root) => placementOf(words, instanceOf(root), 'scHitPose')),
    [2, 3, 0],
    'the poses a hit moves by: the actor’s root for its stand-in, a root of the cut its own',
  )
  // Rows stream in before the stand-ins: their ranks move, their records do not.
  const before = standIns.map(instanceOf)
  const streamed = sync([...roots, rootAt(300), rootAt(400)])
  const after = streamed.filter((root) => root.standsFor !== undefined)
  assert.deepEqual(
    after.map((root) => streamed.indexOf(root)),
    [6, 7],
    'their ranks moved',
  )
  assert.deepEqual(after.map(instanceOf), before, 'their instances did not')
})

// Mutant: an id that another cell or another world instance shares (`instance * cells.length + cell` off by one, the cell's index read for
// another's, or the instance left out): a hit on one merged cell reads another's imprints — the wrong buildings in a reflection.
test('with several world instances of several cells, every stand-in names its own id, and a hit on each finds its own cell’s placement', () => {
  const cells = [7, 8, 9].map(
    (mesh) => ({ ...field, mesh, hlodCell: true }) as unknown as MeshField,
  )
  const roots = [
    rootAt(0),
    ...[7, 8, 9].map((cell) => actorAt(100, cell)),
    rootAt(200),
    ...[7, 8, 9].map((cell) => actorAt(300, cell, 1)),
  ]
  const hlod = createHlodObjects([field, ...cells])
  const tracker = createObjectTracker(new Map([[0, [field]]]), atlas)
  const joined = hlod.join(roots, { draws: () => true })
  tracker.sync(joined, () => false, 0, 1e9)
  const standIns = joined.filter((root) => root.standsFor !== undefined)
  assert.equal(standIns.length, 6, 'two instances of three cells')
  assert.deepEqual(
    standIns.map((root) => root.standIn),
    [0, 1, 2, 3, 4, 5],
    'one id each, the instance’s cells in order',
  )
  assert.deepEqual(
    standIns.map((root) => {
      const own = root as unknown as { standsFor: number; field: MeshField }
      return [own.standsFor, own.field.mesh]
    }),
    [
      [1, 7],
      [2, 8],
      [3, 9],
      [5, 7],
      [6, 8],
      [7, 9],
    ],
    'the id: the first instance’s cells, then the second’s, each by its actor’s root',
  )
  // The cache's placements: one of its own for each stand-in, 20 + its order.
  const placements = new Map(standIns.map((root, k) => [20 + k, root] as const))
  const words = wordsOf(placements, joined)
  const instanceOf = (root: TrackedRoot) => instanceIn(tracker, root)
  assert.deepEqual(
    standIns.map((root) => placementOf(words, instanceOf(root))),
    [20, 21, 22, 23, 24, 25],
    'each cell of each instance its own imprints',
  )
})
