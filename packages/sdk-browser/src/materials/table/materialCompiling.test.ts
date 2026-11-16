// A surface read wearing a graph while the material graph's compiler is absent (`awaitCompiler`,
// `materialHold.ts`): first read or written in place, it is read at once as one with no graph — no
// record held, every other value it brings taken —, and written again at the first follow after the
// compiler arrived — held there as any write in place is while its classes compile — and handed as
// released once its rows took the values, as at a hold's end. No fixture holds the compiler here:
// the family is the test's own (`servedFamily`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { createMaterialTable } from './materialTable.ts'
import { F, landWhenTold, layers, lit, sentWords } from './materialTable.fixture.ts'
import { gcOf } from '../../../../sdk-core/src/runtime/collect.fixture.ts'
import { MATERIAL_RECORD_WORDS } from './materialLayout.ts'
import type { PageSurface } from '../../geometry/pages/surface.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import { surfaceVariant } from '../../geometry/pages/surfaceVariant.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { tinted } from '../graph/tinted.fixture.ts'
import { servedFamily } from '../../frame/slots/passSlot.fixture.ts'

/** What a surface with no graph shows: no program on its rows, no block of values on its record. */
const PLAIN = { rows: undefined, block: false }

/** A table on a fake device, the family of the compiler served behind a gate; what its record of a
 *  surface and the rows it wears name of a graph, and the base colour of its record, read once
 *  uploaded; the surfaces it hands as released now (`followReleased`). */
function compilingTable() {
  const served = servedFamily('materialGraph', () => import('../graph/graphCode.ts'))
  const { device, textureWrites } = fakeDevice()
  const table = createMaterialTable()
  const l = layers()
  const read = (surface: PageSurface) => {
    const seen = table.surface(surface, l)
    table.viewFor(device)
    const words = sentWords(textureWrites),
      at = seen.rank * MATERIAL_RECORD_WORDS
    const color = [...new Float32Array(words.buffer).slice(at, at + 3)]
    return { rows: seen.row.graph?.id, block: words[at + F.graph] > 0, color }
  }
  const released = () => {
    let handed: object[] = []
    table.followReleased((_: undefined, surfaces) => void (handed = [...surfaces]), undefined)
    return handed
  }
  /** The compiler let through and arrived. */
  const arrived = async () => {
    served.open()
    await served.demand.settled()
    assert.equal(served.demand.arrived, true)
  }
  return { served, table, l, read, released, arrived }
}

test('a graph written in place while the compiler is absent is read at once as no graph, a colour written with it drawn now; once it arrived its rows wait for its classes, then take it, released once', async () => {
  const { served, table, l, read, released, arrived } = compilingTable()
  try {
    const classes = landWhenTold(table)
    const surface = G.standardSurface({ color: 0xff0000 })
    assert.deepEqual(read(surface), { ...PLAIN, color: [1, 0, 0] })
    // Its journal opened: the writes from now on are heard.
    table.follow(l)
    Object.assign(surface, { graph: tinted(), baseColor: [0, 1, 0] })
    surfaceWritten(surface)
    table.follow(l)
    const green = { ...PLAIN, color: [0, 1, 0] }
    assert.deepEqual(read(surface), green, 'read now as no graph: its colour drawn, nothing held')
    assert.equal(served.asked(), 1, 'the compiler asked')
    assert.equal(classes.asked.length, 0, 'no class asked of a graph not compiled')
    await arrived()
    assert.equal(table.follow(l), false, 'arrived: held now as its classes compile')
    assert.equal(classes.asked.length, 1, 'its move told once')
    assert.deepEqual(read(surface), green)
    assert.deepEqual(released(), [], 'none released while held')
    classes.compiled = true
    assert.equal(table.follow(l), true, 'its rows written once its classes landed')
    const now = read(surface)
    assert.ok(now.rows !== undefined && now.block, 'the record and the rows of its graph')
    assert.deepEqual(released(), [surface], 'released once')
    assert.deepEqual(released(), [])
  } finally {
    served.restore()
  }
})

test('a surface first read while the compiler is on its way is read as one with no graph, and written with it once it arrived, released once', async () => {
  const { served, table, l, read, released, arrived } = compilingTable()
  try {
    const surface = G.standardSurface({ graph: tinted() })
    const { rows, block } = read(surface)
    assert.deepEqual({ rows, block }, PLAIN, 'no program: drawn as a surface with no graph')
    assert.equal(served.asked(), 1, 'the compiler asked')
    // Its first read followed: nothing of it is written again before the compiler arrived.
    table.follow(l)
    assert.equal(table.follow(l), false, 'nothing to write before it arrived')
    await arrived()
    assert.equal(table.follow(l), true, 'written again once it arrived: its rows move')
    const now = read(surface)
    assert.ok(now.rows !== undefined && now.block, 'the record and the rows of its graph')
    assert.deepEqual(released(), [surface], 'released once: the scene moved in place')
    assert.deepEqual(released(), [])
  } finally {
    served.restore()
  }
})

/** `plain` and three variants of it, each its own surface over its material's one record. */
const wearersOf = (plain: PageSurface) => [
  plain,
  ...[
    { vertexColors: true, flatShading: false, twoSided: false },
    { vertexColors: false, flatShading: true, twoSided: false },
    { vertexColors: false, flatShading: false, twoSided: true },
  ].map((variant) => surfaceVariant(plain, new Map(), variant)),
]

/** How many times the versions of `surfaces` are read from now: once a write of one of them
 *  (`refresh`), and by nothing else a follow with no write heard does. */
function versionReads(surfaces: PageSurface[]) {
  const reads = { count: 0 }
  for (const surface of surfaces) {
    let version = surface.version
    Object.defineProperty(surface, 'version', {
      get: () => (reads.count++, version),
      set: (value: number) => void (version = value),
      configurable: true,
      enumerable: true,
    })
  }
  return reads
}

test("a record its material and its variants share, held at the compiler's arrival, reads its wearers once, not once a wearer; all released once its classes landed", async () => {
  const { table, l, read, released, arrived, served } = compilingTable()
  try {
    const wearers = wearersOf(G.standardSurface({ graph: tinted() }))
    for (const surface of wearers) assert.equal(read(surface).rows, undefined, 'no program yet')
    table.follow(l)
    const classes = landWhenTold(table)
    await arrived()
    assert.equal(table.follow(l), false, 'arrived: held as their classes compile')
    assert.equal(classes.asked.length, wearers.length, 'each wearer told once')
    assert.deepEqual(released(), [], 'none released while held')
    classes.compiled = true
    assert.equal(table.follow(l), true, 'their rows written once their classes landed')
    assert.deepEqual(new Set(released()), new Set(wearers), 'each released once')
    for (const surface of wearers) assert.ok(read(surface).rows !== undefined, 'its graph worn')
  } finally {
    served.restore()
  }
})

test("a record its material and its variants share, whose hold ends at the compiler's arrival, writes each wearer once: the hold's end wrote them all", async () => {
  const { table, l, read, released, arrived, served } = compilingTable()
  try {
    const wearers = wearersOf(G.standardSurface({ graph: tinted() }))
    for (const surface of wearers) read(surface)
    table.follow(l)
    const classes = landWhenTold(table)
    // A cutoff written on the material, so on each of its variants: their rows move class.
    for (const surface of wearers) {
      surface.alphaTest = 0.5
      surfaceWritten(surface)
    }
    table.follow(l)
    assert.ok(classes.asked.length > 0, 'held: its move told')
    assert.deepEqual(released(), [], 'none released while held')
    classes.compiled = true
    const reads = versionReads(wearers)
    await arrived()
    assert.equal(table.follow(l), true, 'their rows written at the arrival')
    assert.equal(reads.count, wearers.length, 'each wearer written once')
    assert.deepEqual(new Set(released()), new Set(wearers), 'each released once')
    for (const surface of wearers) assert.ok(read(surface).rows !== undefined, 'its graph worn')
  } finally {
    served.restore()
  }
})

test("a wearer read after one the collector took is written at the compiler's arrival all the same, released once", async () => {
  const { table, l, read, released, arrived, served } = compilingTable()
  try {
    const collect = gcOf()
    const plain = G.standardSurface({ graph: tinted() })
    const variant = (vertexColors: boolean) =>
      surfaceVariant(plain, new Map(), { vertexColors, flatShading: !vertexColors, twoSided: false })
    // The first wearer read, then let go: the record's list of wearers holds it first.
    const gone = new WeakRef(variant(true))
    read(gone.deref()!)
    const kept = variant(false)
    for (const surface of [plain, kept]) read(surface)
    table.follow(l)
    for (let round = 0; round < 10 && gone.deref(); round++) {
      collect()
      await new Promise((settled) => setTimeout(settled, 0))
    }
    assert.equal(gone.deref(), undefined, 'the first wearer collected')
    // Their classes compiled already: the arrival's write holds nothing, and reads every wearer.
    landWhenTold(table).compiled = true
    await arrived()
    assert.equal(table.follow(l), true, 'written once it arrived')
    assert.deepEqual(new Set(released()), new Set([plain, kept]), 'each released once')
    for (const surface of [plain, kept]) assert.ok(read(surface).rows !== undefined, 'its graph worn')
  } finally {
    served.restore()
  }
})

test('a surface read wearing a graph while the compiler is absent, then let go, is collected: its rank goes to the next surface', async () => {
  const { served, table, l } = compilingTable()
  try {
    const collect = gcOf()
    assert.equal(table.surface({ ...lit(), graph: tinted() }, l).rank, 0)
    assert.equal(served.asked(), 1, 'it waits for the compiler')
    // Every later surface stays held to the end: the first is the only one the collector may take.
    const held = [lit()]
    assert.equal(table.surface(held[0], l).rank, 1)
    let taken = false
    for (let round = 0; round < 10 && !taken; round++) {
      collect()
      await new Promise((settled) => setTimeout(settled, 0))
      held.push(lit())
      taken = table.surface(held.at(-1)!, l).rank === 0
    }
    assert.ok(taken, 'collected: the wait for the compiler kept nothing of it')
  } finally {
    served.restore()
  }
})
