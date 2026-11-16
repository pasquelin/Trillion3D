// An atlas slot a record held from a write in place reads (`materialHold.ts`) — through the rows
// its wearers wore, the textures of its graph, its height map — stays resident while it is held,
// though the session gives it back, and is given back once the hold ended; one the session wears
// again meanwhile is the session's, never given back by the hold.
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

type Layers = ReturnType<typeof layers>

/**
 * A table whose classes land once the test says so (`landWhenTold`), the slots it gives back
 * listed, and `worn` — made over the layers — first read, then held by `write`: what the test
 * reads of it.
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
  return { table, given, worn, land }
}

/** A surface wearing a map in slot 3 of the colour atlas. */
function mapped(l: Layers) {
  const map = new WorldTexture() as unknown as Texture
  l.mapLayer.set(map, 3)
  return surfaceOf(G.basicSurface({ map }))
}

/** A cutoff written in place: its rows move into the masked class. */
const cut = (worn: PageSurface) => void (worn.alphaTest = 0.5)

test('a slot the rows of a held record name stays resident until the hold ended, then is given back; the device dropped, none is', () => {
  for (const ends of ['landed', 'dropped'] as const) {
    const { table, given, worn, land } = heldOver(mapped, cut)
    assert.deepEqual(
      [table.keepSlot('color', 3), table.keepSlot('color', 4), table.keepSlot('data', 3)],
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
  assert.equal(table.keepSlot('color', 3), false, 'none held: given back at once')
})

test('a slot a held record reads through its graph or its height map stays resident until the hold ended, then is given back', () => {
  const tex = new WorldTexture()
  const height = { channel: 0 } as Texture
  const displacement: SurfaceDisplacement = { magnitude: 1, center: 0, fade: null }
  for (const [what, make, write, kind, slot] of [
    [
      "a graph's texture",
      (l: Layers) => {
        l.mapLayer.set(tex as unknown as Texture, 3)
        const graph = material.graph('surface')
        graph.output('baseColor', graph.channel(graph.textureSample(tex), 'rgb'))
        return surfaceOf(G.standardSurface({ graph }))
      },
      // Another graph in place: the record keeps the values of the one that reads the texture.
      (worn: PageSurface) => {
        const noise = material.graph('surface')
        noise.output('baseColor', noise.noise({ scale: 3 }))
        worn.graph = noise
      },
      'color',
      3,
    ],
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
    assert.equal(table.keepSlot(kind, slot), true, `${what}: kept while the record is held`)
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
    assert.equal(table.keepSlot('color', 3), true, `${what}: kept`)
    // Its texture taken anew by the session while the slot stood resident (`takenSlot`).
    table.slotWorn('color', 3)
    if (what === 'given back again') assert.equal(table.keepSlot('color', 3), true)
    land()
    assert.deepEqual(given, wanted, `${what}: given back by the hold`)
  }
})
