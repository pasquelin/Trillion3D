// One texture worn in two worlds on one device is resident once: its picture sent once, its tail and
// tiles in one set of pages both read (`../../materials/virtual/streamer/residency.ts`); a graph
// material's program is compiled once and its pipelines built once. A world letting the texture
// go keeps it for the other; a texture disposed is given back in every world; a write to it or to
// the material reaches both; worlds on two devices hold it twice, said by name.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { Color } from '../../../../sdk-core/src/world/math/color.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import {
  releaseWebgpuTexture,
  reseatWebgpuTexture,
  takeWebgpuTexture,
} from '../io/appendTexture.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import { redeclareSurface } from '../../geometry/pages/surfaceRecord.ts'
import { materialRecordsSent } from '../../materials/table/materialRecordsSent.fixture.ts'
import { landWhenTold } from '../../materials/table/materialTable.fixture.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { graphCompiles } from '../../materials/graph/compileOnce.ts'
import { heldMaterialCopy } from '../../../../sdk-core/src/world/material/materialInstance.ts'
import {
  SIDE,
  failures,
  openWorld,
  pages,
  picture,
  sent,
  world,
  type Gpu,
} from './sharedPages.fixture.ts'
import { camera } from '../backend/testScenes.fixture.ts'

test('one texture worn in two worlds is sent once, its pages one set both read', async () => {
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const map = picture()
  const a = await world(gpu, G.basicSurface({ color: 0xffffff, map }))
  const sentByOne = sent(gpu),
    pagesOfOne = pages(gpu)
  assert.ok(sentByOne >= SIDE * SIDE * 4, 'the first world sends the picture')
  const b = await world(gpu, G.basicSurface({ color: 0xffffff, map }))
  assert.equal(sent(gpu), sentByOne, 'the second world sends nothing of it')
  assert.deepEqual(pages(gpu), pagesOfOne, 'and makes no page of its own')
  assert.equal(b.rt.vis.textures!.color, a.rt.vis.textures!.color, 'one atlas')
  assert.equal(b.slot(map), a.slot(map), 'one slot')
  assert.equal(b.rt.setup.texturePools, a.rt.setup.texturePools, 'one pool')
  assert.notEqual(b.rt.vis.textures!.feedback, a.rt.vis.textures!.feedback, 'each its own feedback')
  await b.draw()
  assert.equal(failures(a) + failures(b), 0)
  await a.close()
  await b.close()
  assert.deepEqual(pages(gpu), [], 'the last world gone, every page given back')
})

test('a world letting the texture go keeps it drawn in the other, given back by the last', async () => {
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const map = picture()
  const a = await world(gpu, G.basicSurface({ color: 0xffffff, map }))
  const b = await world(gpu, G.basicSurface({ color: 0xffffff, map }))
  const slot = b.slot(map)!,
    atlas = b.rt.vis.textures!.color
  releaseWebgpuTexture(a.rt, map, 'color')
  assert.equal(a.slot(map), undefined, 'the first world wears it no more')
  assert.ok(!atlas.textures[slot].retired && atlas.tailPinned(slot), 'resident for the second')
  await a.close()
  await b.draw(3)
  assert.ok(!atlas.textures[slot].retired && atlas.tailPinned(slot), 'its world gone: still drawn')
  assert.equal(b.slot(map), slot)
  assert.equal(failures(b), 0, 'and the second world draws on')
  releaseWebgpuTexture(b.rt, map, 'color')
  assert.ok(atlas.textures[slot].retired, 'let go by the last world: given back')
  await b.close()
})

test('a texture disposed is given back in every world, each drawing without it', async () => {
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const map = picture()
  const a = await world(gpu, G.basicSurface({ color: 0xffffff, map }))
  const b = await world(gpu, G.basicSurface({ color: 0xffffff, map }))
  const slot = a.slot(map)!,
    atlas = a.rt.vis.textures!.color
  map.dispose()
  // One image of either world gives it back for both.
  await a.draw(1)
  assert.ok(atlas.textures[slot].retired, 'its slot given back')
  assert.ok(!atlas.tailPinned(slot), 'its tail freed')
  assert.deepEqual([a.slot(map), b.slot(map)], [undefined, undefined], 'in both worlds')
  assert.equal(a.said('texture-disposed-worn').length, 1, 'each said by name')
  assert.equal(b.said('texture-disposed-worn').length, 1)
  await b.draw()
  assert.equal(failures(a) + failures(b), 0)
  await a.close()
  await b.close()
  assert.deepEqual(pages(gpu), [])
})

test('a write to the texture or to the material reaches both worlds, the picture sent once', async () => {
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const map = picture()
  const surface = G.basicSurface({ color: 0xffffff, map })
  const a = await world(gpu, surface)
  const b = await world(gpu, surface)
  const resources = () => [a, b].map((w) => w.rt.run.gate.revisions.resources)
  // The sampling written: the one table's header, rewritten once, which both worlds read.
  const before = resources()
  map.wrapS = 'clamp'
  await a.draw(1)
  const after = resources()
  assert.ok(after[0] > before[0], 'the world that drew is told')
  assert.ok(after[1] > before[1], 'and the other, which drew nothing since')
  // A new picture: sent once, for both.
  const picturesBefore = sent(gpu)
  map.needsUpdate = true
  await a.draw(1)
  await b.draw(1)
  assert.equal(sent(gpu) - picturesBefore, SIDE * SIDE * 4, 'the picture sent once')
  // The material's colour: each world writes its own record of it.
  const recordsBefore = materialRecordsSent(gpu.textureWrites).length
  const records = () => materialRecordsSent(gpu.textureWrites).length - recordsBefore
  redeclareSurface(surface, { family: 'basic', color: new Color(0x00ff00), map })
  await a.draw(1)
  const byA = records()
  await b.draw(1)
  assert.ok(byA > 0, 'the first world writes the colour into its record')
  assert.ok(records() > byA, 'and the second into its own')
  assert.equal(failures(a) + failures(b), 0)
  await a.close()
  await b.close()
})

test('a graph material worn in two worlds is compiled once, its pipelines built once', async () => {
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const map = picture()
  const graph = material.graph('surface')
  graph.output('baseColor', graph.channel(graph.textureSample(map), 'rgb'))
  graph.output('roughness', graph.constant(0.31))
  // Each world's material table holds its own copy of the material's graph (`heldMaterialCopy`).
  const worn = material.meshStandard({ graph })
  const held = () => G.basicSurface({ color: 0xffffff, graph: heldMaterialCopy(worn).graph })
  const compiled = graphCompiles(),
    built = () => gpu.computePipelines.length + gpu.renderPipelines.length
  const a = await world(gpu, held())
  assert.equal(graphCompiles() - compiled, 1, 'the first world compiles its program')
  const byOne = built(),
    sentByOne = sent(gpu)
  const b = await world(gpu, held())
  assert.equal(graphCompiles() - compiled, 1, 'the second compiles nothing')
  assert.equal(built(), byOne, 'and builds no pipeline: the device keeps them')
  assert.equal(sent(gpu), sentByOne, 'nor sends the texture the graph reads')
  assert.equal(failures(a) + failures(b), 0)
  await a.close()
  await b.close()
})

test('a tile one world landed is resident and counted served for the other, sent once', async () => {
  installGpuGlobals()
  const gpu = fakeDevice(BACKEND)
  const map = picture()
  const a = await world(gpu, G.basicSurface({ color: 0xffffff, map }))
  const b = await world(gpu, G.basicSurface({ color: 0xffffff, map }))
  const textures = a.rt.vis.textures!,
    slot = a.slot(map)!
  const served = () => [a, b].map((w) => w.rt.vis.textures!.residency.tally.served)
  const before = served()
  // The finest level asked by the first world alone, until it lands: its working texture built off
  // the image, its tiles copied the image after.
  for (let image = 0; image < 6 && !textures.warm('color', slot, SIDE, a.rt.run.frame); image++) {
    a.backend.render(camera())
    await new Promise((settled) => setTimeout(settled, 0))
  }
  assert.ok(textures.warm('color', slot, SIDE, a.rt.run.frame), 'the finest level resides')
  const landed = served()
  assert.ok(landed[0] > before[0], 'the first world served it')
  assert.equal(landed[1] - before[1], landed[0] - before[0], 'counted for the second world too')
  const sentOnce = sent(gpu)
  assert.ok(b.rt.vis.textures!.warm('color', b.slot(map)!, SIDE, b.rt.run.frame), 'warm for it')
  await b.draw(2)
  assert.equal(sent(gpu), sentOnce, 'which sends nothing to draw it')
  assert.equal(failures(a) + failures(b), 0)
  await a.close()
  await b.close()
})

test('worlds on two devices hold the texture twice, said by name', async () => {
  installGpuGlobals()
  const engine = fakeDevice(BACKEND),
    page = fakeDevice(BACKEND)
  const map = picture()
  const a = await world(engine, G.basicSurface({ color: 0xffffff, map }))
  const b = await world(page, G.basicSurface({ color: 0xffffff, map }))
  assert.equal(a.said('texture-held-twice').length, 0)
  const [twice] = b.said('texture-held-twice')
  assert.equal(twice?.context?.kind, 'warning')
  assert.match(String(twice?.context?.reason), /two devices/)
  assert.ok(sent(page) >= SIDE * SIDE * 4, 'each device holds its own copy')
  await a.close()
  await b.close()
})

// Two worlds preparing at once on one device, before either holds pages there: the second waits for
// the pages the first opens and sits on them (#1286). Where the pages were shared only once granted,
// both opened their own: two atlases, the picture sent twice.
test('two worlds opening at once share one set of pages, the picture sent once', async () => {
  installGpuGlobals()
  const alone = fakeDevice(BACKEND)
  const one = await world(alone, G.basicSurface({ color: 0xffffff, map: picture() }))
  await one.draw()
  const sentByOne = sent(alone)
  await one.close()
  const gpu = fakeDevice(BACKEND)
  const map = picture()
  const [a, b] = [0, 1].map(() => openWorld(gpu, G.basicSurface({ color: 0xffffff, map })))
  await Promise.all([a.backend.prepare(), b.backend.prepare()])
  await a.draw()
  await b.draw()
  // Compared, never inspected: an atlas printed whole is no failure message.
  assert.ok(b.rt.vis.textures!.color === a.rt.vis.textures!.color, 'one atlas')
  assert.equal(b.slot(map), a.slot(map), 'one slot')
  assert.equal(sent(gpu), sentByOne, 'the picture sent once')
  assert.equal(failures(a) + failures(b), 0)
  await a.close()
  await b.close()
  assert.equal(pages(gpu).length, 0, 'the last world gone, every page given back')
})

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
