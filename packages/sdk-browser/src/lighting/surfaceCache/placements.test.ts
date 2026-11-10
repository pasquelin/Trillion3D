import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import type { MeshCards } from '../../../../sdk-core/src/lighting/meshCardsFile.ts'
import type { CardRoot } from './placements.ts'
import { cacheOf, disposeMade, identity, placementsOf, root } from './placements.fixture.ts'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'

afterEach(disposeMade)

const sync = (roots: CardRoot[], runtimeCards: boolean) => {
  const cache = cacheOf()
  const placements = placementsOf([])
  placements.sync(cache, roots, 0, () => 1, runtimeCards, 0)
  return { cache, placements }
}

test('the placements of a run-time primitive share the six cards made from its box', () => {
  const { cache } = sync([root(0, true), root(5, true)], true)
  assert.equal(cache.placements.size, 2)
  const [a, b] = [...cache.placements.values()]
  assert.equal(a.mesh, b.mesh)
  assert.equal(a.mesh.cards.length, 6)
  assert.equal(a.mesh.mostlyTwoSided, true)
  assert.ok(a.mesh.mesh < 0, 'a number no compiled mesh has')
})

test('two primitives cut at run time have cards of their own, though both name mesh 0', () => {
  const other = { ...root(0, true), localBox: Float64Array.of(-2, -2, -2, 2, 2, 2) }
  const { cache } = sync([root(0, true), other], true)
  const meshes = [...cache.placements.values()].map((placement) => placement.mesh.mesh)
  assert.equal(new Set(meshes).size, 2)
})

test('the setting runtimeMeshCards off leaves a run-time primitive no cards', () => {
  assert.equal(sync([root(0, true)], false).cache.placements.size, 0)
})

test('a compiled root with no cards gets none from its box', () => {
  assert.equal(sync([root(0, false)], true).cache.placements.size, 0)
})

test('the primitives of a mesh are one placement, and a capture draws them all', () => {
  const cards = {
    mesh: 7,
    hlodCell: false,
    mostlyTwoSided: false,
    min: [-1, -1, -1],
    max: [1, 1, 1],
    cards: [
      {
        origin: [0, 0, 0],
        extent: [1, 1, 0.1],
        axisX: [1, 0, 0],
        axisY: [0, 1, 0],
        axisZ: [0, 0, 1],
        direction: 5,
      },
    ],
  } satisfies MeshCards
  const primitive = (): CardRoot => ({ ...root(0, false), mesh: 7 })
  const other = { ...root(9, false), mesh: 8 }
  const roots = [primitive(), other, primitive()]
  const cache = cacheOf()
  const placements = placementsOf([cards])
  placements.sync(cache, roots, 0, () => 1, false, 0)
  assert.equal(cache.placements.size, 1)
  const [id] = cache.placements.keys()
  assert.deepEqual(placements.ranksOf(id!, roots), [0, 2])
  assert.deepEqual(placements.ranksOf(id! + 1, roots), [])
})

test('a placement follows the surfaces of all its primitives', () => {
  const cards = {
    mesh: 7,
    hlodCell: false,
    mostlyTwoSided: false,
    min: [-1, -1, -1],
    max: [1, 1, 1],
    cards: [],
  } satisfies MeshCards
  const glass = { version: 0, transparent: true, emissive: [0, 0, 0] }
  const lamp = { ...glass, transparent: false, emissive: [1, 1, 1] }
  const wearing = (surface: typeof glass): CardRoot => ({
    ...root(0, false),
    mesh: 7,
    worn: { surface },
  })
  /** What the placement of a mesh whose primitives wear `surfaces` is told. */
  const told = (...surfaces: (typeof glass)[]) => {
    const cache = cacheOf()
    placementsOf([cards]).sync(cache, surfaces.map(wearing), 0, () => 1, false, 0)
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
  const cards = {
    mesh: 7,
    hlodCell: false,
    mostlyTwoSided: false,
    min: [-1, -1, -1],
    max: [1, 1, 1],
    cards: [],
  } satisfies MeshCards
  const [a, b] = [0, 1].map(() => ({ version: 0, transparent: false, emissive: [0, 0, 0] }))
  const wearing = (
    x: number,
    surface?: typeof a,
    hidden = false,
  ): CardRoot & { hidden?: boolean } => ({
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
  placementsOf([cards]).sync(cache, roots, 0, () => 1, false, 0)
  const shares = [...cache.placements.values()].map((placement) => placement.shareId)
  assert.deepEqual(shares, [0, 0, 1, 2, -1])
})

test('a primitive that joins a placement later changes what it is told', () => {
  const cards = {
    mesh: 7,
    hlodCell: false,
    mostlyTwoSided: false,
    min: [-1, -1, -1],
    max: [1, 1, 1],
    cards: [],
  } satisfies MeshCards
  const wearing = (transparent: boolean): CardRoot => ({
    ...root(0, false),
    mesh: 7,
    worn: { surface: { version: 0, transparent, emissive: [0, 0, 0] } },
  })
  const cache = cacheOf()
  const placements = placementsOf([cards])
  const glass = wearing(true)
  placements.sync(cache, [glass], 0, () => 1, false, 0)
  assert.equal([...cache.placements.values()][0]!.opaqueOrMasked, false)
  placements.sync(cache, [glass, wearing(false)], 1, () => 1, false, 0)
  assert.equal([...cache.placements.values()][0]!.opaqueOrMasked, true)
})

test('a setting turned off takes the cards back, and on gives them again', () => {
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
  const world = { elements: identity() }
  const moved: CardRoot & { worldAt?: number } = { ...root(0, true), world }
  const roots: CardRoot[] = [moved]
  placements.sync(cache, roots, 0, () => 1, true, 0)
  const [id] = cache.placements.keys()
  const { version } = placements
  world.elements = identity(3)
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
