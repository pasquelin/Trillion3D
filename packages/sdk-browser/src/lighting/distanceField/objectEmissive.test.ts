// A placement whose root wears a surface that gives light is flagged emissive in its record (#1572): the clipmaps (`cullWgsl.ts`)
// and the meshes' trace (`../rays/meshTrace/cullWgsl.ts`) keep an emitter whatever its size. The flag was never set: a lamp under
// the size the culls keep was in neither field, and no ray of the bounce through the scene met it.
import test from 'node:test'
import assert from 'node:assert/strict'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import { OBJECT_FLAGS } from './layout.ts'
import { createLitSurfaces } from './litSurfaces.ts'
import { createMeshFieldScene, type MeshFieldFrame } from './meshFieldScene.ts'
import { globalPipelinesOf } from './globalPipelines.ts'
import { emitsOf, type TrackedObject, type TrackedRoot } from './objectTable.ts'
import { field, rootAt, tracked } from './objectTracker.fixture.ts'
import { WORLD_FIELD_RULES } from '../../../../sdk-core/src/contracts/worldFieldOptions.ts'
import type { MeshField } from '../../../../sdk-core/src/lighting/distanceFieldFile.ts'
import { resolveSettings } from '../../../../sdk-core/src/contracts/settingRules.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'

const surfaceOf = (...emissive: number[]) => ({ emissive, version: 0, transparent: false })

/** A tracked placement that wears `surface`, polled by `sync`, and whether its record is flagged emissive. */
function wearing(surface?: ReturnType<typeof surfaceOf>) {
  const { tracker, root, roots, flags } = tracked()
  const sync = () => tracker.sync(roots, () => false, 0, 1e9)
  root.worn = surface && { surface }
  sync()
  return { tracker, sync, flagged: () => (flags() & OBJECT_FLAGS.emissive) !== 0 }
}

/** One placement of two primitives, one held till its programs land, the other a lit `bulb`: whether it `emits` by what it did. */
function heldBeside() {
  const [waiting, bulb] = [surfaceOf(0, 0, 0), surfaceOf(0, 0, 60)]
  const rootsOf: TrackedRoot[] = [waiting, bulb].map((surface) => ({
    ...rootAt(0),
    worn: { surface },
  }))
  const shared = { root: rootsOf[0], others: [1] }
  const held = (surface: object) => surface === waiting
  const emits = (before: boolean) => emitsOf({ held }, { ...shared, emits: before }, rootsOf)
  return { rootsOf, shared, bulb, emits }
}

test('a placement whose root wears a surface that gives light is flagged emissive; a dark one, or one that wears none, is not', () => {
  assert.equal(wearing(surfaceOf(0, 0, 60)).flagged(), true, 'a lamp')
  assert.equal(wearing(surfaceOf(0, 0, 0)).flagged(), false, 'a dark surface')
  assert.equal(wearing().flagged(), false, 'no surface worn')
})

test('a lamp switched on or off where it stands has its record written again and its box named to the caches, one that stays lit neither', () => {
  const surface = surfaceOf(0, 0, 0)
  const { tracker, sync, flagged } = wearing(surface)
  tracker.takeUpload()
  tracker.takeModified()
  const write = (...emissive: number[]) => {
    surface.emissive = emissive
    sync()
    return {
      written: tracker.takeUpload(),
      named: tracker.takeModified()[0].length,
      lit: flagged(),
    }
  }
  assert.deepEqual(write(0, 0, 0), { written: [], named: 0, lit: false }, 'dark still')
  assert.deepEqual(write(0, 0, 60), { written: [0], named: 6, lit: true }, 'switched on')
  assert.deepEqual(write(0, 0, 30), { written: [], named: 0, lit: true }, 'another colour')
  assert.deepEqual(write(0, 0, 0), { written: [0], named: 6, lit: false }, 'switched off')
})

test('a mesh one of whose primitives gives light is flagged emissive, whichever of them its placement follows', () => {
  const { tracker, root, roots, flags } = tracked()
  const bulb = surfaceOf(0, 0, 0)
  // Two primitives of one mesh at one world: one placement.
  roots.push({ ...root, worn: { surface: bulb } })
  const sync = () => tracker.sync(roots, () => false, 1, 1e9)
  sync()
  assert.equal(tracker.objects.length, 1)
  assert.equal(flags() & OBJECT_FLAGS.emissive, 0, 'both dark')
  bulb.emissive = [0, 0, 60]
  sync()
  assert.equal(flags() & OBJECT_FLAGS.emissive, OBJECT_FLAGS.emissive, 'the bulb switched on')
})

test('a mesh is flagged emissive by the primitive the image shows lit, while another waits for its programs', () => {
  const { rootsOf, shared, bulb, emits } = heldBeside()
  assert.equal(emits(false), true, 'the bulb lit, the other held')
  bulb.emissive = [0, 0, 0]
  assert.equal(emits(false), false, 'dark, the other held: as it was')
  assert.equal(emits(true), true, 'as it was')
  rootsOf.reverse()
  shared.root = rootsOf[0]
  bulb.emissive = [0, 0, 60]
  assert.equal(emits(false), true, 'whichever of them its placement follows')
})

test('the surfaces written tell once where one began or stopped giving light, and nothing while only its colour moves', () => {
  const surface = surfaceOf(0, 0, 0)
  const lights = createLitSurfaces()
  const write = (...emissive: number[]) => {
    surface.emissive = emissive
    surfaceWritten(surface as unknown as PageSurface)
    return lights.changed()
  }
  assert.equal(lights.changed(), false, 'nothing written')
  assert.equal(write(0, 0, 60), true, 'first written: what it was is not known')
  assert.equal(lights.changed(), false, 'told once')
  assert.equal(write(0, 0, 30), false, 'another colour')
  assert.equal(write(0, 0, 0), true, 'switched off')
  assert.equal(write(0, 0, 0), false, 'dark still')
  assert.equal(write(0, 0, 60), true, 'switched on')
  lights.dispose()
  assert.equal(write(0, 0, 0), false, 'disposed: it hears no write')
})

test('a lamp switched on while no root is written is flagged at the next image, one switched off once the image shows it so', (t) => {
  const { device } = fakeDevice()
  // Its bytes never land: the placement alone is looked at.
  const cells = {
    indirectionSize: [1, 1, 1],
    volumeToVirtualUvScale: [1, 1, 1],
    volumeToVirtualUvAdd: [0, 0, 0],
  }
  const mips = [
    { ...cells, read: () => new Promise(() => undefined) },
  ] as unknown as MeshField['mips']
  const layout = globalPipelinesOf(device).layouts.scene
  const meshes = createMeshFieldScene(device, [{ ...field, mips }], layout)
  t.after(() => meshes.dispose())
  const surface = surfaceOf(0, 0, 0)
  const frame = {
    roots: [{ ...rootAt(0), worn: { surface } }],
    moving: () => false,
    epoch: 0,
    revision: 1,
    origin: [0, 0, 0],
    gate: { resourcesChanged: () => undefined },
    held: () => held,
  } as unknown as MeshFieldFrame
  let held = false
  const image = () => {
    meshes.update(device.createCommandEncoder(), frame, resolveSettings(WORLD_FIELD_RULES, {}))
    return (meshes.placements[0] as TrackedObject).emits
  }
  assert.equal(image(), false, 'dark')
  surface.emissive = [0, 0, 60]
  surfaceWritten(surface as unknown as PageSurface)
  assert.equal(image(), true, 'lit, at the same revision of the roots')
  // Switched off, its record held until its programs land: the image shows it lit, whatever polls it.
  held = true
  surface.emissive = [0, 0, 0]
  surfaceWritten(surface as unknown as PageSurface)
  assert.equal(image(), true, 'held: lit still')
  Object.assign(frame, { revision: 2 })
  assert.equal(image(), true, 'polled while held: lit still')
  held = false
  assert.equal(image(), false, 'shown as written: dark')
})
