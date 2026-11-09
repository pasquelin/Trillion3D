import test, { afterEach } from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { SURFACE_CACHE_RULES } from '../../../../sdk-core/src/contracts/surfaceCacheOptions.ts'
import { createSurfaceCache } from '../../../../sdk-core/src/lighting/surfaceCache/state.ts'
import type { MeshCards } from '../../../../sdk-core/src/lighting/meshCardsFile.ts'
import { createCardPlacements, type CardRoot } from './placements.ts'
import { worldMoved } from '../../geometry/selection/rootWorld.ts'
import { rootWritten } from '../../geometry/selection/rootsRevision.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { object } from '../../../../sdk-core/src/world/object/index.ts'
import { geometry } from '../../../../sdk-core/src/world/geometry/index.ts'
import { markCasting, nodeCasting } from '../../visibility/shader/castingMark.ts'

/** The placements each test made: each stops hearing the surfaces' writes once its test ends. */
const made: ReturnType<typeof createCardPlacements>[] = []
const placementsOf = (cards: readonly MeshCards[]) => {
  const placements = createCardPlacements(cards)
  made.push(placements)
  return placements
}
afterEach(() => {
  for (const placements of made.splice(0)) placements.dispose()
})

const identity = (x = 0) => [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, x, 0, 0, 1]
/** A box of two metres a side, shared by every placement of a primitive. */
const BOX = Float64Array.of(-1, -1, -1, 1, 1, 1)
const root = (x: number, runtime: boolean): CardRoot => ({
  world: { elements: identity(x) },
  mesh: 0,
  runtime,
  localBox: BOX,
  worn: { surface: { version: 0, transparent: false, emissive: [0, 0, 0] } },
})
const sync = (roots: CardRoot[], runtimeCards: boolean) => {
  const cache = createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, {}))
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
  const cache = createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, {}))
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
    const cache = createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, {}))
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
  const cache = createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, {}))
  const placements = placementsOf([cards])
  const glass = wearing(true)
  placements.sync(cache, [glass], 0, () => 1, false, 0)
  assert.equal([...cache.placements.values()][0]!.opaqueOrMasked, false)
  placements.sync(cache, [glass, wearing(false)], 1, () => 1, false, 0)
  assert.equal([...cache.placements.values()][0]!.opaqueOrMasked, true)
})

test('a setting turned off takes the cards back, and on gives them again', () => {
  const cache = createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, {}))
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
  const cache = createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, {}))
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

test('a sync where no root, surface, channel or tracing moved walks no placement, and one that did reads them', () => {
  const cache = createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, {}))
  const placements = placementsOf([])
  const shown: CardRoot & { hidden?: boolean } = root(0, true)
  const roots = [shown]
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 1)
  // Written past its home: no number moved, so the sync takes nothing of it.
  shown.hidden = true
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 1, 'nothing moved: no placement was walked')
  rootWritten()
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 0, 'the roots moved: the hidden one is taken back')
})

test('a surface written through its home makes the next sync walk the placements, and that one alone', () => {
  const cache = createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, {}))
  const placements = placementsOf([])
  const surface = { version: 0, transparent: false, emissive: [0, 0, 0] }
  const worn: CardRoot & { hidden?: boolean } = { ...root(0, true), worn: { surface } }
  const roots = [worn]
  placements.sync(cache, roots, 0, () => 1, true, 0)
  // A flag written past its home is seen only by a walk: the surface's write is what asks for one.
  worn.hidden = true
  surfaceWritten(surface as unknown as PageSurface)
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 0)
  worn.hidden = false
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 0, 'the write was heard once: no walk since')
})

test('lighting channels are read again when their count moves, and only then', () => {
  const cache = createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, {}))
  const placements = placementsOf([])
  const roots = [root(0, true)]
  placements.sync(cache, roots, 0, () => 1, true, 0)
  placements.sync(cache, roots, 0, () => 2, true, 0)
  assert.equal([...cache.placements.values()][0]!.lightingChannels, 1, 'the same count: not read')
  placements.sync(cache, roots, 0, () => 2, true, 1)
  assert.equal([...cache.placements.values()][0]!.lightingChannels, 2)
})

test('an object that gives no indirect light keeps no cards, and takes them back once it gives it again', () => {
  const cache = createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, {}))
  const placements = placementsOf([])
  const node = object.mesh(geometry.box(1, 1, 1))
  node.affectIndirectLighting = false
  const dark: CardRoot & { mark?: number } = { ...root(0, true), mark: nodeCasting(node) }
  const roots = [dark, root(5, true)]
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 1, 'the other object alone')
  node.affectIndirectLighting = true
  markCasting(dark, nodeCasting(node), 0)
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 2, 'its mark written: its cards come')
  node.affectIndirectLighting = false
  markCasting(dark, nodeCasting(node), 0)
  placements.sync(cache, roots, 0, () => 1, true, 0)
  assert.equal(cache.placements.size, 1, 'and go')
})
