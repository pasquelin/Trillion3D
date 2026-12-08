// An object enters the GPU scene once the pipelines of its classes are compiled, the image's and the
// imprints' (`classGate.ts`), its graphs' among them (`../../session/world/restyleNextFrame.test.ts`).
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { compiledClasses, joiningClasses, objectClassesCompiled } from './classGate.ts'
import { createMaterialTable } from '../../materials/table/materialTable.ts'
import { landWhenTold, layers, settledNow } from '../../materials/table/materialTable.fixture.ts'
import {
  graphRastersOf,
  NO_RASTERS,
  noRefusals,
  refuseVerdict,
} from '../../materials/graph/graphRasters.ts'
import { GRAPHS_REFUSED } from '../../frame/prepare/lateGraphs.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import { surfaceOf } from '../../geometry/pages/surface.ts'
import { surfaceWritten } from '../../geometry/pages/surfaceWrites.ts'
import { surfaceVariant } from '../../geometry/pages/surfaceVariant.ts'
import { emptyGeometryBlock } from '../../geometry/rows/page/pageRowMaterial.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import * as G from '../../scene/host/graph/graph.fixture.ts'

/** A class pipeline whose compile the test lands or refuses. */
function pending() {
  let land!: () => void, refuse!: (error: Error) => void
  const promise = new Promise<void>((resolve, reject) => ((land = resolve), (refuse = reject)))
  return { prepare: () => promise, land, refuse }
}
const setOf = (made: Map<number, ReturnType<typeof pending>>) => ({
  of: (key: number) => {
    if (!made.has(key)) made.set(key, pending())
    return made.get(key)!
  },
})

/** A source of one page wearing `surface` about to join a runtime whose records `table` holds over
 *  `maps`, its classes made by `shadeClasses`: no graph output held, none refused yet. */
function joiningOf(
  table: ReturnType<typeof createMaterialTable>,
  maps: ReturnType<typeof layers>,
  surface: unknown,
  shadeClasses: object,
) {
  const attributes = {}
  const pages = [{ material: surface, attributes, transparent: false } as unknown as PageRec]
  const block = { ...emptyGeometryBlock(), count: 3, hasNormal: true, hasColor: true }
  const vis = {
    ...maps,
    shadeClasses,
    materialTable: table,
    rasters: NO_RASTERS,
    rastersRefused: noRefusals(),
    geometryBlocks: new Map([[attributes, block]]),
    writesEmissiveAo: false,
  }
  const rt = { vis, gpu: { device: {} }, context: {} } as unknown as WebgpuPagesRuntime
  return { rt, pages }
}

/** Rasters that prepare at once, each key asked of them kept in `asked`. */
const preparedAsking = (asked: number[]) => ({
  of: (key: number) => (asked.push(key), { prepare: () => Promise.resolve() }),
  displaced: () => ({ prepare: () => Promise.resolve() }),
})

test("an object whose class compiles has not entered: it does, with its imprints, once the image's and the imprints' class landed", async () => {
  const image = new Map<number, ReturnType<typeof pending>>(),
    imprints = new Map<number, ReturnType<typeof pending>>()
  const classes = { ...setOf(image), imprints: () => setOf(imprints) } as never
  let entered = false
  const gate = compiledClasses(classes, [5, 9], true).then(() => (entered = true))
  await Promise.resolve()
  assert.equal(entered, false, 'no placement, no caster, no imprint yet')
  assert.deepEqual([...image.keys()], [5, 9])
  assert.deepEqual([...imprints.keys()], [5, 9], "the imprints' twin is asked too")
  image.get(5)!.land()
  image.get(9)!.land()
  imprints.get(5)!.land()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(entered, false, 'a class of the imprints still compiles')
  imprints.get(9)!.land()
  await gate
  assert.equal(entered, true, 'it enters at the arrival')
})

test('a session without a cache asks no imprint; a refused compile does not keep the object out for ever', async () => {
  const image = new Map<number, ReturnType<typeof pending>>()
  let twinAsked = false
  const classes = {
    ...setOf(image),
    imprints: () => ((twinAsked = true), setOf(new Map())),
  } as never
  const gate = compiledClasses(classes, [3], false)
  image.get(3)!.refuse(new Error('REFUSED'))
  await gate
  assert.equal(twinAsked, false, 'no cache, no imprint')
  assert.equal(
    await compiledClasses(undefined, [3], true),
    undefined,
    'no class set: nothing to wait for',
  )
})

test('an object that brings the first surface that emits or occludes joins with the set writing that layer, the session’s classes with its own', () => {
  const layered = { name: 'layered' }
  const session = { name: 'plain', withEmissiveAo: () => layered }
  const vis = { shadeClasses: session, shadeCensus: { keys: [1, 2] }, writesEmissiveAo: false }
  assert.deepEqual(
    joiningClasses(vis as never, { keys: [2, 7], emits: true }, [4]),
    { classes: layered, keys: [1, 2, 7], displaced: [4] },
    'every class the frame entry that hears it switches to, compiled before it enters',
  )
  assert.deepEqual(
    joiningClasses(vis as never, { keys: [7], emits: false }, [4]),
    { classes: session, keys: [7], displaced: [] },
    'one that emits nothing joins with its own classes',
  )
  assert.deepEqual(
    joiningClasses({ ...vis, writesEmissiveAo: true } as never, { keys: [7], emits: true }, [4]),
    { classes: session, keys: [7], displaced: [] },
    'a set that writes the layer already: its own classes in it',
  )
})

test('an object whose displaced surfaces draw under a class joins once its displaced pipeline compiled: no class of it turns the tessellation off', () => {
  const layered = { name: 'layered' }
  const session = { name: 'plain', withEmissiveAo: () => layered }
  const vis = { shadeClasses: session, shadeCensus: { keys: [1, 2] }, writesEmissiveAo: false }
  assert.deepEqual(
    joiningClasses(vis as never, { keys: [7], emits: false }, [4], [7]),
    { classes: session, keys: [7], displaced: [7] },
    'its own displaced class, in the session’s set',
  )
  assert.deepEqual(
    joiningClasses(vis as never, { keys: [4, 7], emits: true }, [4], [4, 7]),
    { classes: layered, keys: [1, 2, 4, 7], displaced: [4, 7] },
    'with the set writing the layer: the image’s displaced classes and its own, each once',
  )
})

test('an object that joins with the set writing the layer waits for the displaced classes the image tessellates too', async () => {
  const image = new Map<number, ReturnType<typeof pending>>(),
    displaced = new Map<number, ReturnType<typeof pending>>()
  const classes = {
    ...setOf(image),
    displaced: (key: number) => setOf(displaced).of(key),
  } as never
  let entered = false
  const gate = compiledClasses(classes, [5], false, [4]).then(() => (entered = true))
  await Promise.resolve()
  assert.deepEqual([...displaced.keys()], [4], 'its displaced twin is asked')
  image.get(5)!.land()
  await Promise.resolve()
  await Promise.resolve()
  assert.equal(entered, false, 'a displaced class still compiles')
  displaced.get(4)!.land()
  await gate
  assert.equal(entered, true, 'it enters once every class the switch binds landed')
})

test('a source wearing a record a value written in place holds reads its classes once the hold ended, and joins once they compiled', async () => {
  const table = createMaterialTable()
  const told = landWhenTold(table)
  const maps = layers()
  const plain = surfaceOf(G.basicSurface())
  table.surface(plain, maps)
  table.follow(maps)
  // A cutoff set in place: its rows move into the masked class, which compiles.
  plain.alphaTest = 0.5
  surfaceWritten(plain)
  table.follow(maps)
  // A mesh with vertex colours joins wearing the material: its variant reads the record held.
  const coloured = surfaceVariant(plain, new Map(), {
    ...{ vertexColors: true, flatShading: false, twoSided: false },
  })
  const asked: number[] = []
  const { rt, pages } = joiningOf(table, maps, coloured, preparedAsking(asked))
  const gate = objectClassesCompiled(rt, pages)
  assert.equal(await settledNow(gate), false, 'it waits on the hold')
  assert.deepEqual(
    asked,
    [],
    'no class read while the hold stands: its rows would read the record worn',
  )
  told.compiled = true
  table.follow(maps)
  // The gate itself: it opens once the hold ended and its classes compiled.
  await gate
  assert.ok(asked.length > 0, 'its classes compiled after the hold')
})

// A source wearing a graph whose program the device refused to make the rasters' modules of is
// refused its entry by name at once (`graphsRefused`), no class compiled: never entering without
// its cutout, nor waiting on the hold of its record, which ends only at the table's next follow.
test('a source wearing a graph the device refused is refused its entry at once, no class compiled', async () => {
  const table = createMaterialTable()
  landWhenTold(table)
  const maps = layers()
  // A graph cut in `stripes` stripes: a program of its own.
  const cutting = (stripes: number) => {
    const graph = material.graph('surface')
    graph.output('baseColor', graph.constant(1, 0, 0))
    const along = graph.componentMask(graph.texCoord(0), 'r')
    graph.output('opacityMask', graph.frac(graph.multiply(along, graph.constant(stripes))))
    return graph
  }
  const cut = surfaceOf(G.standardSurface({ graph: cutting(2) }))
  table.surface(cut, maps)
  table.follow(maps)
  // Another graph written in place: its record held.
  cut.graph = cutting(3)
  cut.version++
  table.surface(cut, maps)
  assert.equal(table.holding, true)
  const asked: number[] = []
  const { rt, pages } = joiningOf(table, maps, cut, preparedAsking(asked))
  // Its program refused alone, for good, as a rebuild's verdict marks it (`refusedFor`).
  const program = graphRastersOf([cut])
  assert.ok(program.pixelPrograms.length, 'its graph cuts')
  refuseVerdict(rt.vis.rastersRefused, [program], [], program)
  const gate = objectClassesCompiled(rt, pages)
  assert.equal(await settledNow(gate), true, 'it never waits on the hold')
  assert.equal(await gate, GRAPHS_REFUSED, 'refused its entry, by name')
  assert.deepEqual(asked, [], 'no class compiled')
})
