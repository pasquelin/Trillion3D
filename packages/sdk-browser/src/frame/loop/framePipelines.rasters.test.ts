// The modules that hold the session's cutouts and offsets are made again once a graph joins
// (`../prepare/lateGraphs.ts`), over the programs its surfaces wear alone: one a record let go for
// good wore — a graph edited away — is left out then, and a program that leaves makes no module
// again by itself, no frame held for it. Where the set only grew: the visibility and shadow
// rasters held every cutout and offset a page ever edited. After the session's first image the set
// is made aside and swapped in: no frame held, a page's read waiting for it, its landing drawing the
// view again, the set it replaced let go.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { askFramePipelines } from './framePipelines.ts'
import { armed, census, classes } from './framePipelines.fixture.ts'
import { graphRastersOf, holdsPrograms } from '../../materials/graph/graphRasters.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import {
  followGraphRasters,
  GRAPHS_REFUSED,
  graphRastersHeld,
  graphRastersJoined,
  wornWhileJoining,
} from '../prepare/lateGraphs.ts'
import { holdWebgpuFrame } from './hold.ts'
import { drawFinalImage } from './hold.fixture.ts'
import { ensureGpuRaster } from '../render/encodeVisSetup.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
} from '../../lighting/deferred/compileLedger.ts'
import { destroyRetired } from '../../gpu/core/frameRetire.ts'
import type { MaterialGraph } from '../../../../sdk-core/src/world/material/index.ts'
import { SESSION_CLOSED } from '../../placement/engineSceneUpdates.ts'

/** A surface graph cut in `stripes` stripes along its first texture axis: a program of its own. */
function cutOut(stripes: number) {
  const g = material.graph('surface')
  g.output('baseColor', g.constant(1, 0, 0))
  g.output(
    'opacityMask',
    g.frac(g.multiply(g.componentMask(g.texCoord(0), 'r'), g.constant(stripes))),
  )
  return g
}

/** The compiles landed until the rasters' rebuild ended, twenty rounds at most. */
async function rebuilt({ rt, land }: ReturnType<typeof armed>) {
  for (let round = 0; round < 20 && rt.vis.rasterRebuild; round++) await land()
}

test('a graph that joins makes the modules again over the programs worn alone, one edited away left out', async () => {
  const armedRt = armed(),
    { rt } = armedRt
  // The rebuild is said (`material-graph-rasters-late`).
  Object.assign(rt.diag, { engineDiagnostic() {} })
  const scene = census([5])
  const gone = cutOut(2),
    fresh = cutOut(3)
  // The graph edited away, held since the open; its record let go for good.
  const left = { material: { graph: gone }, left: true } as unknown as PageRec
  Object.assign(rt.setup, { allPages: [left] })
  Object.assign(rt.vis, {
    shadeCensus: scene,
    shadeClasses: await classes(armedRt, [5]),
    rasters: graphRastersOf([{ graph: gone }]),
    visBindGroupLayout: {},
  })
  const held = rt.vis.rasters
  scene.moved()
  askFramePipelines(rt)
  assert.equal(rt.vis.rasters, held, 'a program that leaves makes no module again by itself')
  assert.equal(rt.vis.rasterRebuild, undefined, 'and holds no frame')
  scene.surfaces.push({ graph: fresh })
  scene.moved()
  askFramePipelines(rt)
  await rebuilt(armedRt)
  assert.equal(rt.vis.rasterRebuild, undefined)
  assert.deepEqual(
    rt.vis.rasters.pixelPrograms,
    graphRastersOf([{ graph: fresh }]).pixelPrograms,
    'the joined program alone: the one edited away left out',
  )
})

// A source whose join is on its way wears its programs before the catalogue holds its records
// (`wornWhileJoining`): a rebuild another graph's join asks meanwhile keeps them.
test('a rebuild another graph asks keeps the programs of a join on its way', async () => {
  const armedRt = armed(),
    { rt } = armedRt
  // The rebuild is said (`material-graph-rasters-late`).
  Object.assign(rt.diag, { engineDiagnostic() {} })
  const scene = census([5])
  const coming = cutOut(4),
    fresh = cutOut(5)
  Object.assign(rt.vis, {
    shadeCensus: scene,
    shadeClasses: await classes(armedRt, [5]),
    rasters: graphRastersOf([{ graph: coming }]),
    visBindGroupLayout: {},
  })
  const worn = wornWhileJoining(rt, [{ material: { graph: coming } } as unknown as PageRec])
  scene.surfaces.push({ graph: fresh })
  scene.moved()
  askFramePipelines(rt)
  const both = graphRastersOf([{ graph: coming }, { graph: fresh }])
  await rebuilt(armedRt)
  assert.deepEqual(rt.vis.rasters.pixelPrograms, both.pixelPrograms, 'the coming one kept')
  worn()
  assert.equal(rt.vis.rasterRebuild, undefined)
})

// Two joins of one list on their way each hold its programs until their own end
// (`wornWhileJoining`): where the list itself was held, the first join that ended let go of the
// programs the other still brings.
test('of two joins of one list on their way, the first that ends leaves the other holding its programs', async () => {
  const armedRt = armed(),
    { rt } = armedRt
  // The rebuild is said (`material-graph-rasters-late`).
  Object.assign(rt.diag, { engineDiagnostic() {} })
  const scene = census([5])
  const coming = cutOut(6),
    fresh = cutOut(7)
  Object.assign(rt.vis, {
    shadeCensus: scene,
    shadeClasses: await classes(armedRt, [5]),
    rasters: graphRastersOf([{ graph: coming }]),
    visBindGroupLayout: {},
  })
  const pages = [{ material: { graph: coming } } as unknown as PageRec]
  const ended = wornWhileJoining(rt, pages),
    still = wornWhileJoining(rt, pages)
  ended()
  scene.surfaces.push({ graph: fresh })
  scene.moved()
  askFramePipelines(rt)
  const both = graphRastersOf([{ graph: coming }, { graph: fresh }])
  await rebuilt(armedRt)
  assert.deepEqual(rt.vis.rasters.pixelPrograms, both.pixelPrograms, 'the other join’s kept')
  still()
  assert.equal(rt.vis.rasterRebuild, undefined)
})

// After the first image a graph that joins holds no frame: the set in place draws until every
// reader's programs over the new one landed — the raster made over it asks none then —, a page's
// read waits for it, its landing draws a view at rest again, and the raster over the set replaced
// is retired with the image that may still bind it. The set swapped in holds the programs worn alone
// (`liveGraphRasters`): a surface that wore a graph before draws the same program after, by the same
// id — the modules choose a row's program by it (`maskGraphWgsl.ts`) —, one no surface wears left out.
test('a graph that joins after the first image is swapped in, no frame held, the view drawn again once, the old set let go', async () => {
  const armedRt = armed(),
    { rt, device, destroyed } = armedRt
  // The rebuild is said (`material-graph-rasters-late`).
  Object.assign(rt.diag, { engineDiagnostic() {} })
  const scene = census([5])
  const worn = { graph: cutOut(8) },
    gone = { graph: cutOut(12) }
  scene.surfaces.push(worn)
  Object.assign(rt.vis, {
    shadeCensus: scene,
    shadeClasses: await classes(armedRt, [5]),
    rasters: graphRastersOf([worn, gone]),
    visBindGroupLayout: {},
  })
  // The program each surface wears before the swap, by its id.
  const wornBefore = scene.surfaces.map((surface) => graphRastersOf([surface]).pixelPrograms[0])
  Object.assign(rt.gpu, { allocatedSize: [8, 8] })
  Object.assign(rt.layout, { rasterCapacity: 64 })
  const before = rt.vis.rasters
  // The software raster over the set in place, as the frame entry makes it before the first image.
  ensureGpuRaster(rt, device)
  await armedRt.land()
  const raster = rt.vis.gpuRaster!
  askFramePipelines(rt)
  drawFinalImage(rt, device)
  noteFirstImage(device)
  const fresh = cutOut(9)
  scene.surfaces.push({ graph: fresh })
  scene.moved()
  askFramePipelines(rt)
  assert.ok(rt.vis.rasterRebuild, 'the set made aside')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  assert.ok(swapsSettled(device), 'a page’s read does')
  holdWebgpuFrame(rt, device)
  assert.equal(rt.run.heldEmpty, false, 'never held empty: the set in place draws')
  assert.equal(rt.vis.rasters, before, 'the set in place until every reader’s programs landed')
  ensureGpuRaster(rt, device)
  assert.equal(rt.vis.gpuRaster, raster, 'and the raster over it')
  await rebuilt(armedRt)
  assert.equal(rt.vis.rasterRebuild, undefined)
  assert.deepEqual(
    rt.vis.rasters.pixelPrograms,
    graphRastersOf([worn, { graph: fresh }]).pixelPrograms,
    'swapped in: the programs worn alone, the one no surface wears left out',
  )
  const [goneProgram] = graphRastersOf([gone]).pixelPrograms
  assert.ok(
    before.pixelPrograms.some(({ key }) => key === goneProgram.key),
    'held before',
  )
  assert.ok(
    rt.vis.rasters.pixelPrograms.every(({ key }) => key !== goneProgram.key),
    'and left out after',
  )
  assert.equal(wornBefore.length, 1)
  wornBefore.forEach((program, at) => {
    const surface = scene.surfaces[at]
    assert.equal(
      graphRastersOf([surface]).pixelPrograms[0].key,
      program.key,
      'a surface that wore a graph before keeps its program’s id',
    )
    const drawn = rt.vis.rasters.pixelPrograms.find(({ key }) => key === program.key)
    assert.ok(drawn, 'the set swapped in holds it')
    assert.deepEqual(
      drawn,
      before.pixelPrograms.find(({ key }) => key === program.key),
      'and draws the same program after the swap as before',
    )
  })
  assert.equal(rt.vis.rastersAside, undefined)
  assert.equal(holdWebgpuFrame(rt, device), false, 'its landing draws the view again')
  drawFinalImage(rt, device)
  assert.equal(holdWebgpuFrame(rt, device), true, 'once: the view at rest again')
  assert.equal(rt.run.heldEmpty, false)
  ensureGpuRaster(rt, device)
  assert.notEqual(rt.vis.gpuRaster, raster, 'the raster made over the set swapped in')
  assert.equal(pipelinesCompiling(device), false, 'its programs made aside: no frame held')
  assert.equal(destroyed.includes(raster.work), false, 'the old raster retired, not destroyed')
  destroyRetired(device)
  assert.ok(destroyed.includes(raster.work), 'and let go once no image may bind it')
})

// A graph written in place brings a program the rasters lack: the record waits for the set holding
// it (`../../materials/table/materialHold.ts`), made aside with the programs of the set in place —
// the held rows still carry theirs —, no frame held.
test('a graph written in place waits for the rasters holding its program, the set in place keeping the programs the held rows carry', async () => {
  const armedRt = armed(),
    { rt, device } = armedRt
  // The rebuild is said (`material-graph-rasters-late`).
  Object.assign(rt.diag, { engineDiagnostic() {} })
  const surface: { graph: MaterialGraph } = { graph: cutOut(10) }
  Object.assign(rt.vis, {
    shadeCensus: census([5]),
    shadeClasses: await classes(armedRt, [5]),
    rasters: graphRastersOf([surface]),
    visBindGroupLayout: {},
  })
  const before = rt.vis.rasters
  noteFirstImage(device)
  assert.equal(graphRastersHeld(rt, [surface]), true, 'the program worn is held')
  surface.graph = cutOut(11)
  assert.equal(graphRastersHeld(rt, [surface]), false, 'the one written is not')
  assert.equal(pipelinesCompiling(device), false, 'no frame held')
  assert.equal(rt.vis.rasters, before, 'the set in place draws meanwhile')
  await rebuilt(armedRt)
  assert.equal(graphRastersHeld(rt, [surface]), true, 'held once swapped in')
  const keys = rt.vis.rasters.pixelPrograms.map((program) => program.key)
  for (const { key } of before.pixelPrograms)
    assert.ok(keys.includes(key), 'the program the held rows carry is kept')
})

/** `device`'s next `count` shader modules refused, as a device that cannot compile them, every one
 *  by default: the function returned gives it back its own before. */
function refuseModules(device: GPUDevice, count = Infinity) {
  const make = device.createShaderModule.bind(device)
  const restore = () => void (device.createShaderModule = make)
  device.createShaderModule = (descriptor) => {
    if (--count <= 0) restore()
    return {
      ...make(descriptor),
      getCompilationInfo: async () => ({ messages: [{ type: 'error', message: 'refused' }] }),
    } as unknown as GPUShaderModule
  }
  return restore
}

// A set the device refuses to make modules of is kept (`rastersRefused`): a record written in place
// whose programs it holds stays held — its surface drawn whole with its last graph, where letting it
// go drew it without the cutout the set in place lacks —, no rebuild started again at each frame's
// follow, and an object wearing them is refused its entry rather than entering without its cutout;
// a later set swapped in clears the mark.
test('a set the device refused is not made again: the record held for it stays held, an object wearing it refused, until a later set swaps in', async () => {
  const armedRt = armed(),
    { rt, device } = armedRt
  const refusals: unknown[] = []
  Object.assign(rt.diag, {
    engineDiagnostic() {},
    diagnosticFailure: (_name: string, error: unknown) => void refusals.push(error),
  })
  const surface: { graph: MaterialGraph } = { graph: cutOut(13) }
  Object.assign(rt.vis, {
    shadeCensus: census([5]),
    shadeClasses: await classes(armedRt, [5]),
    rasters: graphRastersOf([surface]),
    visBindGroupLayout: {},
  })
  const before = rt.vis.rasters
  noteFirstImage(device)
  const restore = refuseModules(device)
  surface.graph = cutOut(14)
  assert.equal(graphRastersHeld(rt, [surface]), false, 'the set holding it made aside')
  await rebuilt(armedRt)
  assert.equal(refusals.length, 1, 'and refused')
  assert.equal(rt.vis.rasters, before, 'the set in place draws on')
  assert.equal(rt.vis.rastersAside, undefined)
  for (let frame = 0; frame < 3; frame++) {
    assert.equal(graphRastersHeld(rt, [surface]), false, 'the record stays held')
    assert.equal(rt.vis.rasterRebuild, undefined, 'no rebuild started again')
  }
  assert.equal(
    await graphRastersJoined(rt, device, { surfaces: [surface] }),
    GRAPHS_REFUSED,
    'an object wearing it is refused its entry',
  )
  assert.equal(rt.vis.rasters, before, 'never entering over the set lacking its cutout')
  assert.equal(rt.vis.rasterRebuild, undefined)
  restore()
  const later: { graph: MaterialGraph } = { graph: cutOut(15) }
  assert.equal(graphRastersHeld(rt, [later]), false, 'a graph beyond the refused set makes one')
  await rebuilt(armedRt)
  assert.equal(graphRastersHeld(rt, [later]), true, 'swapped in')
  assert.equal(rt.vis.rastersRefused, undefined, 'the mark cleared')
  assert.equal(refusals.length, 1)
})

/** A page of a source about to join, wearing `surface`. */
const pageOf = (surface: { graph: MaterialGraph }) => ({ material: surface }) as unknown as PageRec

// A round refused while a second join put a newer set aside drops its own set alone: the newer one
// is made and swapped in, and each join waits for the rasters holding its programs
// (`graphRastersJoined`), where the refusal dropped the second join's set and it entered over
// rasters lacking its cutout.
test('a refused round leaves the set a later join put aside, each join waiting for the rasters holding its programs', async () => {
  const armedRt = armed(),
    { rt, device } = armedRt
  const refusals: unknown[] = []
  Object.assign(rt.diag, {
    engineDiagnostic() {},
    diagnosticFailure: (_name: string, error: unknown) => void refusals.push(error),
  })
  Object.assign(rt.vis, {
    shadeCensus: census([5]),
    shadeClasses: await classes(armedRt, [5]),
    rasters: graphRastersOf([{ graph: cutOut(16) }]),
    visBindGroupLayout: {},
  })
  noteFirstImage(device)
  const first = { graph: cutOut(17) },
    second = { graph: cutOut(18) }
  const endFirst = wornWhileJoining(rt, [pageOf(first)])
  // The first round's visibility module refused, the device's own given back after it.
  refuseModules(device, 1)
  const one = graphRastersJoined(rt, device, { surfaces: [first] })
  const endSecond = wornWhileJoining(rt, [pageOf(second)])
  const two = graphRastersJoined(rt, device, { surfaces: [second] })
  assert.ok(rt.vis.rastersAside, 'the second join’s set put aside')
  await rebuilt(armedRt)
  await Promise.all([one, two])
  assert.equal(refusals.length, 1, 'the first round refused')
  assert.ok(holdsPrograms(rt.vis.rasters, [first, second]), 'the set put aside after swapped in')
  assert.equal(rt.vis.rastersRefused, undefined, 'and the mark cleared')
  endFirst()
  endSecond()
})

// A join whose rebuild ended over a set that left its programs out — dropped for a set made after,
// over the programs worn alone — follows its graphs again: it never enters over rasters lacking them.
test('a join whose rebuild swapped in a set without its programs waits for the next one holding them', async () => {
  const armedRt = armed(),
    { rt, device } = armedRt
  Object.assign(rt.diag, { engineDiagnostic() {} })
  Object.assign(rt.vis, {
    shadeCensus: census([5]),
    shadeClasses: await classes(armedRt, [5]),
    rasters: graphRastersOf([{ graph: cutOut(19) }]),
    visBindGroupLayout: {},
  })
  noteFirstImage(device)
  const joining = { graph: cutOut(20) },
    other = { graph: cutOut(21) }
  const join = graphRastersJoined(rt, device, { surfaces: [joining] })
  // Another graph's follow, over the programs worn alone: the joining one left out of its set.
  followGraphRasters(rt, device, { surfaces: [other] })
  await rebuilt(armedRt)
  await join
  assert.ok(
    holdsPrograms(rt.vis.rasters, [joining]),
    'it entered over rasters holding its programs',
  )
})

// A session closed while a join waits for its rebuild ends the join at its next turn
// (`graphRastersJoined`): the rebuild, aborted, keeps no set aside, and the join answers the close,
// no rebuild started again on the closed session — where it followed its graphs again, and made a
// set over them, for ever.
test('a join whose session closes during its rebuild answers the close, no rebuild started again', async () => {
  const armedRt = armed(),
    { rt, device } = armedRt
  // Each set put aside is said (`material-graph-rasters-late`).
  let follows = 0
  Object.assign(rt.diag, { engineDiagnostic: () => void follows++ })
  const session = new AbortController()
  Object.assign(rt, { signal: session.signal })
  Object.assign(rt.vis, {
    shadeCensus: census([5]),
    shadeClasses: await classes(armedRt, [5]),
    rasters: graphRastersOf([{ graph: cutOut(22) }]),
    visBindGroupLayout: {},
  })
  noteFirstImage(device)
  let answer: string | undefined | null = null
  void graphRastersJoined(rt, device, { surfaces: [{ graph: cutOut(23) }] }).then(
    (said) => (answer = said),
  )
  assert.ok(rt.vis.rasterRebuild, 'its rebuild started')
  assert.equal(follows, 1)
  session.abort()
  await rebuilt(armedRt)
  await armedRt.land()
  assert.equal(answer, SESSION_CLOSED, 'the join answers the close')
  assert.equal(follows, 1, 'no set put aside again on the closed session')
  assert.equal(rt.vis.rasterRebuild, undefined, 'nor a rebuild started')
  assert.equal(rt.vis.rastersAside, undefined)
})
