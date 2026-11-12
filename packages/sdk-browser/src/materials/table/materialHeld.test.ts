// A value written in place that moves a surface's rows into a resolve class not compiled yet leaves
// its rows and its record as they were, the class it wore drawn with the values it wore, until the
// new class landed (`materialHold.ts`): never a class drawn over a record laid out for another. A
// record its material and its variants read is held with the rows of all of them, what joins
// wearing it waits for the hold to end, and a slot the rows worn name stays resident meanwhile.
import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as turn } from 'node:timers/promises'
import { createMaterialTable } from './materialTable.ts'
import { F, layers, sentWords } from './materialTable.fixture.ts'
import { MATERIAL_RECORD_WORDS } from './materialLayout.ts'
import type { TableClasses } from './materialHold.ts'
import type { SurfaceRow } from '../../geometry/rows/surfaceRow.ts'
import { surfaceOf, type PageSurface } from '../../geometry/pages/surface.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import { surfaceVariant } from '../../geometry/pages/surfaceVariant.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { Texture as WorldTexture } from '../../../../sdk-core/src/world/texture/texture.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import { isProgram, programOf, type GraphSurface } from '../graph/surfaceProgram.ts'
import type { SurfaceDisplacement } from '../../visibility/materialType.ts'

/** A graph whose base colour is a parameter, or a noise of `scale`: two programs. */
function paint(noise?: number) {
  const graph = material.graph('surface')
  if (noise === undefined)
    graph.output('baseColor', graph.vectorParameter('tint', [1, 0.5, 0.25, 1]) as never)
  else graph.output('baseColor', graph.noise({ scale: noise }))
  return graph
}

/** A lit surface wearing `graph`, declared as a page's material is (`declareSurface`). */
const wearing = (graph: ReturnType<typeof paint>) => surfaceOf(G.standardSurface({ graph }))

/** The id of the program `surface` wears. */
function programId(surface: GraphSurface) {
  const program = programOf(surface)
  assert.ok(isProgram(program))
  return program.id
}

/** What the classes were told of a move: the surface, and whether its rows wore and would wear
 *  vertex colours and a second UV set. */
type Asked = { mat: object; worn: [boolean, boolean]; ahead: [boolean, boolean] }
const facts = (row: SurfaceRow): [boolean, boolean] => [row.vertexColors, row.readsExtraUv]

/** A table whose classes land once `compiled` says so: every move it is told noted, one class of
 *  key 1 waited on for each. */
function holding() {
  const table = createMaterialTable()
  const state = { compiled: false, asked: [] as Asked[], landedAsked: 0 }
  const classes: TableClasses = {
    added(mat, worn, ahead, waits) {
      state.asked.push({ mat, worn: facts(worn), ahead: facts(ahead) })
      if (!waits.keys.includes(1)) waits.keys.push(1)
    },
    landed: () => (state.landedAsked++, state.compiled),
  }
  table.takeClassesBy(classes)
  return { table, state }
}

/** The surfaces `table` hands as released now (`followReleased`), none when it hands none. */
function releasedOf(table: ReturnType<typeof createMaterialTable>) {
  let handed: object[] | undefined
  table.followReleased((_: undefined, surfaces) => void (handed = [...surfaces]), undefined)
  return handed
}

/** A table holding, on a fake device, and what its record of `surface` names of a graph program
 *  and what its rows wear, read once uploaded. */
function recordAndRows() {
  const { device, textureWrites } = fakeDevice()
  const held = holding()
  const l = layers()
  const drawn = (surface: PageSurface) => {
    const seen = held.table.surface(surface, l)
    held.table.viewFor(device)
    const words = sentWords(textureWrites)
    const first = words[seen.rank * MATERIAL_RECORD_WORDS + F.graph] - 1
    return { rows: seen.row.graph?.id, record: words[first * 4] }
  }
  return { ...held, l, drawn }
}

/** `plain`'s variant with vertex colours: its material's record, its own rows. */
const colouredOf = (plain: PageSurface) =>
  surfaceVariant(plain, new Map(), { vertexColors: true, flatShading: false, twoSided: false })

test('a surface whose graph is replaced in place keeps the record and the rows it wore until the new classes landed, then takes both in one follow', () => {
  const { table, state, l, drawn } = recordAndRows()
  const worn = wearing(paint())
  const tinted = programId(worn)
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted })
  worn.graph = paint(3)
  worn.version++
  const noisy = programId(worn)
  assert.notEqual(noisy, tinted)
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted }, 'the rows and the record it wore')
  assert.equal(state.asked.length, 1, 'its move told once')
  assert.equal(table.follow(l), false, 'held: no row to write')
  assert.equal(releasedOf(table), undefined, 'none released')
  state.compiled = true
  assert.equal(table.follow(l), true, 'its rows are written again once its classes landed')
  const now = drawn(worn)
  assert.deepEqual(now, { rows: noisy, record: noisy }, 'the rows and the record it now wears')
  assert.deepEqual(releasedOf(table), [worn], 'released once')
  assert.equal(releasedOf(table), undefined)
})

test('a held record is read again at a write, and each follow asks only whether its classes landed', () => {
  const { table, state } = holding()
  const l = layers()
  const worn = surfaceOf(G.basicSurface())
  table.surface(worn, l)
  // Its journal opened: the writes from now on are heard.
  table.follow(l)
  worn.alphaTest = 0.5
  surfaceWritten(worn)
  assert.equal(table.follow(l), false, 'held: no row to write')
  assert.equal(state.asked.length, 1)
  for (let frame = 0; frame < 3; frame++) table.follow(l)
  assert.equal(state.asked.length, 1, 'no row read ahead while nothing was written')
  worn.alphaTest = 0.25
  surfaceWritten(worn)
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
  let ended = false
  const held = table.holdEnds([coloured])
  assert.ok(held, 'its join waits on the hold')
  void held.then(() => (ended = true))
  table.follow(l)
  await turn()
  assert.equal(ended, false, 'not before the classes landed')
  state.compiled = true
  table.follow(l)
  // A turn, never the promise itself: a hold that never ends fails, never hangs.
  await turn()
  assert.equal(ended, true, 'the hold ended')
  assert.equal(table.holdEnds([coloured]), undefined)
  for (const surface of [plain, coloured])
    assert.deepEqual(drawn(surface), { rows: noisy, record: noisy }, 'what both now wear')
})

test('a colour edit tells no move, and a follow with no held record walks no set but its journal', () => {
  const { table, state } = holding()
  const l = layers()
  const worn = surfaceOf(G.basicSurface())
  table.surface(worn, l)
  table.follow(l)
  worn.baseColor = [0.25, 0.5, 0.75]
  surfaceWritten(worn)
  assert.equal(table.follow(l), false)
  assert.deepEqual([state.asked, state.landedAsked], [[], 0], 'no class asked: none may move')
  const iterate = Set.prototype[Symbol.iterator]
  let walked = 0
  Set.prototype[Symbol.iterator] = function (this: Set<unknown>) {
    walked++
    return iterate.call(this)
  } as typeof iterate
  try {
    table.follow(l)
  } finally {
    Set.prototype[Symbol.iterator] = iterate
  }
  assert.equal(walked, 1, 'the journal alone')
})

test('a slot the rows of a held record name stays resident until the hold ended, then is given back; the device dropped, none is', () => {
  for (const ends of ['landed', 'dropped'] as const) {
    const { table, state } = holding()
    const given: string[] = []
    table.giveSlotsBackBy((kind, slot) => void given.push(`${kind} ${slot}`))
    const l = layers()
    const map = new WorldTexture() as unknown as Texture
    l.mapLayer.set(map, 3)
    const worn = surfaceOf(G.basicSurface({ map }))
    table.surface(worn, l)
    table.follow(l)
    assert.equal(table.keepSlot('color', 3), false, 'none held: given back at once')
    worn.alphaTest = 0.5
    surfaceWritten(worn)
    table.follow(l)
    assert.deepEqual(
      [table.keepSlot('color', 3), table.keepSlot('color', 4), table.keepSlot('data', 3)],
      [true, false, false],
      'the colour slot its rows worn name kept, no other',
    )
    if (ends === 'landed') {
      state.compiled = true
      table.follow(l)
    } else table.dispose()
    assert.deepEqual(given, ends === 'landed' ? ['color 3'] : [], `${ends}: given back`)
    assert.equal(table.holdEnds([worn]), undefined, `${ends}: no hold left`)
  }
})
