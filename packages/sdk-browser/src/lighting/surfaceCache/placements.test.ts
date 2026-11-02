import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { SURFACE_CACHE_RULES } from '../../../../sdk-core/src/contracts/surfaceCacheOptions.ts'
import { createSurfaceCache } from '../../../../sdk-core/src/lighting/surfaceCache/state.ts'
import type { MeshCards } from '../../../../sdk-core/src/lighting/meshCardsFile.ts'
import { createCardPlacements, type CardRoot } from './placements.ts'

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
  const placements = createCardPlacements([])
  placements.sync(cache, roots, 0, () => 1, runtimeCards)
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
  const placements = createCardPlacements([cards])
  placements.sync(cache, roots, 0, () => 1, false)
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
  const lamp = { version: 0, transparent: false, emissive: [1, 1, 1] }
  const wearing = (surface: typeof glass): CardRoot => ({
    ...root(0, false),
    mesh: 7,
    worn: { surface },
  })
  const roots = [wearing(glass), wearing(lamp)]
  const cache = createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, {}))
  const placements = createCardPlacements([cards])
  placements.sync(cache, roots, 0, () => 1, false)
  const [held] = cache.placements.values()
  assert.equal(held!.opaqueOrMasked, true)
  assert.equal(held!.emissive, true)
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
  const placements = createCardPlacements([cards])
  const glass = wearing(true)
  placements.sync(cache, [glass], 0, () => 1, false)
  assert.equal([...cache.placements.values()][0]!.opaqueOrMasked, false)
  placements.sync(cache, [glass, wearing(false)], 1, () => 1, false)
  assert.equal([...cache.placements.values()][0]!.opaqueOrMasked, true)
})

test('a setting turned off takes the cards back, and on gives them again', () => {
  const cache = createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, {}))
  const placements = createCardPlacements([])
  const roots = [root(0, true)]
  placements.sync(cache, roots, 0, () => 1, true)
  assert.equal(cache.placements.size, 1)
  placements.sync(cache, roots, 0, () => 1, false)
  assert.equal(cache.placements.size, 0)
  placements.sync(cache, roots, 0, () => 1, true)
  assert.equal(cache.placements.size, 1)
})

test('a placement that moves keeps its number and the version; one that comes moves the version', () => {
  const cache = createSurfaceCache(resolveSettings(SURFACE_CACHE_RULES, {}))
  const placements = createCardPlacements([])
  const world = { elements: identity() }
  const moved: CardRoot & { worldAt?: number } = { ...root(0, true), world }
  const roots: CardRoot[] = [moved]
  placements.sync(cache, roots, 0, () => 1, true)
  const [id] = cache.placements.keys()
  const { version } = placements
  world.elements = identity(3)
  moved.worldAt = 1
  placements.sync(cache, roots, 0, () => 1, true)
  assert.equal(placements.version, version, 'a move changes no placement held')
  assert.equal(cache.placements.get(id)?.world[12], 3)
  placements.sync(cache, roots, 1, () => 1, true)
  assert.deepEqual([...cache.placements.keys()], [id], 'read as a whole, it is the same one')
  const later = placements.version
  placements.sync(cache, [moved, root(5, true)], 1, () => 1, true)
  assert.ok(placements.version > later)
  assert.equal(cache.placements.size, 2)
})
