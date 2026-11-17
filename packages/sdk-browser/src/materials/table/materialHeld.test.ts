// A value written in place that moves a surface's rows into a resolve class not compiled yet leaves
// its rows and its record as they were, the class it wore drawn with the values it wore, until the
// new class landed (`materialHold.ts`): never a class drawn over a record laid out for another. A
// record its material and its variants read is held with the rows of all of them, and what joins
// wearing it waits for that hold to end. The slots it reads: `materialHeldSlots.test.ts`.
import '../graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { createMaterialTable } from './materialTable.ts'
import { F, facts, landWhenTold, layers, sentWords, settledNow } from './materialTable.fixture.ts'
import { MATERIAL_RECORD_WORDS } from './materialLayout.ts'
import { surfaceOf, type PageSurface } from '../../geometry/pages/surface.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import { surfaceVariant } from '../../geometry/pages/surfaceVariant.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { collectUntil } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { FLAG_DOUBLE } from '../../visibility/types.ts'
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

/** A table whose classes land once the test says so (`landWhenTold`). */
function holding() {
  const table = createMaterialTable()
  return { table, state: landWhenTold(table) }
}

/** The surfaces `table` hands as released now (`followReleased`), none when it hands none. */
function releasedOf(table: ReturnType<typeof createMaterialTable>) {
  let handed: object[] | undefined
  table.followReleased((_: undefined, surfaces) => void (handed = [...surfaces]), undefined)
  return handed
}

/** A table holding, on a fake device, and what its record of `surface` names of a graph program
 *  and what its rows wear, read once uploaded; and the thickness its record holds (`thickness`). */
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
  const thickness = (surface: PageSurface) => {
    const { rank } = held.table.surface(surface, l)
    held.table.viewFor(device)
    const floats = new Float32Array(sentWords(textureWrites).buffer)
    return floats[rank * MATERIAL_RECORD_WORDS + F.thickness]
  }
  return { ...held, l, drawn, thickness }
}

/** `plain`'s variant with vertex colours: its material's record, its own rows. */
const colouredOf = (plain: PageSurface) =>
  surfaceVariant(plain, new Map(), { vertexColors: true, flatShading: false, twoSided: false })

/** `surface`'s cutoff written in place. */
function cut(surface: PageSurface, cutoff: number) {
  surface.alphaTest = cutoff
  surfaceWritten(surface)
}

test('a surface whose graph is replaced in place keeps the record and the rows it wore until the new classes landed, then takes both in one follow; the device dropped, none released is kept', () => {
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
  // Held and released again, then the device dropped before a frame read it: no reader after it
  // hears it.
  state.compiled = false
  worn.graph = paint()
  worn.version++
  assert.deepEqual(drawn(worn), now, 'held again')
  state.compiled = true
  table.follow(l)
  table.dispose()
  assert.equal(releasedOf(table), undefined, 'the device dropped: none kept')
})

// A hold that ends on a program the device refused keeps the program its rows wore, and writes
// every other value with it: the write that moved it, and every write after, never held again for
// the refused one. Once the marks are lifted, the record is read again and moves onto its graph's
// program as a write in place does. Before, the write that moved it was taken as read and lost, and
// every later write held again for the refused program, then ended unwritten.
test('a hold ended on a refused program keeps the program worn and writes every value with it; the marks lifted, it moves onto its own', () => {
  const { table, state, l, drawn, thickness } = recordAndRows()
  const worn = wearing(paint())
  const tinted = programId(worn)
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted })
  worn.graph = paint(3)
  worn.thickness = 0.5
  worn.version++
  const noisy = programId(worn)
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted }, 'held')
  state.refused = true
  table.follow(l)
  assert.equal(table.holding, false, 'the hold ends')
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted }, 'on the program worn')
  assert.equal(thickness(worn), 0.5, 'the values the write brought written with it')
  assert.deepEqual(releasedOf(table), [worn], 'released')
  worn.thickness = 0.75
  worn.version++
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted })
  assert.equal(table.holding, false, 'a later write is not held for the refused program')
  assert.equal(thickness(worn), 0.75, 'it is written')
  assert.deepEqual(
    table.keptPrograms.map(({ id }) => id),
    [tinted],
    'the program kept worn',
  )
  // The device's refusal lifted: the record read again at the next follow.
  state.refused = false
  table.rereadAccepted()
  table.follow(l)
  assert.equal(table.holding, true, 'held for the program its graph compiles to')
  assert.deepEqual(table.keptPrograms, [], 'none kept worn any more')
  state.compiled = true
  table.follow(l)
  assert.deepEqual(drawn(worn), { rows: noisy, record: noisy }, 'moved onto it once landed')
  assert.equal(thickness(worn), 0.75)
})

// One write in place replaces the graph, whose program the device refuses, and draws both sides, as
// an editor replacing a material does: the hold moves onto the program worn, whose two-sided class
// was never asked — the classes gathered were the refused program's. (Vertex colours would move
// none: a row that wears a graph reads them through it, `wearGraph`.) Before, the hold ended at
// once: the rows moved into a class not compiled yet.
test('a hold ended on a refused program waits for the classes the program worn moves into with the other values the write brought', () => {
  const { table, state, l, drawn } = recordAndRows()
  const worn = wearing(paint())
  const tinted = programId(worn)
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted })
  worn.graph = paint(3)
  worn.side = 'double'
  worn.version++
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted }, 'held')
  const told = state.asked.length
  /** Whether `worn`'s rows draw both sides. */
  const twoSided = () => (table.surface(worn, l).row.bits & FLAG_DOUBLE) !== 0
  state.refused = true
  table.follow(l)
  assert.equal(table.holding, true, 'held on: the two-sided class of the program worn')
  assert.ok(state.asked.length > told, 'its move onto the program worn told')
  assert.equal(twoSided(), false, 'its rows as worn')
  assert.equal(releasedOf(table), undefined, 'none released')
  state.compiled = true
  table.follow(l)
  assert.equal(table.holding, false, 'the hold ends once it landed')
  assert.deepEqual(drawn(worn), { rows: tinted, record: tinted }, 'on the program worn')
  assert.equal(twoSided(), true, 'drawn on both sides')
  assert.deepEqual(releasedOf(table), [worn], 'released')
})

// A wearer first read while its record is held takes into its rows the program the write brings
// (`refresh`). The wearers from before collected, the hold then moved onto the program worn: that
// program is the one its record was last written for (`GraphBlock.program`). Before, it was read
// from the first wearer's rows left — the newcomer's, the program the write brought — and the
// record and every row were written with it.
test('a hold moved onto the program worn keeps the one its record was written for, though only a wearer first read during the hold is left', async () => {
  const { table, state, l, drawn } = recordAndRows()
  const plain = wearing(paint())
  const tinted = programId(plain)
  const variant = (vertexColors: boolean) =>
    surfaceVariant(plain, new Map(), { vertexColors, flatShading: !vertexColors, twoSided: false })
  /** `graph` written on `surface` in place, then read. */
  const write = (surface: PageSurface, graph: ReturnType<typeof paint>) => {
    surface.graph = graph
    surface.version++
    return drawn(surface)
  }
  // The wearer from before, the first its material's record holds: let go below.
  const gone = new WeakRef(variant(true))
  assert.deepEqual(drawn(gone.deref()!), { rows: tinted, record: tinted })
  assert.deepEqual(write(gone.deref()!, paint(3)), { rows: tinted, record: tinted }, 'held')
  // A wearer first read during the hold takes the program the write brings into its rows.
  const late = variant(false)
  late.graph = paint(3)
  const noisy = programId(late)
  assert.deepEqual(drawn(late), { rows: noisy, record: tinted }, 'first read during the hold')
  // The first graph written back on both: the newcomer's rows alone move, the wearer from before
  // waited on no more.
  write(late, paint())
  write(gone.deref()!, paint())
  assert.equal(table.holding, true, 'held for the newcomer')
  // The moves told keep their surfaces: let go with the wearer.
  state.asked.length = 0
  assert.ok(await collectUntil(() => !gone.deref(), 10), 'the wearer from before collected')
  // Where the newcomer moves refused, its classes compiled: the hold ends on the program worn.
  state.refused = true
  state.compiled = true
  table.follow(l)
  assert.equal(table.holding, false, 'the hold ended')
  assert.deepEqual(
    drawn(late),
    { rows: tinted, record: tinted },
    'on the program its record was written for',
  )
})

// A hold moved onto the program worn (`acceptHold`) that still waits on the classes that program
// moves into is asked at each follow only whether they landed (`holdLanded`), as any hold is. Before,
// a hold whose waits still named the refused program — a wearer first read during the hold wears it
// in its rows; here the classes say every program refused — moved onto the program worn again at
// each follow, every wearer read ahead anew.
test('a hold moved onto the program worn moves once, each follow after asking only whether its classes landed', () => {
  const { table, state, l, drawn } = recordAndRows()
  const worn = wearing(paint())
  drawn(worn)
  worn.graph = paint(3)
  worn.side = 'double'
  worn.version++
  drawn(worn)
  state.refused = true
  table.follow(l)
  assert.equal(table.holding, true, 'held on: the two-sided class of the program worn')
  const asked = state.asked.length
  for (let frame = 0; frame < 3; frame++) table.follow(l)
  assert.equal(state.asked.length, asked, 'no wearer read ahead again')
  state.compiled = true
  table.follow(l)
  assert.equal(table.holding, false, 'the hold ends once they landed')
})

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
