// An atlas slot a record pins (`materialHold.ts`) — held from a write in place, through the rows its
// wearers wore, the textures of its graph, its height map; keeping a program worn, through its graph
// block — stays resident though the session gives it back, the texture's link with it, and is given
// back once no record pins it; one the session wears again meanwhile is the session's, never given
// back by the pins.
import '../graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createMaterialTable } from './materialTable.ts'
import { landWhenTold, layers } from './materialTable.fixture.ts'
import { surfaceOf, type PageSurface } from '../../geometry/pages/surface.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Texture as WorldTexture } from '../../../../sdk-core/src/world/texture/texture.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import type { SurfaceDisplacement } from '../../visibility/materialType.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import {
  appendWebgpuTexture,
  releasePinned,
  releaseSlot,
  releaseWebgpuTexture,
  reseatWebgpuTexture,
} from '../../frame/io/appendTexture.ts'

type Layers = ReturnType<typeof layers>

/**
 * A table whose classes land once the test says so (`landWhenTold`, `told`), the slots it gives
 * back listed, and `worn` — made over the layers `l` — first read, then held by `write`: what the
 * test reads of it.
 */
function heldOver(make: (l: Layers) => PageSurface, write: (worn: PageSurface) => void) {
  const table = createMaterialTable()
  const told = landWhenTold(table)
  const given: string[] = []
  table.giveSlotsBackBy((kind, slot) => void given.push(`${kind} ${slot}`))
  const l = layers()
  const worn = make(l)
  table.surface(worn, l)
  table.follow(l)
  write(worn)
  surfaceWritten(worn)
  table.follow(l)
  /** The hold ended: its classes landed. */
  const land = () => {
    told.compiled = true
    table.follow(l)
  }
  return { table, given, worn, land, told, l }
}

/** A surface wearing a map in slot 3 of the colour atlas. */
function mapped(l: Layers) {
  const map = new WorldTexture() as unknown as Texture
  l.mapLayer.set(map, 3)
  return surfaceOf(G.basicSurface({ map }))
}

/** A cutoff written in place: its rows move into the masked class. */
const cut = (worn: PageSurface) => void (worn.alphaTest = 0.5)

/** A surface whose graph samples `tex`, in slot 3 of the colour atlas. */
const sampling = (tex: WorldTexture) => (l: Layers) => {
  l.mapLayer.set(tex as unknown as Texture, 3)
  const graph = material.graph('surface')
  graph.output('baseColor', graph.channel(graph.textureSample(tex), 'rgb'))
  return surfaceOf(G.standardSurface({ graph }))
}

/** Another graph written in place, a noise that samples no texture. */
function noise(worn: PageSurface) {
  const graph = material.graph('surface')
  graph.output('baseColor', graph.noise({ scale: 3 }))
  worn.graph = graph
}

test('a slot the rows of a held record name stays resident until the hold ended, then is given back; the device dropped, none is', () => {
  for (const ends of ['landed', 'dropped'] as const) {
    const { table, given, worn, land } = heldOver(mapped, cut)
    assert.deepEqual(
      [
        table.defersRelease('color', 3),
        table.defersRelease('color', 4),
        table.defersRelease('data', 3),
      ],
      [true, false, false],
      'the colour slot its rows worn name kept, no other',
    )
    if (ends === 'landed') land()
    else table.dispose()
    assert.deepEqual(given, ends === 'landed' ? ['color 3'] : [], `${ends}: given back`)
    assert.equal(table.holdEnds([worn]), undefined, `${ends}: no hold left`)
  }
  const table = createMaterialTable()
  landWhenTold(table)
  assert.equal(table.defersRelease('color', 3), false, 'none held: given back at once')
})

test('a slot a held record reads through its graph or its height map stays resident until the hold ended, then is given back', () => {
  const tex = new WorldTexture()
  const height = { channel: 0 } as Texture
  const displacement: SurfaceDisplacement = { magnitude: 1, center: 0, fade: null }
  for (const [what, make, write, kind, slot] of [
    // Another graph in place: the record keeps the values of the one that reads the texture.
    ["a graph's texture", sampling(tex), noise, 'color', 3],
    [
      'a height map',
      (l: Layers) => {
        l.dataLayer.set(height, 6)
        const worn = surfaceOf(G.standardSurface())
        return Object.assign(worn, { displacementMap: height, displacement })
      },
      cut,
      'data',
      6,
    ],
  ] as const) {
    const { table, given, land } = heldOver(make, write)
    assert.equal(table.defersRelease(kind, slot), true, `${what}: kept while the record is held`)
    assert.deepEqual(given, [], `${what}: resident`)
    land()
    assert.deepEqual(given, [`${kind} ${slot}`], `${what}: given back once the hold ended`)
  }
})

test('a slot kept for a hold that the session wears again before it ended is never given back by it, and kept once when given back again', () => {
  for (const [what, wanted] of [
    ['worn again', []],
    ['given back again', ['color 3']],
  ] as const) {
    const { table, given, land } = heldOver(mapped, cut)
    assert.equal(table.defersRelease('color', 3), true, `${what}: kept`)
    // Its texture taken anew by the session while the slot stood resident (`takenSlot`).
    table.dropsRelease('color', 3)
    if (what === 'given back again') assert.equal(table.defersRelease('color', 3), true)
    land()
    assert.deepEqual(given, wanted, `${what}: given back by the hold`)
  }
})

// A graph replaced in place by one whose program the device refuses, the new one sampling no
// longer a texture of the old: the hold ends on the program worn (`acceptHold`), which still
// samples it through its record's block, while the session gives the slot back. Before, only the
// held records counted: the slot was given back while the program kept worn read it.
test('a slot the program a record keeps worn reads stays resident while it is kept, then is given back', () => {
  const { table, given, land, told, l } = heldOver(sampling(new WorldTexture()), noise)
  told.refused = true
  table.follow(l)
  assert.equal(table.holding, false, 'the hold ended on the program worn')
  assert.equal(table.defersRelease('color', 3), true, 'pinned: the program worn samples it')
  assert.deepEqual(given, [], 'resident')
  // The device's refusal lifted: held for its graph's own program, its rows still on the kept one.
  told.refused = false
  table.rereadAccepted()
  table.follow(l)
  assert.equal(table.holding, true, 'held for its graph’s program')
  assert.deepEqual(given, [], 'resident while the rows held still read it')
  land()
  assert.deepEqual(given, ['color 3'], 'given back once the program worn was let go')
})

/**
 * The session's own release path over `table` and the layers `l`, as a session wires it
 * (`../../frame/prepare/preparePhases.ts`): a texture let go of (`releaseWebgpuTexture`), a slot
 * given back (`releaseSlot`), and the table giving back the releases it deferred
 * (`releasePinned`). The slots the streamer gave back are listed, and the pictures its seat told
 * of a size their slot no longer fits (`SeatHooks.onPictureSize`).
 */
function sessionOver(table: ReturnType<typeof createMaterialTable>, l: Layers) {
  const released: string[] = [],
    sized: Texture[] = []
  const rt = {
    vis: {
      materialTable: table,
      mapLayer: l.mapLayer,
      dataLayer: l.dataLayer,
      textures: {
        release: (kind: string, slot: number) => void released.push(`${kind} ${slot}`),
        color: { textures: [] },
        data: { textures: [] },
        seat: { hooks: { onPictureSize: (texture: Texture) => void sized.push(texture) } },
      },
    },
    setup: { texturePools: { tails: {}, demand: {} } },
    layout: { growing: undefined },
    run: { gate: { resourcesChanged() {} } },
  } as unknown as WebgpuPagesRuntime
  table.giveSlotsBackBy((kind, slot, texture) => releasePinned(rt, kind, slot, texture))
  return { rt, released, sized }
}

/** A record that keeps worn the program of a graph sampling `tex` in slot 3, its own graph
 *  replaced in place by one the device refuses, which samples none (`acceptHold`); over the
 *  session's release path (`sessionOver`). */
function keptOver(tex: WorldTexture) {
  const held = heldOver(sampling(tex), noise)
  const session = sessionOver(held.table, held.l)
  held.told.refused = true
  held.table.follow(held.l)
  assert.equal(held.table.holding, false, 'the hold ended on the program worn')
  assert.equal(held.table.keptPrograms.length, 1, 'kept worn')
  return { ...held, ...session }
}

// The texture the kept program samples let go of by the session — the map of a material removed —:
// its link is what the record, written again with that program at each write, reads its slot by.
// Before, the slot was kept but the link deleted: the record written again named slot 0, the
// program drawn without its texture while the slot stood resident.
test('a texture let go of while a kept program samples it keeps its link and slot until the program is let go, then both go', () => {
  const tex = new WorldTexture(),
    map = tex as unknown as Texture
  const { table, l, told, land, rt, released } = keptOver(tex)
  releaseWebgpuTexture(rt, map, 'color')
  assert.equal(l.mapLayer.get(map), 3, 'its link kept')
  assert.deepEqual(released, [], 'its slot resident')
  // The record written again with the program kept, as after any census.
  table.forget()
  table.follow(l)
  assert.equal(l.mapLayer.get(map), 3, 'still linked')
  assert.deepEqual(released, [], 'the record written again still reads the slot')
  // The refusal lifted: held for its graph's own program, then landed.
  told.refused = false
  table.rereadAccepted()
  table.follow(l)
  assert.deepEqual(released, [], 'resident while the rows held still read it')
  land()
  assert.deepEqual(released, ['color 3'], 'the slot given back once the program was let go')
  assert.equal(l.mapLayer.has(map), false, 'and the link with it')
})

// The texture the kept program samples took another slot — a canvas resized, a video that learned
// its size (`reseatWebgpuTexture`): its append links it to the new slot and has the records written
// again, then the old slot is given back. Before, the old slot was kept while the record still
// named it, and nothing gave it back once the record was written over the new one: a slot more
// resident at each resize, for as long as the program is kept.
test('a texture a kept program samples that takes another slot has the old one given back once the record reads the new', () => {
  const tex = new WorldTexture(),
    map = tex as unknown as Texture
  const { table, l, rt, released } = keptOver(tex)
  // What the reseat does once its append took slot 5 (`appendEntry`, then `releaseSlot`).
  l.mapLayer.set(map, 5)
  table.forget()
  releaseSlot(rt, 'color', 3)
  assert.deepEqual(released, [], 'the old slot resident while the record names it')
  table.follow(l)
  assert.deepEqual(released, ['color 3'], 'given back once the record reads the new one')
  assert.equal(table.defersRelease('color', 5), true, 'the new slot pinned in its place')
})

// A texture let go of while a held record pins its slot keeps its link and slot, and a picture that
// changed size meanwhile takes no other slot (`reseatWebgpuTexture`): the frame told its size once.
// Taken again by the session, the texture is told its size again where its slot no longer fits it,
// and takes its new slot by that path. Before, it was handed back its old slot, laid out at the old
// size: drawn cut or stretched until its picture moved again, for good for a canvas that stays.
test('a texture let go of under a pin whose picture changed size is told its size when taken again; one that fits or was never let go is not', async () => {
  for (const [what, letGo, side, told] of [
    ['let go of, resized', true, 4, true],
    ['let go of, its size kept', true, 2, false],
    ['never let go of, resized', false, 4, false],
  ] as const) {
    const { table, l } = heldOver(mapped, cut)
    const { rt, sized } = sessionOver(table, l)
    const [map] = l.mapLayer.keys()
    // Slot 3 laid out at 2 × 2, its picture now `side` × `side`.
    const picture = G.dataTexture(new Uint8Array(side * side * 4), side, side)
    const entries = rt.vis.textures!.color.textures as unknown as object[]
    entries[3] = { layout: { width: 2, height: 2 }, source: { kind: 'host', map: picture } }
    if (letGo) {
      releaseWebgpuTexture(rt, map, 'color')
      await reseatWebgpuTexture(rt, map, 'color')
      assert.equal(l.mapLayer.get(map), 3, `${what}: no other slot taken while let go of`)
    }
    assert.equal(table.releaseDeferred('color', 3), letGo, `${what}: its release deferred`)
    assert.equal(await appendWebgpuTexture(rt, map, 'color'), 3, `${what}: its slot handed back`)
    assert.equal(table.releaseDeferred('color', 3), false, `${what}: the session's again`)
    assert.deepEqual(sized, told ? [map] : [], `${what}: told its size`)
  }
})
