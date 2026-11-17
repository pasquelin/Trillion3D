// A slot a held record reads through the rows worn (a cutoff written in place, its classes compiling):
// kept resident until the hold ended, then given back; taken again by the session, reseated or
// disposed meanwhile, it is never given back from under its new owner.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  releaseWebgpuTexture,
  reseatWebgpuTexture,
  takeWebgpuTexture,
} from '../io/appendTexture.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import { landWhenTold } from '../../materials/table/materialTable.fixture.ts'
import { failures, picture, world, type Gpu } from './sharedPages.fixture.ts'

/** A world wearing `map` whose record a cutoff written in place holds (`landWhenTold`): the class
 *  its rows move into compiles until the test lands it. */
async function heldWorld(gpu: Gpu, map: ReturnType<typeof picture>) {
  const surface = G.basicSurface({ color: 0xffffff, map })
  const a = await world(gpu, surface)
  const table = a.rt.vis.materialTable
  const told = landWhenTold(table)
  table.follow(a.rt.vis)
  surface.alphaTest = 0.5
  surfaceWritten(surface)
  table.follow(a.rt.vis)
  /** The hold ended: its classes landed. */
  const land = () => {
    told.compiled = true
    table.follow(a.rt.vis)
  }
  return { a, slot: a.slot(map)!, atlas: a.rt.vis.textures!.color, land }
}

test('a slot a held record reads through the rows worn stays resident until the hold ended, then is given back', async () => {
  installGpuGlobals()
  const map = picture()
  const { a, slot, atlas, land } = await heldWorld(fakeDevice(BACKEND), map)
  // Its material let go of the map meanwhile: the session gives its slot back, which the held
  // record pins (`MaterialTable.defersRelease`): slot and link kept until the hold ended.
  releaseWebgpuTexture(a.rt, map, 'color')
  assert.equal(a.slot(map), slot, 'linked while the held record reads it')
  assert.ok(!atlas.textures[slot].retired, 'resident: the held record reads it')
  land()
  assert.ok(atlas.textures[slot].retired, 'given back once the hold ended')
  assert.equal(a.slot(map), undefined, 'and its link with it: the session wears it no more')
  assert.equal(failures(a), 0)
  await a.close()
})

test('a slot kept for a hold that the session takes again before it ended stays its own: never given back by the hold', async () => {
  installGpuGlobals()
  const map = picture()
  const { a, slot, atlas, land } = await heldWorld(fakeDevice(BACKEND), map)
  releaseWebgpuTexture(a.rt, map, 'color')
  // Its material wears the map again: the session takes the slot that stood resident.
  assert.equal(await takeWebgpuTexture(a.rt, map, 'color'), slot, 'the same slot taken again')
  land()
  assert.ok(!atlas.textures[slot].retired, 'worn by the session: resident once the hold ended')
  assert.equal(a.slot(map), slot)
  releaseWebgpuTexture(a.rt, map, 'color')
  assert.ok(atlas.textures[slot].retired, 'given back by the session alone')
  assert.equal(failures(a), 0)
  await a.close()
})

// A texture whose picture changed size under a held record takes another slot, the old one kept
// for the record (`reseatWebgpuTexture`); the texture disposed then gives both back in every world.
// Before, the world forgot only the deferred release of the slot it was linked to: once the hold
// ended, the old slot — taken meanwhile by another texture — was given back from under it.
test('a slot a texture left under a held record, the texture then disposed, is never given back by the hold', async () => {
  installGpuGlobals()
  const map = picture()
  const { a, slot, atlas, land } = await heldWorld(fakeDevice(BACKEND), map)
  map.image = { data: new Uint8Array(64 * 64 * 4), width: 64, height: 64 }
  await reseatWebgpuTexture(a.rt, map, 'color')
  assert.notEqual(a.slot(map), slot, 'another slot taken')
  assert.ok(!atlas.textures[slot].retired, 'the old one kept for the held record')
  map.dispose()
  await a.draw(1)
  const other = picture()
  assert.equal(await takeWebgpuTexture(a.rt, other, 'color'), slot, 'taken by another texture')
  land()
  assert.ok(!atlas.textures[slot].retired, 'the other texture keeps it once the hold ended')
  assert.equal(a.slot(other), slot)
  assert.equal(failures(a), 0)
  await a.close()
})

// A texture the session let go of while a held record pinned its slot, its link kept for the record
// (`releaseWebgpuTexture`), then disposed: the session wears it no more, so nothing is drawn without
// it. Before, the world found the link kept and said `texture-disposed-worn` all the same.
test('a texture let go of under a held record, then disposed, is not said worn', async () => {
  installGpuGlobals()
  const map = picture()
  const { a, slot, atlas } = await heldWorld(fakeDevice(BACKEND), map)
  releaseWebgpuTexture(a.rt, map, 'color')
  map.dispose()
  await a.draw(1)
  assert.ok(atlas.textures[slot].retired, 'its slot given back')
  assert.equal(a.slot(map), undefined, 'and its link')
  assert.deepEqual(a.said('texture-disposed-worn'), [], 'let go of before: not worn')
  assert.equal(failures(a), 0)
  await a.close()
})
