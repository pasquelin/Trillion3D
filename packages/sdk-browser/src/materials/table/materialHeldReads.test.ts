// The reads of a held record: read again at a write, each follow asking only whether its classes
// landed, the moves a surface tells, the rows of a material and its variant held together, and the
// joins waiting on a hold until it ended.
import '../graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { facts, layers, settledNow } from './materialTable.fixture.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { Texture as WorldTexture } from '../../../../sdk-core/src/world/texture/texture.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import type { SurfaceDisplacement } from '../../visibility/materialType.ts'
import {
  colouredOf,
  cut,
  holding,
  paint,
  programId,
  recordAndRows,
  releasedOf,
  wearing,
} from './materialHeld.fixture.ts'

test('a held record is read again at a write, and each follow asks only whether its classes landed', () => {
  const { table, state } = holding()
  const l = layers()
  const worn = surfaceOf(G.basicSurface())
  table.surface(worn, l)
  // Its journal opened: the writes from now on are heard.
  table.follow(l)
  cut(worn, 0.5)
  assert.equal(table.follow(l), false, 'held: no row to write')
  assert.equal(state.asked.length, 1)
  for (let frame = 0; frame < 3; frame++) table.follow(l)
  assert.equal(state.asked.length, 1, 'no row read ahead while nothing was written')
  cut(worn, 0.25)
  table.follow(l)
  assert.equal(state.asked.length, 2, 'the write read once')
})

test('a surface whose vertex colours, second UV set or displacement move tells its move, though its class without geometry stays', () => {
  const tex = new WorldTexture()
  const height = { channel: 0 } as Texture
  const displacement: SurfaceDisplacement = { magnitude: 1, center: 0, fade: null }
  type Moved = {
    vertexColors?: boolean
    displacementMap?: Texture
    displacement?: SurfaceDisplacement
  }
  for (const [what, move, wanted] of [
    ['vertex colours', (s: Moved) => (s.vertexColors = true), [true, false]],
    ['a second UV set', () => (tex.channel = 1), [false, true]],
    // A displacement moves no class feature: its rows are drawn displaced. A surface keeps its
    // height map only beside a displacement (`surfaceRecord.ts`): a redeclaration writes both.
    [
      'a displacement',
      (s: Moved) => Object.assign(s, { displacementMap: height, displacement }),
      [false, false],
    ],
  ] as const) {
    const { table, state } = holding()
    const l = layers()
    l.mapLayer.set(tex as unknown as Texture, 3)
    l.dataLayer.set(height, 6)
    tex.channel = 0
    const worn = surfaceOf(G.standardSurface({ map: tex }))
    table.surface(worn, l)
    table.follow(l)
    move(worn)
    surfaceWritten(worn)
    assert.equal(table.follow(l), false, `${what}: held`)
    assert.deepEqual(
      state.asked.map(({ worn: was, ahead }) => [was, ahead]),
      [[[false, false], wanted]],
      `${what}: its move told, worn and ahead`,
    )
    assert.deepEqual(facts(table.surface(worn, l).row), [false, false], `${what}: rows as worn`)
  }
})

test('a record its material and a variant read is held with the rows of both until every class they move into landed, then both take it in one follow', () => {
  const { table, state, l, drawn } = recordAndRows()
  const plain = wearing(paint())
  const coloured = colouredOf(plain)
  const tinted = programId(plain)
  for (const surface of [plain, coloured])
    assert.deepEqual(drawn(surface), { rows: tinted, record: tinted })
  // A value written on the material is written on each of its variants (`../../api/materialApi.ts`).
  for (const surface of [plain, coloured]) {
    surface.graph = paint(3)
    surface.version++
  }
  const noisy = programId(plain)
  for (const surface of [plain, coloured])
    assert.deepEqual(drawn(surface), { rows: tinted, record: tinted }, 'held: what both wore')
  assert.deepEqual(new Set(state.asked.map(({ mat }) => mat)), new Set([plain, coloured]))
  assert.equal(table.follow(l), false, 'held: no row written')
  state.compiled = true
  assert.equal(table.follow(l), true, 'their rows are written again once every class landed')
  for (const surface of [plain, coloured])
    assert.deepEqual(drawn(surface), { rows: noisy, record: noisy }, 'what both now wear')
  assert.deepEqual(new Set(releasedOf(table)), new Set([plain, coloured]), 'both released')
})

test('a surface first read while its record is held writes no record, takes the values ahead into its rows, and what joins with it waits for the hold to end', async () => {
  const { table, state, l, drawn } = recordAndRows()
  const plain = wearing(paint())
  const tinted = programId(plain)
  assert.deepEqual(drawn(plain), { rows: tinted, record: tinted })
  assert.equal(table.holdEnds([plain]), undefined, 'none held: nothing to wait on')
  plain.graph = paint(3)
  plain.version++
  const noisy = programId(plain)
  assert.deepEqual(drawn(plain), { rows: tinted, record: tinted }, 'held')
  // A mesh with vertex colours joins wearing the material: its variant is first read now.
  const coloured = colouredOf(plain)
  assert.deepEqual(drawn(coloured), { rows: noisy, record: tinted }, 'the record kept as worn')
  assert.deepEqual(drawn(plain), { rows: tinted, record: tinted }, 'the rows worn kept theirs')
  const held = table.holdEnds([coloured])
  assert.ok(held, 'its join waits on the hold')
  table.follow(l)
  assert.equal(await settledNow(held), false, 'not before the classes landed')
  state.compiled = true
  table.follow(l)
  assert.equal(await settledNow(held), true, 'the hold ended')
  assert.equal(table.holdEnds([coloured]), undefined)
  for (const surface of [plain, coloured])
    assert.deepEqual(drawn(surface), { rows: noisy, record: noisy }, 'what both now wear')
})

test('a join waiting on a held record wakes once that hold ended, never at the end of another', async () => {
  const { table } = holding()
  const l = layers()
  const [one, two] = [0, 1].map(() => surfaceOf(G.basicSurface()))
  for (const surface of [one, two]) table.surface(surface, l)
  table.follow(l)
  cut(one, 0.5)
  cut(two, 0.5)
  table.follow(l)
  const waits = table.holdEnds([one])
  assert.ok(waits, 'its join waits on the hold of its record')
  // The other's cutoff taken off: its rows move back to the class they wear, its hold ends.
  cut(two, 0)
  table.follow(l)
  assert.equal(await settledNow(waits), false, 'not woken by the end of another hold')
  cut(one, 0)
  table.follow(l)
  assert.equal(await settledNow(waits), true, 'woken once its own ended')
})

test('a colour edit tells no move and reads each wearer once, its variant included, as a write did before a write could hold; a follow with nothing written reads nothing', () => {
  const { table, state } = holding()
  const l = layers()
  const map = new WorldTexture() as unknown as Texture
  l.mapLayer.set(map, 3)
  // The colour atlas counts its slots read: a record and the rows of a surface each read its map's.
  let reads = 0
  const slotOf = l.mapLayer.get.bind(l.mapLayer)
  l.mapLayer.get = (texture) => (reads++, slotOf(texture))
  const plain = surfaceOf(G.basicSurface({ map }))
  const coloured = colouredOf(plain)
  for (const surface of [plain, coloured]) table.surface(surface, l)
  table.follow(l)
  reads = 0
  for (const surface of [plain, coloured]) {
    surface.baseColor = [0.25, 0.5, 0.75]
    surfaceWritten(surface)
  }
  assert.equal(table.follow(l), false)
  assert.deepEqual([state.asked, state.landedAsked], [[], 0], 'no class asked: none may move')
  assert.equal(reads, 4, 'each wearer read for its record and its rows alone')
  reads = 0
  for (let frame = 0; frame < 3; frame++) table.follow(l)
  assert.deepEqual([reads, state.landedAsked], [0, 0], 'nothing written: nothing read')
})
