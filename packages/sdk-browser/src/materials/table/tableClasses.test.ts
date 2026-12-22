// The classes a value written in place moves a surface's rows into are read on each geometry the
// census counts it worn on, worn row against the row ahead (`sessionClasses`): only a class its
// rows do not draw under yet is waited on, its pipeline started — never asked —, a displaced one
// where the scene tessellates; none where its rows keep theirs. One table of moves, each one the
// class without geometry does not show.
import '../graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { sessionClasses, type TableRasters } from './tableClasses.ts'
import { createMaterialTable } from './materialTable.ts'
import { NO_RASTERS } from '../graph/graphRasters.ts'
import type { MaterialSurface } from './materialRecord.ts'
import { swapsSettled } from '../../lighting/deferred/compileLedger.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDeviceCore.ts'
import { landWhenTold, layers, settledNow } from './materialTable.fixture.ts'
import { programId } from './materialHeld.fixture.ts'
import { noiseGraph } from '../graph/tinted.fixture.ts'
import { createShadeCensus } from '../../visibility/passes/shadeCensus.ts'
import { rowFlags, surfaceRow, type SurfaceRow } from '../../geometry/rows/surfaceRow.ts'
import { emptyGeometryBlock, type GeometryBlock } from '../../geometry/rows/page/pageRowMaterial.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { surfaceOf, type PageSurface } from '../../geometry/pages/surface.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { Texture as WorldTexture } from '../../../../sdk-core/src/world/texture/texture.ts'
import type { Texture } from '../../../../sdk-core/src/texture/contract.ts'
import type { SurfaceDisplacement } from '../../visibility/materialType.ts'

type Layers = ReturnType<typeof layers>

/** A block of a triangle's three vertices, uv and normals, and `more` besides. */
const blockWith = (more: Partial<GeometryBlock>): GeometryBlock => ({
  ...emptyGeometryBlock(),
  ...{ count: 3, hasUv: true, hasNormal: true },
  ...more,
})

/**
 * `surface` worn by one page on a geometry of block `block`, its census taken over `l`, and the
 * session's classes as the table asks them (`sessionClasses`) under the session's `context`, each
 * pipeline still compiling, every start noted by kind and key.
 */
function wornOn(
  surface: PageSurface,
  block: GeometryBlock,
  l: Layers,
  context = {},
  rasters: TableRasters = HELD,
) {
  const attributes = {}
  const census = createShadeCensus(
    [{ material: surface, attributes, transparent: false } as unknown as PageRec],
    new Map([[attributes, block]]),
    l,
  )
  const started: string[] = []
  const pipe = (kind: string) => (key: number) => ({
    start() {
      started.push(`${kind} ${key}`)
      return this
    },
    pending: true,
  })
  const shadeClasses = {
    ...{ of: pipe('class'), displaced: pipe('displaced') },
    imprints: (): unknown => shadeClasses,
  }
  const vis = { shadeClasses, shadeCensus: census, rasters: NO_RASTERS }
  const rt = { vis, context, gpu: {}, run: {} } as unknown as WebgpuPagesRuntime
  // The rasters hold every program unless the test says (`rasters`).
  return { classes: sessionClasses(rt, rasters), started }
}

/** Rasters that hold every program, none refused. */
const HELD: TableRasters = { held: () => true, refused: () => false }

/** A surface, its rows worn and ahead read through `l`. */
type Move = (l: Layers) => { surface: PageSurface; worn: SurfaceRow; ahead: SurfaceRow }

/** Each move a value written in place makes on a surface's rows, and the geometries it is read on:
 *  whether the rows' class moves there, and whether into a displaced one. */
const MOVES: {
  what: string
  move: Move
  on: { block: Partial<GeometryBlock>; moves: boolean; displaced: boolean }[]
}[] = [
  {
    what: 'vertex colours',
    move: (l) => {
      const surface = surfaceOf(G.standardSurface())
      const ahead = surfaceRow({ ...surface, vertexColors: true }, l)
      return { surface, worn: surfaceRow(surface, l), ahead }
    },
    on: [
      { block: { hasColor: true }, moves: true, displaced: false },
      { block: {}, moves: false, displaced: false },
    ],
  },
  {
    what: 'a second UV set',
    move: (l) => {
      const tex = new WorldTexture()
      const surface = surfaceOf(G.standardSurface({ map: tex }))
      l.mapLayer.set(tex as unknown as Texture, 3)
      tex.channel = 0
      const worn = surfaceRow(surface, l)
      tex.channel = 1
      return { surface, worn, ahead: surfaceRow(surface, l) }
    },
    on: [
      { block: { hasExtraUv: true }, moves: true, displaced: false },
      { block: {}, moves: false, displaced: false },
    ],
  },
  {
    // A displacement moves no class feature: its class is the same, displaced on any geometry. A
    // surface keeps its height map only beside a displacement (`surfaceRecord.ts`): a write in
    // place brings both.
    what: 'a displacement',
    move: (l) => {
      const height = { channel: 0 } as Texture
      l.dataLayer.set(height, 6)
      const surface = surfaceOf(G.standardSurface())
      const displacement: SurfaceDisplacement = { magnitude: 1, center: 0, fade: null }
      const ahead = surfaceRow({ ...surface, displacementMap: height, displacement }, l)
      return { surface, worn: surfaceRow(surface, l), ahead }
    },
    on: [{ block: {}, moves: false, displaced: true }],
  },
]

test('a surface whose rows move in place waits on the classes they take on each geometry it is worn on, alone, each started', () => {
  for (const { what, move, on } of MOVES)
    for (const { block: attributes, moves, displaced } of on) {
      const l = layers()
      const { surface, worn, ahead } = move(l)
      const block = blockWith(attributes)
      const { classes, started } = wornOn(surface, block, l)
      const waits = {
        keys: [] as number[],
        displaced: [] as number[],
        lit: 0,
        layer: false,
        surfaces: [],
      }
      classes.added(surface, worn, ahead, waits)
      const key = rowFlags(ahead, block, undefined).classKey,
        named = `${what} on ${JSON.stringify(attributes)}`
      assert.deepEqual(
        waits,
        {
          keys: moves ? [key] : [],
          displaced: displaced ? [key] : [],
          lit: 0,
          layer: false,
          surfaces: [],
        },
        named,
      )
      assert.equal(classes.landed(waits), !moves && !displaced, `${named}: landed`)
      const kinds = [...(moves ? ['class'] : []), ...(displaced ? ['displaced'] : [])]
      assert.deepEqual(
        started,
        kinds.map((kind) => `${kind} ${key}`),
        `${named}: only the pipelines it takes started`,
      )
    }
})

test('a class the rows draw under already is not waited on, nor one waited on already', () => {
  const l = layers()
  const { surface, worn, ahead } = MOVES[0].move(l)
  const { classes } = wornOn(surface, blockWith({ hasColor: true }), l)
  const waits = { keys: [] as number[], displaced: [] as number[], lit: 0, layer: false }
  classes.added(surface, worn, worn, waits)
  assert.deepEqual(waits.keys, [], 'rows that keep their class wait on none')
  classes.added(surface, worn, ahead, waits)
  classes.added(surface, worn, ahead, waits)
  assert.equal(waits.keys.length, 1, 'a class waited on once')
})

test('the displacement module off, a displaced class is waited on and started by none: nothing tessellates', () => {
  const l = layers()
  const { surface, worn, ahead } = MOVES.find(({ what }) => what === 'a displacement')!.move(l)
  const context = { displacementGate: { drawn: false } }
  const { classes, started } = wornOn(surface, blockWith({}), l, context)
  const waits = {
    keys: [] as number[],
    displaced: [] as number[],
    lit: 0,
    layer: false,
    surfaces: [],
  }
  classes.added(surface, worn, ahead, waits)
  assert.equal(waits.displaced.length, 1, 'the class the rows ahead take, noted')
  assert.equal(classes.landed(waits), true, 'off: no displaced pipeline waited on')
  assert.deepEqual(started, [], 'off: none started')
  context.displacementGate.drawn = true
  assert.equal(classes.landed(waits), false, 'on: its displaced pipeline waited on')
})

// A graph written in place brings a program the rasters may lack: a row that carried it would be
// drawn without its cutout, and a class of it made over them would lack its offset. Its classes
// are started once the rasters hold it (`graphRastersHeld`), the set found holding it read once.
test('a surface whose graph’s program the rasters lack waits for them, no class started before', () => {
  const l = layers()
  const { surface, worn, ahead } = MOVES[0].move(l)
  let held = false,
    asked = 0
  const rasters = { held: () => (asked++, held), refused: () => false }
  const { classes, started } = wornOn(surface, blockWith({ hasColor: true }), l, {}, rasters)
  const waits = {
    keys: [] as number[],
    displaced: [] as number[],
    lit: 0,
    layer: false,
    surfaces: [surface as unknown as MaterialSurface],
  }
  classes.added(surface, worn, ahead, waits)
  assert.equal(classes.landed(waits), false, 'the rasters lack its program')
  assert.deepEqual(started, [], 'no class started before the rasters hold its program')
  held = true
  assert.equal(classes.landed(waits), false, 'its class compiles')
  assert.equal(started.length, 1, 'started once the rasters hold its program')
  classes.landed(waits)
  assert.equal(asked, 2, 'the set found holding it is not read again')
})

// A graph written in place onto a program the device refused (`TableClasses.refused`) ends its
// record's hold on the values it wore — the last graph, drawn whole —, a join waiting on it woken,
// the hold never asked again. Before, it stayed held for the session's life: every program it ever
// wore kept in every later set, its atlas slots and its wearers kept.
test('a hold waiting on a program the device refused ends on the values its record wore', async () => {
  const l = layers()
  const table = createMaterialTable()
  const told = landWhenTold(table)
  const worn = surfaceOf(G.standardSurface({ graph: noiseGraph(2) }))
  const before = programId(worn)
  assert.equal(table.surface(worn, l).row.graph?.id, before)
  worn.graph = noiseGraph(3)
  worn.version++
  assert.equal(table.surface(worn, l).row.graph?.id, before, 'held: its rows wear the graph worn')
  assert.equal(table.holding, true)
  const join = table.holdEnds([worn])!
  told.refused = true
  table.follow(l)
  assert.equal(table.holding, false, 'the hold ends')
  assert.equal(await settledNow(join), true, 'what waited on it wakes')
  assert.equal(table.surface(worn, l).row.graph?.id, before, 'on the values it wore')
  const asked = told.landedAsked
  table.follow(l)
  assert.equal(told.landedAsked, asked, 'never asked again')
})

test('a write held on its classes has each followed on the ledger, the imprints’ twin too: a page’s read waits for them', async () => {
  const { device } = fakeDevice()
  const land: (() => void)[] = []
  const program = () => {
    const compile = new Promise<void>((done) => land.push(done))
    return { start() {}, ready: false, pending: true, prepare: () => compile }
  }
  const image = program(),
    imprint = program()
  const shadeClasses = { of: () => image, imprints: () => ({ of: () => imprint }) }
  const run = { gate: { resourcesChanged() {} } }
  const rt = { vis: { shadeClasses }, context: {}, gpu: { device }, surfaceAtlas: {}, run }
  const { landed } = sessionClasses(rt as unknown as WebgpuPagesRuntime, HELD)
  assert.equal(landed({ keys: [1], displaced: [], lit: 0, layer: false, surfaces: [] }), false)
  let read = false
  void swapsSettled(device)!.then(() => (read = true))
  land[0]()
  await new Promise((done) => setImmediate(done))
  assert.equal(read, false, 'the imprints’ class still compiles')
  land[1]()
  await swapsSettled(device)
  assert.equal(read, true)
})
