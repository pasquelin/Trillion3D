// The blades over the undersides of the world's objects (`bladesFrame.ts`): a variety sown over their
// map, the map going with its terrain's grass and with the view, a session's teardown, a page's mesh.
import test from 'node:test'
import assert from 'node:assert/strict'
import { hillsTerrain } from './groundClipmap.fixture.ts'
import { bladesUndersideReadsOf, encodeBlades, releaseBladesOfView } from './bladesFrame.ts'
import { localHeight } from '../../ground.ts'
import { camera, grassOn, nextImage, ready, session } from './bladesFrame.fixture.ts'
import { passSlot } from './bladesCode.ts'
import { destroyAllRetired } from '../../../../gpu/core/frameRetire.ts'
import { installGpuDeviceLedger } from '../../../../gpu/core/deviceLedger.ts'
import { holdDeviceTenure } from '../../../../gpu/core/deviceTenure.ts'
import { material } from '../../../../../../sdk-core/src/world/material/index.ts'
import { Mesh } from '../../../../../../sdk-core/src/world/object/mesh.ts'
import * as geometry from '../../../../../../sdk-core/src/world/geometry/basic.ts'
import { bladeSeedValuesOf } from './bladeLists.ts'
import { ensureUndersideMap, undersideBytes } from './underside.ts'
import { BLADE_UNDERSIDE } from './seedWgsl.ts'
import { slabbedGrass, slabSession } from './bladesFrameKit.fixture.ts'

// The world's objects that clear the blades: read once an image of the world, a variety that
// clears under objects (the default) is sown over the map of their undersides about the eye — its
// seeding told to reject a blade under one, the map bound in place of the map of nothing —; a world
// whose objects clear nothing binds no map and tells no rejection.
test('a variety is sown over the undersides of the objects that clear it, a blade under one rejected', async () => {
  const { rt, device, entry, fake } = await slabSession()
  const values = bladeSeedValuesOf(rt.gpu, entry)
  assert.ok((values.flags & BLADE_UNDERSIDE) !== 0, 'the seeding rejects a blade under an object')
  assert.ok(undersideBytes(rt.gpu) > 0, 'the map is made')
  // The seeding's last group names the map's heights, not the map of nothing's.
  const map = ensureUndersideMap(device, entry.samples, rt.gpu, true)
  const named = fake.bindGroups.flatMap((group) => [...group.entries].map((e) => e.resource))
  assert.ok(named.includes(map.heightsView), 'the map bound')
  // No object: nothing cleared, no map.
  const bare = grassOn()
  const kit = session(bare.store)
  await ready(kit.device)
  encodeBlades(kit.rt, kit.device, kit.device.createCommandEncoder(), camera())
  assert.equal(bladeSeedValuesOf(kit.rt.gpu, bare.entry).flags & BLADE_UNDERSIDE, 0)
  assert.equal(undersideBytes(kit.rt.gpu), 0, 'no map where no object clears')
})

// A terrain's map goes with the last grass that grows on it, and every map with the view.
test("the undersides' map goes with its terrain's grass, and with the view", async () => {
  const { rt, device, store, cam } = await slabSession()
  assert.ok(undersideBytes(rt.gpu) > 0)
  const other = grassOn(hillsTerrain(1.5, 2)).entry
  store.entries.push(other)
  store.revision++
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  const both = undersideBytes(rt.gpu)
  // The first grass ends: its terrain's map goes at the next image.
  store.entries.shift()
  store.revision++
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.ok(undersideBytes(rt.gpu) < both, "the ended terrain's map let go")
  passSlot.releaseView!(rt.gpu)
  assert.equal(undersideBytes(rt.gpu), 0, 'the view released: every map')
})

// A variety that sows nothing — its density 0 — over an object that clears it: its terrain's reads
// of the undersides go with its grass all the same, the terrain's samples not held by the view.
test("a terrain sown nothing lets its undersides' reads go with its grass", async () => {
  const { store, entry } = slabbedGrass()
  entry.variety = { ...entry.variety, density: 0 }
  const { rt, device, clock } = session(store)
  await ready(device)
  const cam = camera()
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  await new Promise((done) => setTimeout(done, 0))
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesUndersideReadsOf(rt.gpu), 1, 'read while it grows')
  store.entries.push(grassOn(hillsTerrain(1.5, 2)).entry)
  store.entries.shift()
  store.revision++
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesUndersideReadsOf(rt.gpu), 1, "the new terrain's alone: the ended one's let go")
  releaseBladesOfView(rt.gpu)
})

// A session's close (`releaseSlotsHeld`) gives back all the blades held of it: the world's wind
// written on its device, and the map of nothing the seeding bound before the slab's surface landed —
// a stand-in of the device's tenure, gone at its end. Nothing left for the close's sweep.
// A variety that clears by the other set now — `clearUnderObjects` turned off, the slab one of the
// objects that clear in auto alone —: the map of the set it left goes at the next image, none read.
test('the map no variety reads any more goes, its variety clearing by the other set', async () => {
  const { rt, device, store, entry, cam } = await slabSession()
  assert.ok(undersideBytes(rt.gpu) > 0, 'the map of the objects that clear in auto')
  entry.variety = { ...entry.variety, clearUnderObjects: false }
  store.revision++
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(undersideBytes(rt.gpu), 0, 'none read: let go')
  // Back: made again and read.
  entry.variety = { ...entry.variety, clearUnderObjects: true }
  store.revision++
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.ok(undersideBytes(rt.gpu) > 0)
})

test('a session of blades over undersides, closed, leaves nothing its teardown forgot', async () => {
  const { store } = slabbedGrass()
  const { rt, device, clock } = session(store)
  const ledger = installGpuDeviceLedger(device, {
    counts: (label) => !!label?.startsWith('Trillion3D grass'),
  })
  const tenure = holdDeviceTenure(device)
  await ready(device)
  const cam = camera()
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  await new Promise((done) => setTimeout(done, 0))
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  const made = Object.keys(ledger.snapshot().byLabel)
  for (const kind of ['Trillion3D grass wind', 'Trillion3D grass undersides none block'])
    assert.ok(made.includes(kind), `${kind} made`)
  assert.ok(undersideBytes(rt.gpu) > 0, 'the map of the undersides made')
  passSlot.release!(rt)
  destroyAllRetired(device)
  tenure()
  assert.deepEqual(ledger.sweep(), [])
})

// A page's own mesh made in code clears the blades under it as a model does: the world hands the
// meshes its scene draws with its models (`GrassBladesStore.meshes`).
test("a page's mesh made in code clears the blades under it", async () => {
  const { store, entry } = grassOn()
  const mesh = new Mesh(geometry.box(2, 0.2, 2), material.meshStandard({}))
  mesh.position.set(24, localHeight(entry.samples, 24, 26) + 0.3, 26)
  mesh.updateMatrixWorld()
  const meshes = new Set([mesh])
  store.meshes = () => meshes
  const { rt, device, clock } = session(store)
  await ready(device)
  const cam = camera()
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.ok((bladeSeedValuesOf(rt.gpu, entry).flags & BLADE_UNDERSIDE) !== 0, 'rejected under it')
  assert.ok(undersideBytes(rt.gpu) > 0, 'its map made')
  releaseBladesOfView(rt.gpu)
})
