// The modules that hold the session's cutouts and offsets are made again once a graph joins
// (`../prepare/lateGraphs.ts`), over the programs its surfaces wear alone: one a record let go for
// good wore — a graph edited away — is left out then, and a program that leaves makes no module
// again by itself, no frame held for it. Where the set only grew: the visibility and shadow
// rasters held every cutout and offset a page ever edited. After the session's first image the set
// is made aside and swapped in: no frame held, a page's read waiting for it, its landing drawing the
// view again, the set it replaced let go; a planar mirror's set made apart to cut at its plane is made
// over the new outputs with it and swapped in together, never a frame of the mirror drawn uncut (#1565).
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { askFramePipelines } from './framePipelines.ts'
import { armed, census, cutOut, opened, rebuilt } from './framePipelines.fixture.ts'
import { graphRastersOf, holdsPrograms } from '../../materials/graph/graphRasters.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { isProgram, programOf } from '../../materials/graph/surfaceProgram.ts'
import { graphRastersHeld, wornWhileJoining } from '../prepare/lateGraphs.ts'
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
  await opened(armedRt, scene, [{ graph: gone }])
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

// A record whose hold ended on a refused program keeps the program its rows wore
// (`MaterialTable.keptPrograms`), which no surface's graph compiles to any more: every set made
// after holds it, its rows drawn with their cutout. Before, a set made over the programs worn alone
// left it out.
test('a set made after keeps the programs records keep worn in place of refused ones', async () => {
  const armedRt = armed(),
    { rt } = armedRt
  // The rebuild is said (`material-graph-rasters-late`).
  Object.assign(rt.diag, { engineDiagnostic() {} })
  const scene = census([5])
  const kept = { graph: cutOut(59) },
    fresh = { graph: cutOut(60) }
  await opened(armedRt, scene, [kept])
  const program = programOf(kept)
  assert.ok(isProgram(program))
  Object.assign(rt.vis.materialTable, { keptPrograms: [program] })
  scene.surfaces.push(fresh)
  scene.moved()
  askFramePipelines(rt)
  await rebuilt(armedRt)
  assert.ok(holdsPrograms(rt.vis.rasters, [fresh]), 'the joined program')
  assert.ok(holdsPrograms(rt.vis.rasters, [kept]), 'and the one kept worn')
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
  await opened(armedRt, scene, [{ graph: coming }])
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
  await opened(armedRt, scene, [{ graph: coming }])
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
  await opened(armedRt, scene, [worn, gone])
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
  await opened(armedRt, census([5]), [surface])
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

// A mirror's view draws with a set of the raster made apart to cut at its plane (`../render/clippedRaster.ts`), over the
// graph outputs in place. Before, a rebuild swapped the session's set alone: the mirror's no longer matched, was let go
// and asked again, and until it landed — a compile's time, from run to run — the mirror drew uncut, the part of an
// object under its plane reflected.
test('a mirror’s set cut at its plane is made over the new outputs and swapped in with the session’s, the one before let go', async () => {
  const armedRt = armed(),
    { rt } = armedRt
  Object.assign(rt.diag, { engineDiagnostic() {} })
  const scene = census([5])
  await opened(armedRt, scene, [{ graph: cutOut(7) }])
  const before = { raster: {} }
  rt.vis.clipped = { clipping: 'pixel', rasters: rt.vis.rasters, made: before as never }
  scene.surfaces.push({ graph: cutOut(8) })
  scene.moved()
  askFramePipelines(rt)
  await rebuilt(armedRt)
  const clipped = rt.vis.clipped as
    { clipping: string; rasters: unknown; made?: unknown } | undefined
  assert.equal(clipped?.rasters, rt.vis.rasters, 'made over the outputs in place')
  assert.equal(clipped?.clipping, 'pixel', 'cut the way it was')
  assert.ok(
    clipped?.made && clipped.made !== before,
    'landed with the swap: no frame of the mirror uncut',
  )
})
