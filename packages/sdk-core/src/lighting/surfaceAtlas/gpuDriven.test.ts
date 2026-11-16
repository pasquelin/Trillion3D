// The update of the scene decided by the GPU (`gpuDriven.ts`): the record of a placement, the lists applied under the CPU's limits, and the setting off by default.
import test from 'node:test'
import assert from 'node:assert/strict'
import { SURFACE_ATLAS_RULES } from '../../contracts/surfaceAtlasOptions.ts'
import { resolveSettingsInto, type SettingValues } from '../../contracts/settingRules.ts'
import { imprintLimits } from './imprintResolution.ts'
import type { MeshImprints } from './imprintTypes.ts'
import { applySceneOps, GROUP_WORDS, NO_MESH_IMPRINTS_WORD, writeGroupWords } from './gpuDriven.ts'
import { followEyes } from './eyeTravel.ts'
import { GROUP_FLAGS, writeRow } from './placementTable.ts'
import { createSurfaceAtlas, type Placement, type SurfaceAtlas } from './state.ts'
import { updateSurfaceAtlas } from './update.ts'

const defaults = {} as SettingValues<typeof SURFACE_ATLAS_RULES>
resolveSettingsInto(SURFACE_ATLAS_RULES, {}, defaults)

const placement = (id: number, meshImprints = -1): Placement => ({
  id,
  order: id,
  world: new Float64Array(16),
  mesh: {
    imprints: [],
    min: [0, 0, 0],
    max: [0, 0, 0],
    mostlyTwoSided: false,
  } as unknown as MeshImprints,
  shareId: -1,
  emissive: true,
  opaqueOrMasked: false,
  lightGroups: 1,
  bounds: new Float64Array([-10, 0, 20, 30, 0, 60]),
  extentMax: 20,
  visible: false,
  validMeshImprints: true,
  meshImprints,
})

const view = {
  origins: [[0, 0, 0]] as [number, number, number][],
  orthographic: false,
  reach: 100000,
  addTranslucent: true,
}
const limits = imprintLimits(defaults, false, view.reach)

/** Puts `placement` in `cache`, its row written, as the cache's own placements are. */
function place(cache: SurfaceAtlas, placement: Placement) {
  cache.placements.set(placement.id, placement)
  writeRow(cache.culling.table, placement)
}

/** Applies `ops` at the image whose eyes are those of `view`, read by the odometer first as an image does. */
function apply(cache: SurfaceAtlas, ops: Parameters<typeof applySceneOps>[1]) {
  followEyes(cache.travel, view.origins, limits, view.addTranslucent)
  applySceneOps(cache, ops, view, limits)
}

const bits = (value: number) => new Uint32Array(Float32Array.of(value).buffer)[0]!

test('the GPU update is off by default, as the reference', () => {
  assert.equal(defaults.surfaceAtlasGpuDrivenUpdate, false)
})

test('a placement is a record of the centre and half sides of its box, its mesh imprints and its flags; a removed one is zeros', () => {
  const u32 = new Uint32Array(2 * GROUP_WORDS)
  const f32 = new Float32Array(u32.buffer)
  writeGroupWords(f32, u32, GROUP_WORDS, placement(1))
  assert.deepEqual(Array.from(f32.slice(GROUP_WORDS, GROUP_WORDS + 3)), [10, 0, 40])
  assert.deepEqual(Array.from(f32.slice(GROUP_WORDS + 4, GROUP_WORDS + 7)), [20, 0, 20])
  assert.equal(u32[GROUP_WORDS + 3], NO_MESH_IMPRINTS_WORD)
  assert.equal(
    u32[GROUP_WORDS + 7],
    GROUP_FLAGS.placed | GROUP_FLAGS.validMeshImprints | GROUP_FLAGS.emissive,
  )
  writeGroupWords(f32, u32, GROUP_WORDS, undefined)
  assert.ok(u32.slice(GROUP_WORDS).every((word) => word === 0))
  // A flat box is still a placement: the flag says so, not the extent.
  writeGroupWords(f32, u32, 0, placement(0, 5))
  assert.equal(u32[3], 5)
  assert.ok((u32[7]! & GROUP_FLAGS.placed) !== 0)
})

test('the lists read back are applied: the adds that still want imprints are counted with their ids, the others skipped', () => {
  const cache = createSurfaceAtlas({ ...defaults, surfaceAtlasGpuDrivenUpdate: true })
  place(cache, placement(0))
  place(cache, { ...placement(1), validMeshImprints: false })
  // Three adds: the placement 0, the placement 1 (cannot have imprints), the placement 7 (gone).
  const add = new Uint32Array([3, 0, 0, 0, bits(25), 1, bits(4), 7, bits(1)])
  const remove = new Uint32Array([1, 0])
  apply(cache, { add, remove })
  assert.equal(cache.stats.meshImprintsToAdd, 1)
  assert.deepEqual(Array.from(cache.stats.addOps.slice(0, 2)), [1, 0])
  assert.deepEqual(Array.from(cache.stats.removeOps.slice(0, 2)), [1, 0])
})

test('with the setting on the update applies the lists and leaves the CPU test alone', () => {
  const settings = { ...defaults, surfaceAtlasGpuDrivenUpdate: true }
  const cache = createSurfaceAtlas(settings)
  place(cache, { ...placement(0), opaqueOrMasked: true })
  const view = {
    origins: [[0, 0, 0]] as [number, number, number][],
    orthographic: false,
    reach: 100000,
  }
  updateSurfaceAtlas(cache, settings, view)
  assert.equal(cache.stats.meshImprintsToAdd, 0)
  updateSurfaceAtlas(cache, settings, {
    ...view,
    sceneOps: { add: new Uint32Array([1, 0, 0, bits(9)]), remove: new Uint32Array([0]) },
  })
  assert.equal(cache.stats.meshImprintsToAdd, 1)
})

test('a remove of a placement that wants its imprints again is skipped', () => {
  const cache = createSurfaceAtlas({ ...defaults, surfaceAtlasGpuDrivenUpdate: true })
  const near = { ...placement(0, 3), visible: true, opaqueOrMasked: true }
  place(cache, near)
  apply(cache, { add: new Uint32Array([0]), remove: new Uint32Array([1, 0]) })
  assert.equal(near.meshImprints, 3)
  assert.equal(near.visible, true)
})

test('the counts of the lists stay in the debug table between two lists', () => {
  const settings = { ...defaults, surfaceAtlasGpuDrivenUpdate: true }
  const cache = createSurfaceAtlas(settings)
  place(cache, placement(0))
  apply(cache, { add: new Uint32Array([1, 0, 0, bits(9)]), remove: new Uint32Array([0]) })
  updateSurfaceAtlas(cache, settings, view)
  assert.equal(cache.stats.addOps[0], 1)
})
