import { translationList } from '../../../../math/src/matrix/matrix4.fixture.ts'
import '../../materials/graph/compilerHeld.fixture.ts'
import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import type { MeshImprints } from '../../../../sdk-core/src/lighting/meshImprintsFile.ts'
import type { ImprintRoot } from './placements.ts'
import { createGrownImprints, type GrownRoot } from './grownImprints.ts'
import { MESH_SEVEN, cacheOf, disposeMade, placementsOf, root } from './placements.fixture.ts'
import { rootWritten } from '../../geometry/selection/rootsRevision.ts'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'

afterEach(disposeMade)

const sync = (roots: ImprintRoot[], runtimeImprints: boolean) => {
  const cache = cacheOf()
  const placements = placementsOf([])
  placements.sync(cache, roots, 0, () => 1, runtimeImprints, 0)
  return { cache, placements }
}

test('the placements of a run-time primitive share the six imprints made from its box', () => {
  const { cache } = sync([root(0, true), root(5, true)], true)
  assert.equal(cache.placements.size, 2)
  const [a, b] = [...cache.placements.values()]
  assert.equal(a.mesh, b.mesh)
  assert.equal(a.mesh.imprints.length, 6)
  assert.equal(a.mesh.mostlyTwoSided, true)
  assert.ok(a.mesh.mesh < 0, 'a number no compiled mesh has')
})

test('two primitives cut at run time have imprints of their own, though both name mesh 0', () => {
  const other = { ...root(0, true), localBox: Float64Array.of(-2, -2, -2, 2, 2, 2) }
  const { cache } = sync([root(0, true), other], true)
  const meshes = [...cache.placements.values()].map((placement) => placement.mesh.mesh)
  assert.equal(new Set(meshes).size, 2)
})

test('the setting runtimeMeshImprints off leaves a run-time primitive no imprints', () => {
  assert.equal(sync([root(0, true)], false).cache.placements.size, 0)
})

test('a compiled root with no imprints gets none from its box', () => {
  assert.equal(sync([root(0, false)], true).cache.placements.size, 0)
})

test('the primitives of a mesh are one placement, and a capture draws them all', () => {
  const primitive = (): ImprintRoot => ({ ...root(0, false), mesh: 7 })
  const other = { ...root(9, false), mesh: 8 }
  const roots = [primitive(), other, primitive()]
  const cache = cacheOf()
  const placements = placementsOf([MESH_SEVEN])
  placements.sync(cache, roots, 0, () => 1, false, 0)
  assert.equal(cache.placements.size, 1)
  const [id] = cache.placements.keys()
  assert.deepEqual(placements.ranksOf(id!, roots), [0, 2])
  assert.deepEqual(placements.ranksOf(id! + 1, roots), [])
})

test('a placement follows the surfaces of all its primitives', () => {
  const imprints = {
    mesh: 7,
    hlodCell: false,
    mostlyTwoSided: false,
    min: [-1, -1, -1],
    max: [1, 1, 1],
    imprints: [],
  } satisfies MeshImprints
  const glass = { version: 0, transparent: true, emissive: [0, 0, 0] }
  const lamp = { ...glass, transparent: false, emissive: [1, 1, 1] }
  const wearing = (surface: typeof glass): ImprintRoot => ({
    ...root(0, false),
    mesh: 7,
    worn: { surface },
  })
  /** What the placement of a mesh whose primitives wear `surfaces` is told. */
  const told = (...surfaces: (typeof glass)[]) => {
    const cache = cacheOf()
    placementsOf([imprints]).sync(cache, surfaces.map(wearing), 0, () => 1, false, 0)
    return [...cache.placements.values()][0]!
  }
  const held = told(glass, lamp)
  assert.equal(held.opaqueOrMasked, true)
  assert.equal(held.emissive, true)
  // It emits as the bounce hears a light (`surfaceEmitsLight`): a graph that wires an emission does, a map scaled by nothing does not.
  const graph = material.graph('surface')
  graph.output('emissive', graph.constant(1, 0.5, 0))
  assert.equal(told({ ...glass, transparent: false, graph } as typeof glass).emissive, true)
  assert.equal(told({ ...glass, emissiveMap: {} } as typeof glass).emissive, false)
})

test('placements of a mesh whose shown primitives wear the same surfaces, in order, share a number; none for a bare one', () => {
  const imprints = {
    mesh: 7,
    hlodCell: false,
    mostlyTwoSided: false,
    min: [-1, -1, -1],
    max: [1, 1, 1],
    imprints: [],
  } satisfies MeshImprints
  const [a, b] = [0, 1].map(() => ({ version: 0, transparent: false, emissive: [0, 0, 0] }))
  const wearing = (
    x: number,
    surface?: typeof a,
    hidden = false,
  ): ImprintRoot & { hidden?: boolean } => ({
    ...root(x, false),
    mesh: 7,
    worn: surface && { surface },
    hidden,
  })
  const roots = [
    ...[wearing(0, a), wearing(0, b)],
    ...[wearing(5, a), wearing(5, b)],
    ...[wearing(10, b), wearing(10, a)],
    ...[wearing(15, a), wearing(15, b, true)],
    wearing(20),
  ]
  const cache = cacheOf()
  placementsOf([imprints]).sync(cache, roots, 0, () => 1, false, 0)
  const shares = [...cache.placements.values()].map((placement) => placement.shareId)
  assert.deepEqual(shares, [0, 0, 1, 2, -1])
})

test('a primitive that joins a placement later changes what it is told', () => {
  const imprints = {
    mesh: 7,
    hlodCell: false,
    mostlyTwoSided: false,
    min: [-1, -1, -1],
    max: [1, 1, 1],
    imprints: [],
  } satisfies MeshImprints
  const wearing = (transparent: boolean): ImprintRoot => ({
    ...root(0, false),
    mesh: 7,
    worn: { surface: { version: 0, transparent, emissive: [0, 0, 0] } },
  })
  const cache = cacheOf()
  const placements = placementsOf([imprints])
  const glass = wearing(true)
  placements.sync(cache, [glass], 0, () => 1, false, 0)
  assert.equal([...cache.placements.values()][0]!.opaqueOrMasked, false)
  placements.sync(cache, [glass, wearing(false)], 1, () => 1, false, 0)
  assert.equal([...cache.placements.values()][0]!.opaqueOrMasked, true)
})

test('a setting turned off takes the imprints back, and on gives them again', () => {
  const cache = cacheOf()
  const placements = placementsOf([])
  const roots = [root(0, true)]
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 1)
  placements.sync(cache, roots, 0, () => 1, false, 0)
  assert.equal(cache.placements.size, 0)
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 1)
})

test('a placement that moves keeps its number and the version; one that comes moves the version', () => {
  const cache = cacheOf()
  const placements = placementsOf([])
  const world = { elements: translationList() }
  const moved: ImprintRoot & { worldAt?: number } = { ...root(0, true), world }
  const roots: ImprintRoot[] = [moved]
  placements.sync(cache, roots, 0, () => 1, true, 0)
  const [id] = cache.placements.keys()
  const { version } = placements
  world.elements = translationList(3)
  worldMoved(moved)
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(placements.version, version, 'a move changes no placement held')
  assert.equal(cache.placements.get(id)?.world[12], 3)
  placements.sync(cache, roots, 1, () => 1, true, 0)
  assert.deepEqual([...cache.placements.keys()], [id], 'read as a whole, it is the same one')
  const later = placements.version
  placements.sync(cache, [moved, root(5, true)], 1, () => 1, true, 0)
  assert.ok(placements.version > later)
  assert.equal(cache.placements.size, 2)
})

// A page that adds and removes meshes of geometries of their own — a game's shots, an editor's adds
// and deletes —: each one's run-time primitive has imprints of its own, and the list of the surfaces its
// placement was told it wears leaves with it, as does the list a mesh no longer wears: the share
// numbers are held by the lists the placements held wear, where every one met stayed for the session.
test('the share numbers are held for the lists the placements held wear, none for those let go', () => {
  const cache = cacheOf()
  const placements = placementsOf([MESH_SEVEN])
  let epoch = 0
  const sync = (roots: ImprintRoot[]) => placements.sync(cache, roots, ++epoch, () => 1, true, 0)
  /** A root of mesh 7 at the origin, wearing a surface of its own. */
  const compiled = (): ImprintRoot => ({ ...root(0, false), mesh: 7 })
  const kept = compiled()
  sync([kept])
  const before = placements.shareNodes
  assert.equal(before, 2, 'its mesh and the surface it wears')
  for (let k = 0; k < 8; k++) {
    // A primitive cut at run time, its box and the surface it wears its own.
    const own = { ...root(5 + k, true), localBox: Float64Array.of(-1, -1, -1, 1, 1, 1 + k) }
    sync([kept, own])
    assert.equal(cache.placements.size, 2, 'both placed')
    assert.equal(placements.shareNodes, before + 2, 'its imprints and the surface it wears')
    sync([kept])
  }
  assert.equal(placements.shareNodes, before, 'the run-time primitives let go: none of theirs held')
  for (let k = 0; k < 8; k++) sync([compiled()])
  assert.equal(cache.placements.size, 1)
  assert.equal(placements.shareNodes, before, 'one surface after another: the one it wears alone')
})

// The record a tell writes (`TOLD`) keeps nothing it told past the tell: the imprints made from a
// run-time primitive's box are held by that box alone (`fromBounds`), where the last placement told
// held them through it after its root was gone — a root let go for good, in a scene where nothing
// else is told, for good. Mutant: the imprints left in the record after the tell, red.
test('a placement gone, nothing of the placements reaches the imprints its box made', async () => {
  const placements = placementsOf([])
  // In a call of its own: once it returns, the test names nothing of the root gone nor the cache.
  const toldThenGone = () => {
    const cache = cacheOf()
    const gone = { ...root(0, true), localBox: Float64Array.of(-2, -2, -2, 2, 2, 2) },
      hidden: ImprintRoot = { ...root(5, true), parked: true }
    placements.sync(cache, [hidden, gone], 0, () => 1, true, 0)
    const [told] = cache.placements.values()
    assert.ok(told && cache.placements.size === 1, 'the shown one told, the hidden one not')
    const imprints = new WeakRef(told.mesh)
    // Read again without it: the hidden one, which stays, is told nothing.
    placements.sync(cache, [hidden], 1, () => 1, true, 0)
    assert.equal(cache.placements.size, 0, 'its placement gone')
    return imprints
  }
  const imprints = toldThenGone()
  assert.ok(await collectUntil(() => imprints.deref() === undefined), 'its imprints let go')
})

test('imprints set while the scene draws are placed as those it opened with, the others’ left as they stand', () => {
  const eight = { ...MESH_SEVEN, mesh: 8 }
  const roots = [7, 8].map((mesh, k): ImprintRoot => ({ ...root(9 * k, false), mesh }))
  const cache = cacheOf()
  const placements = placementsOf([MESH_SEVEN])
  const synced = () => {
    placements.sync(cache, roots, 0, () => 1, false, 0)
    return [...cache.placements.keys()].map((id) => placements.ranksOf(id, roots))
  }
  assert.deepEqual(synced(), [[0]])
  const [kept] = cache.placements.values()
  placements.setImprints([MESH_SEVEN, eight])
  assert.deepEqual(synced(), [[0], [1]])
  assert.equal([...cache.placements.values()][0], kept, 'its pages stay')
  const { version } = placements
  assert.deepEqual(synced(), [[0], [1]])
  assert.equal(placements.version, version, 'nothing more once placed')
  placements.setImprints([MESH_SEVEN])
  assert.deepEqual(synced(), [[0]])
})

// #1867: a wave carries a tile out of the box it has at rest, where no imprint lit a hit. Mutants, each red: the box at rest kept whatever the
// reach; the imprints made again when the reach falls back; a root that grew never read again.
test('the imprints of a primitive its deformation moves hold the box it reaches, kept as the reach falls back', () => {
  const cache = cacheOf(),
    placements = placementsOf([])
  const waved = { ...root(0, true), deformReach: 0 },
    still = root(5, true),
    roots = [waved, still]
  const boxes = () => {
    placements.sync(cache, roots, 0, () => 1, true, 0)
    return [...cache.placements.values()].map(({ mesh }) => mesh)
  }
  const [rest] = boxes()
  waved.deformReach = 0.5
  rootWritten(0)
  // The poll finds it outgrown, the next read of the roots takes it.
  boxes()
  const [first, second] = boxes().sort((a, b) => a.min[0] - b.min[0])
  assert.deepEqual(
    [first.min, first.max],
    [rest.min.map((v) => v - 0.5), rest.max.map((v) => v + 0.5)],
  )
  assert.equal(second, rest, 'the other placement of the box at rest')
  waved.deformReach = 0.1
  rootWritten(0)
  boxes()
  assert.ok(boxes().includes(first), 'nothing captured again')
  waved.deformReach = Infinity
  rootWritten(0)
  boxes()
  assert.ok(boxes().includes(first), 'an unbounded reach asks for no box')
})

// Imprints made anew are dark until captured and lit. Mutants, each red: steps of a quarter of a doubling from the least reach, 18 changes;
// a body that may deform left in its box at rest until it moves; one that may not given the first step.
test('a deformation that starts little by little makes its imprints anew no more than it must', () => {
  const box = Float64Array.of(-0.5, 0, -0.5, 0.5, 2, 0.5)
  /** The imprints made anew as the reach goes to `most` in 48 images, and the last box's least corner. */
  const changes = (most: number, deformation?: object) => {
    const imprintsOf = createGrownImprints(),
      grown = { localBox: box, deformReach: 0, rayTracing: { deformation } } as GrownRoot & {
        deformReach: number
      }
    let held = imprintsOf(grown),
      anew = 0
    for (let k = 1; k <= 48; k++) {
      grown.deformReach = (most * k) / 48
      const now = imprintsOf(grown)
      if (now !== held) anew++
      held = now
    }
    return [anew, held!.min[1]]
  }
  assert.deepEqual(changes(0.4, {}), [0, -0.5], 'a body that may deform, within the first step')
  assert.deepEqual(changes(0.4), [1, -0.5], 'one the waves alone carry')
  assert.deepEqual(changes(4, {}), [3, -4], 'as far as the box grows')
  assert.deepEqual(changes(0), [0, 0], 'one that deforms by nothing keeps its box at rest')
})
