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
import {
  graphRastersOf,
  holdsPrograms,
  liveGraphRasters,
} from '../../materials/graph/graphRasters.ts'
import { material } from '../../../../sdk-core/src/world/material/index.ts'
import type { PageRec } from '../../geometry/selection/types.ts'
import { isProgram, programOf, type GraphSurface } from '../../materials/graph/surfaceProgram.ts'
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
import { fakeClock } from '../../lighting/deferred/fullscreen.fixture.ts'
import { MAX_RETRY_MS, RETRY_MS } from '../../gpu/core/backoff.ts'
import { RetryRow } from '../../lighting/deferred/fullscreen.ts'
import { settledNow } from '../../materials/table/materialTable.fixture.ts'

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

/** `armedRt` opened on rasters over the programs `surfaces` wear, its classes those of `scene`. */
async function opened(
  armedRt: ReturnType<typeof armed>,
  scene: ReturnType<typeof census>,
  surfaces: Iterable<GraphSurface>,
) {
  Object.assign(armedRt.rt.vis, {
    shadeCensus: scene,
    shadeClasses: await classes(armedRt, [5]),
    rasters: graphRastersOf(surfaces),
    visBindGroupLayout: {},
  })
}

/** The compiles landed until the rasters' rebuild ended, twenty rounds at most (`landUntil`). */
const rebuilt = (armedRt: ReturnType<typeof armed>) =>
  landUntil(armedRt, () => !armedRt.rt.vis.rasterRebuild)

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

/** The compiles landed until `done` holds, twenty rounds at most. */
async function landUntil({ land }: ReturnType<typeof armed>, done: () => boolean) {
  for (let round = 0; round < 20 && !done(); round++) await land()
}

/** What `rt` says it failed at, by name, in turn (`diagnosticFailure`); the sets put aside unsaid. */
function failures(rt: ReturnType<typeof armed>['rt']) {
  const said: string[] = []
  Object.assign(rt.diag, {
    engineDiagnostic() {},
    diagnosticFailure: (name: string) => void said.push(name),
  })
  return said
}

/** What a join wearing `surfaces` answers once the rebuild it asks ended. */
async function joinedAfter(armedRt: ReturnType<typeof armed>, surfaces: GraphSurface[]) {
  const join = graphRastersJoined(armedRt.rt, armedRt.device, { surfaces })
  await rebuilt(armedRt)
  return join
}

/** `rt`'s records, each wearing one of `surfaces`, as the catalogue holds them: what every set
 *  made over the programs worn alone keeps (`liveSurfaces`). */
function wearing(rt: ReturnType<typeof armed>['rt'], surfaces: GraphSurface[]) {
  const allPages = surfaces.map((material) => ({ material }) as unknown as PageRec)
  Object.assign(rt.setup, { allPages })
}

/** `device`'s shader modules whose text `refused` names refused, as a device that cannot compile
 *  them: the function returned gives it back its own. */
function refuseModules(device: GPUDevice, refused: (code: string) => boolean) {
  const make = device.createShaderModule.bind(device)
  device.createShaderModule = (descriptor) =>
    refused(descriptor.code)
      ? ({
          ...make(descriptor),
          getCompilationInfo: async () => ({ messages: [{ type: 'error', message: 'refused' }] }),
        } as unknown as GPUShaderModule)
      : make(descriptor)
  return () => void (device.createShaderModule = make)
}

/** `device`'s visibility raster pipelines refused for a cause that may pass — the device's internal
 *  error, as memory short — while `on` holds, each refusal counted (`asked`). */
function failVisRasters(device: GPUDevice) {
  const fails = { on: true, asked: 0 }
  const build = device.createRenderPipelineAsync.bind(device)
  device.createRenderPipelineAsync = (descriptor) => {
    if (!fails.on || descriptor.vertex.entryPoint !== 'vis_vs') return build(descriptor)
    fails.asked++
    return Promise.reject(new GPUPipelineError('memory short', { reason: 'internal' }))
  }
  return fails
}

// A refusal that may pass — the device's internal error on the raster's pipelines — marks nothing:
// said at the first refusal of its row, the set kept aside and made again by the engine's backoff
// alone, never by a follow, then swapped in, the join waiting for it entering. Before, the raster's
// refusal was wrapped in a plain error, read as one for good: the program marked for the session,
// every object wearing it refused.
test('a refusal that may pass is said at the first of its row, tried again after the backoff and swapped in, nothing marked', async (t) => {
  const tick = fakeClock(t)
  const armedRt = armed(),
    { rt, device } = armedRt
  const said = failures(rt)
  await opened(armedRt, census([5]), [{ graph: cutOut(30) }])
  noteFirstImage(device)
  const fails = failVisRasters(device)
  const surface = { graph: cutOut(31) }
  const join = graphRastersJoined(rt, device, { surfaces: [surface] })
  await landUntil(armedRt, () => said.length > 0)
  assert.deepEqual(said, ['material-graph-rebuild-retried'], 'said as one that may pass')
  assert.equal(rt.vis.rastersRefused.pixels.size, 0, 'nothing marked')
  assert.ok(rt.vis.rastersAside, 'the set kept aside')
  assert.equal(await settledNow(join), false, 'the join waits for it')
  const asked = fails.asked
  for (let frame = 0; frame < 3; frame++) followGraphRasters(rt, device, { surfaces: [surface] })
  await armedRt.land()
  assert.equal(fails.asked, asked, 'nothing made again within its wait, whatever follows it')
  tick(RETRY_MS)
  await landUntil(armedRt, () => fails.asked > asked)
  await armedRt.land()
  assert.deepEqual(said, ['material-graph-rebuild-retried'], 'refused again in a row: unsaid')
  fails.on = false
  tick(RETRY_MS * 2)
  await rebuilt(armedRt)
  assert.equal(await join, undefined, 'swapped in at the next wait’s end: the join enters')
  assert.ok(holdsPrograms(rt.vis.rasters, [surface]), 'with its cutout')
  assert.equal(rt.vis.rastersRefused.pixels.size, 0)
})

// A program whose own module the device refuses is marked for good, said once: no set made after
// holds it, nothing is made again for it whatever asks — a record written onto it, an object
// wearing it, refused its entry —, and a later graph's set is made without it, with its own cutout.
test('a program the device refuses alone is marked for good and said once, left out of every later set, an object wearing it refused', async () => {
  const armedRt = armed(),
    { rt, device } = armedRt
  const said = failures(rt)
  const kept = { graph: cutOut(24) }
  await opened(armedRt, census([5]), [kept])
  noteFirstImage(device)
  const bad = { graph: cutOut(25) },
    later = { graph: cutOut(26) }
  const [badProgram] = graphRastersOf([bad]).pixelPrograms
  refuseModules(device, (code) => code.includes(badProgram.suffix))
  assert.equal(await joinedAfter(armedRt, [bad]), GRAPHS_REFUSED, 'refused its entry')
  assert.equal(rt.vis.rastersRefused.pixels.get(badProgram.key), true, 'marked for good')
  for (let ask = 0; ask < 3; ask++) {
    assert.equal(graphRastersHeld(rt, [bad]), false, 'never held')
    assert.equal(await graphRastersJoined(rt, device, { surfaces: [bad] }), GRAPHS_REFUSED)
    assert.equal(rt.vis.rasterRebuild, undefined, 'nothing made again for it')
  }
  assert.equal(await joinedAfter(armedRt, [later, kept]), undefined, 'a later join enters')
  assert.ok(holdsPrograms(rt.vis.rasters, [later, kept]), 'with its cutout, the worn one kept')
  assert.equal(holdsPrograms(rt.vis.rasters, [bad]), false, 'the refused program left out')
  assert.deepEqual(said, ['material-graph-rebuild-refused'], 'said once')
})

// Programs the device refuses together, each passing alone, prove none refused for good: joined to
// the set in place, then halved, the one that makes the set fail is marked together, the other kept
// and swapped in; an object wearing the one marked is refused until a set
// swapped in brings a program the rest lacked, over which it is tried again. Before, every program
// of the set was marked for the session.
test('programs refused together but not alone: the one that makes the set fail marked together, the other swapped in, tried again once another program joins', async () => {
  const armedRt = armed(),
    { rt, device } = armedRt
  const said = failures(rt)
  await opened(armedRt, census([5]), [{ graph: cutOut(27) }])
  noteFirstImage(device)
  const one = { graph: cutOut(28) },
    two = { graph: cutOut(29) }
  const [first] = graphRastersOf([one]).pixelPrograms,
    [second] = graphRastersOf([two]).pixelPrograms
  const restore = refuseModules(
    device,
    (code) => code.includes(first.suffix) && code.includes(second.suffix),
  )
  // The records that keep a program worn in place of a refused one, read again at each lift.
  let rereads = 0
  Object.assign(rt.vis.materialTable, { rereadAccepted: () => void rereads++ })
  assert.equal(await joinedAfter(armedRt, [one, two]), GRAPHS_REFUSED, 'wearing both: refused')
  assert.deepEqual(said, ['material-graph-rebuild-refused-together'], 'said once')
  assert.equal(rereads, 0, 'nothing lifted')
  const marks = rt.vis.rastersRefused.pixels
  const [blamed, passed] = marks.has(first.key) ? [one, two] : [two, one]
  const [blamedProgram] = graphRastersOf([blamed]).pixelPrograms
  assert.equal(marks.size, 1, 'the one that makes the set fail alone marked')
  assert.equal(marks.get(blamedProgram.key), false, 'together, not for good')
  assert.equal(rt.vis.rastersAside, undefined)
  assert.ok(holdsPrograms(rt.vis.rasters, [passed]), 'the other swapped in')
  restore()
  assert.equal(await joinedAfter(armedRt, [{ graph: cutOut(34) }]), undefined)
  assert.equal(marks.size, 0, 'another program joined: tried again')
  assert.equal(rereads, 1, 'the records keeping a program worn read again')
  assert.equal(await joinedAfter(armedRt, [blamed]), undefined, 'the one marked enters')
  assert.ok(holdsPrograms(rt.vis.rasters, [blamed]))
})

// A program the device refuses only joined to the set in place — the module grown past what the
// device takes —, passing alone, is marked together, never for good: a set swapped in that brings
// another program lifts it, and it enters. Before, refused joined to the set in place with nothing
// before it, it was marked for the whole session.
test('a program refused only beside the set in place is marked together, not for good, and enters once another program joined', async () => {
  const armedRt = armed(),
    { rt, device } = armedRt
  const said = failures(rt)
  const kept = { graph: cutOut(62) }
  wearing(rt, [kept])
  await opened(armedRt, census([5]), [kept])
  noteFirstImage(device)
  const big = { graph: cutOut(63) }
  const [keptProgram] = graphRastersOf([kept]).pixelPrograms,
    [bigProgram] = graphRastersOf([big]).pixelPrograms
  const restore = refuseModules(
    device,
    (code) => code.includes(keptProgram.suffix) && code.includes(bigProgram.suffix),
  )
  assert.equal(await joinedAfter(armedRt, [big]), GRAPHS_REFUSED, 'refused its entry')
  const marks = rt.vis.rastersRefused.pixels
  assert.equal(marks.get(bigProgram.key), false, 'together, not for good')
  assert.deepEqual(said, ['material-graph-rebuild-refused-together'], 'said once, as together')
  restore()
  assert.equal(await joinedAfter(armedRt, [{ graph: cutOut(64) }]), undefined)
  assert.equal(marks.size, 0, 'another program joined: tried again')
  assert.equal(await joinedAfter(armedRt, [big]), undefined, 'it enters')
  assert.ok(holdsPrograms(rt.vis.rasters, [big, kept]))
})

// Of the programs a set adds, one that passes joined to the set in place and to those that passed
// before it is never blamed for the others' refusal: an object wearing it alone enters. Before, where
// none was refused alone, every program the set added was marked together, the innocent one too.
test('a program that passes beside two refused together is kept and swapped in: an object wearing it alone enters', async () => {
  const armedRt = armed(),
    { rt, device } = armedRt
  const said = failures(rt)
  await opened(armedRt, census([5]), [{ graph: cutOut(48) }])
  noteFirstImage(device)
  const a = { graph: cutOut(49) },
    b = { graph: cutOut(50) },
    c = { graph: cutOut(51) }
  const [first] = graphRastersOf([a]).pixelPrograms,
    [second] = graphRastersOf([b]).pixelPrograms,
    [third] = graphRastersOf([c]).pixelPrograms
  refuseModules(device, (code) => code.includes(first.suffix) && code.includes(second.suffix))
  const all = graphRastersJoined(rt, device, { surfaces: [a, b, c] })
  const alone = graphRastersJoined(rt, device, { surfaces: [c] })
  await rebuilt(armedRt)
  assert.equal(await all, GRAPHS_REFUSED, 'wearing the pair: refused')
  assert.equal(await alone, undefined, 'wearing the one that passes: it enters')
  assert.ok(holdsPrograms(rt.vis.rasters, [c]), 'with its cutout')
  const marks = rt.vis.rastersRefused.pixels
  assert.equal(marks.has(third.key), false, 'the innocent one unmarked')
  assert.equal(marks.size, 1, 'one of the pair marked')
  assert.deepEqual(said, ['material-graph-rebuild-refused-together'], 'said once')
})

// Programs refused together are weighed over the rest swapped in, a program put aside during their
// round among it: its swap lifts nothing, and they are not made together again in the same
// rebuild. Before, they were weighed over the set in place: the rest's swap brought the program put
// aside meanwhile, lifted their marks, and the pair was made and refused again.
test('a program put aside during a round refused together is swapped in with the rest, the marks kept, said once', async () => {
  const armedRt = armed(),
    { rt, device } = armedRt
  const said = failures(rt)
  const kept = { graph: cutOut(52) }
  wearing(rt, [kept])
  await opened(armedRt, census([5]), [kept])
  noteFirstImage(device)
  const one = { graph: cutOut(53) },
    two = { graph: cutOut(54) },
    late = { graph: cutOut(55) }
  const [first] = graphRastersOf([one]).pixelPrograms,
    [second] = graphRastersOf([two]).pixelPrograms
  refuseModules(device, (code) => code.includes(first.suffix) && code.includes(second.suffix))
  const pair = graphRastersJoined(rt, device, { surfaces: [one, two] })
  // Put aside while the round over the pair is made: the set aside moves, the round's does not.
  wearing(rt, [kept, one, two, late])
  followGraphRasters(rt, device, { surfaces: [late] })
  await rebuilt(armedRt)
  assert.ok(holdsPrograms(rt.vis.rasters, [kept, late]), 'the rest swapped in, the late one in it')
  assert.equal(
    [first, second].filter(({ key }) => rt.vis.rastersRefused.pixels.get(key) === false).length,
    1,
    'one of the pair still marked',
  )
  assert.equal(await pair, GRAPHS_REFUSED)
  assert.equal(rt.vis.rasterRebuild, undefined, 'nothing made again for it')
  assert.deepEqual(said, ['material-graph-rebuild-refused-together'], 'said once')
})

// A page's read waits for the rebuild through a round refused for good: the refusal handled and its
// rest swapped in are one compile with the round in the ledger (`swapsSettled`), so a read asked
// at the refusal settles with the program that passes in place. Before, each round was tracked
// alone: the refused round's entry settled, and a read or a capture asked then ended before the
// rest was swapped in.
test('a read asked while a round refused for good is handled waits for its rest swapped in', async () => {
  const armedRt = armed(),
    { rt, device } = armedRt
  await opened(armedRt, census([5]), [{ graph: cutOut(56) }])
  noteFirstImage(device)
  const bad = { graph: cutOut(57) },
    good = { graph: cutOut(58) }
  const [badProgram] = graphRastersOf([bad]).pixelPrograms
  refuseModules(device, (code) => code.includes(badProgram.suffix))
  let read: Promise<unknown> | undefined, heldAtRead: boolean | undefined
  Object.assign(rt.diag, {
    engineDiagnostic() {},
    diagnosticFailure(name: string) {
      if (!name.startsWith('material-graph-rebuild-refused') || read) return
      read = swapsSettled(device)?.then(() => (heldAtRead = holdsPrograms(rt.vis.rasters, [good])))
    },
  })
  const join = graphRastersJoined(rt, device, { surfaces: [bad, good] })
  await rebuilt(armedRt)
  assert.equal(await join, GRAPHS_REFUSED)
  assert.ok(read, 'a read asked at the refusal waits')
  await read
  assert.equal(heldAtRead, true, 'until the program that passes is in place')
})

// A refusal together keeps the keys of the set it is weighed over, never a set: a set keys the
// modules made of it (`rastersOwner`) — its shadow rasters' pipelines among them —, which it would
// keep alive once let go. Before, the set in place itself was kept.
test('programs refused together keep the keys of the set they are weighed over, never a set', async () => {
  const armedRt = armed(),
    { rt, device } = armedRt
  failures(rt)
  const kept = { graph: cutOut(45) }
  wearing(rt, [kept])
  await opened(armedRt, census([5]), [kept])
  noteFirstImage(device)
  const one = { graph: cutOut(46) },
    two = { graph: cutOut(47) }
  const [first] = graphRastersOf([one]).pixelPrograms,
    [second] = graphRastersOf([two]).pixelPrograms
  refuseModules(device, (code) => code.includes(first.suffix) && code.includes(second.suffix))
  assert.equal(await joinedAfter(armedRt, [one, two]), GRAPHS_REFUSED, 'wearing both: refused')
  const { together } = rt.vis.rastersRefused
  assert.ok(together, 'weighed over a set')
  assert.deepEqual(Object.keys(together).sort(), ['offsets', 'pixels'], 'no set')
  for (const keys of [together.pixels, together.offsets]) {
    assert.ok(keys instanceof Set, 'each a set of keys: one lookup a key')
    for (const key of keys) assert.equal(typeof key, 'number', 'its keys alone')
  }
  assert.ok(together.pixels.has(graphRastersOf([kept]).pixelPrograms[0].key))
})

// A set swapped in that only reshuffles the programs the rest held when one was refused together
// brings nothing that could make it pass: it stays left out, a join wearing the pair refused at
// once, nothing made nor said again. Before, any swap lifted the marks: the pair was made together
// and refused again at each swap, said each time.
test('programs refused together stay left out across a swap that only reshuffles the programs held', async () => {
  const armedRt = armed(),
    { rt, device } = armedRt
  const said = failures(rt)
  const kept = { graph: cutOut(37) },
    gone = { graph: cutOut(38) }
  wearing(rt, [kept])
  await opened(armedRt, census([5]), [kept, gone])
  noteFirstImage(device)
  const one = { graph: cutOut(39) },
    two = { graph: cutOut(40) }
  const [first] = graphRastersOf([one]).pixelPrograms,
    [second] = graphRastersOf([two]).pixelPrograms
  refuseModules(device, (code) => code.includes(first.suffix) && code.includes(second.suffix))
  assert.equal(await joinedAfter(armedRt, [one, two]), GRAPHS_REFUSED, 'wearing both: refused')
  const marked = () =>
    [first, second].filter(({ key }) => rt.vis.rastersRefused.pixels.get(key) === false).length
  assert.equal(marked(), 1, 'the one that makes the set fail marked together')
  // A rebuild that happens anyway, over the programs worn alone: the ones no surface wears left out.
  rt.vis.rastersAside = liveGraphRasters([kept], rt.vis.rasters)
  followGraphRasters(rt, device, { surfaces: [kept] })
  await rebuilt(armedRt)
  assert.deepEqual(
    rt.vis.rasters.pixelPrograms,
    graphRastersOf([kept]).pixelPrograms,
    'the reshuffle swapped in',
  )
  assert.equal(marked(), 1, 'still left out')
  assert.equal(
    await graphRastersJoined(rt, device, { surfaces: [one, two] }),
    GRAPHS_REFUSED,
    'a join wearing both refused at once',
  )
  assert.equal(rt.vis.rasterRebuild, undefined, 'nothing made again for them')
  assert.deepEqual(said, ['material-graph-rebuild-refused-together'], 'said once')
})

// A set aside that brings no program the set in place lacks — it only leaves out one no surface
// wears —, refused for good, blames none: dropped and said by its own name, nothing marked, the set
// in place drawing on. Before, it was said as programs refused together, a cause it never had.
test('a set that brings no program, refused for good, is dropped and said by its own name, nothing marked', async () => {
  const armedRt = armed(),
    { rt, device } = armedRt
  const said = failures(rt)
  const kept = { graph: cutOut(43) },
    gone = { graph: cutOut(44) }
  await opened(armedRt, census([5]), [kept, gone])
  noteFirstImage(device)
  const before = rt.vis.rasters
  const [keptProgram] = graphRastersOf([kept]).pixelPrograms
  refuseModules(device, (code) => code.includes(keptProgram.suffix))
  // A rebuild that happens anyway, over the programs worn alone: the one no surface wears left out.
  rt.vis.rastersAside = liveGraphRasters([kept], rt.vis.rasters)
  followGraphRasters(rt, device, { surfaces: [kept] })
  await rebuilt(armedRt)
  assert.deepEqual(said, ['material-graph-rebuild-dropped'], 'said by its own name')
  assert.equal(rt.vis.rastersRefused.pixels.size, 0, 'nothing marked')
  assert.equal(rt.vis.rastersAside, undefined, 'the set dropped')
  assert.equal(rt.vis.rasters, before, 'the set in place kept')
})

// A join whose rebuild ended over a set that left its programs out — dropped for a set made after,
// over the programs worn alone — follows its graphs again: it never enters over rasters lacking them.
test('a join whose rebuild swapped in a set without its programs waits for the next one holding them', async () => {
  const armedRt = armed(),
    { rt, device } = armedRt
  Object.assign(rt.diag, { engineDiagnostic() {} })
  await opened(armedRt, census([5]), [{ graph: cutOut(19) }])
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
  await opened(armedRt, census([5]), [{ graph: cutOut(22) }])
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

// A close while a refusal that may pass is waited out ends the wait at once — no timer waited for
// —, the rebuild with it, no set kept aside, and the join answers the close; nothing is made on the
// closed session after, the timer's end included.
test('a close during a refusal’s wait ends the wait and the join at once, nothing made after', async (t) => {
  const tick = fakeClock(t)
  const armedRt = armed(),
    { rt, device } = armedRt
  const said = failures(rt)
  const session = new AbortController()
  Object.assign(rt, { signal: session.signal })
  await opened(armedRt, census([5]), [{ graph: cutOut(35) }])
  noteFirstImage(device)
  const fails = failVisRasters(device)
  const surface = { graph: cutOut(36) }
  const join = graphRastersJoined(rt, device, { surfaces: [surface] })
  await landUntil(armedRt, () => said.length > 0)
  assert.equal(await settledNow(join), false, 'waiting out the refusal')
  session.abort()
  assert.equal(await join, SESSION_CLOSED, 'the close ends the wait and the join')
  assert.equal(rt.vis.rasterRebuild, undefined, 'and the rebuild')
  assert.equal(rt.vis.rastersAside, undefined, 'no set kept aside')
  const asked = fails.asked
  fails.on = false
  tick(MAX_RETRY_MS)
  followGraphRasters(rt, device, { surfaces: [surface] })
  await armedRt.land()
  assert.equal(fails.asked, asked, 'nothing made on the closed session')
  assert.equal(rt.vis.rasterRebuild, undefined)
  assert.equal(rt.vis.rastersAside, undefined)
})

// The retry's timer holds the wait's end weakly, and what it calls in its place where that end was
// collected strongly (`RetryRow.refused`): the latter keeps nothing of the session and ends nothing,
// so a session closed during the wait is let go at once. Before, the wait's end was handed as both:
// the timer held the session up to `MAX_RETRY_MS` after its close.
test('a refusal’s wait hands the retry’s timer nothing of the session to hold strongly', async (t) => {
  fakeClock(t)
  const handed: { retry: () => void; lost: () => void }[] = []
  const refused = RetryRow.prototype.refused
  t.mock.method(
    RetryRow.prototype,
    'refused',
    function (this: RetryRow, retry: () => void, lost: () => void) {
      handed.push({ retry, lost })
      return refused.call(this, retry, lost)
    },
  )
  const armedRt = armed(),
    { rt, device } = armedRt
  const said = failures(rt)
  const session = new AbortController()
  Object.assign(rt, { signal: session.signal })
  await opened(armedRt, census([5]), [{ graph: cutOut(41) }])
  noteFirstImage(device)
  failVisRasters(device)
  const join = graphRastersJoined(rt, device, { surfaces: [{ graph: cutOut(42) }] })
  await landUntil(armedRt, () => said.length > 0)
  assert.equal(handed.length, 1, 'one wait')
  const [{ retry, lost }] = handed
  assert.notEqual(lost, retry, 'the timer holds strongly another function than the wait’s end')
  lost()
  await armedRt.land()
  assert.equal(await settledNow(join), false, 'which ends nothing')
  session.abort()
  assert.equal(await join, SESSION_CLOSED)
})

// What a round throws once its programs are made — its swap or the swap's telling — is said under
// its own name, no refusal: nothing marked, the rebuild going on, a join waiting for it entering.
// Before, it was said as the rebuild's refusal.
test('a throw once a set is made is said under its own name, no refusal: nothing marked, the join enters', async () => {
  const armedRt = armed(),
    { rt, device } = armedRt
  const said = failures(rt)
  await opened(armedRt, census([5]), [{ graph: cutOut(32) }])
  noteFirstImage(device)
  // The swap's telling throws, once.
  const { gate } = rt.run
  const tell = gate.resourcesChanged.bind(gate)
  gate.resourcesChanged = () => {
    gate.resourcesChanged = tell
    throw new Error('told')
  }
  const surface = { graph: cutOut(33) }
  assert.equal(await joinedAfter(armedRt, [surface]), undefined, 'the join enters')
  assert.ok(holdsPrograms(rt.vis.rasters, [surface]), 'over the set swapped in')
  assert.deepEqual(said, ['material-graph-rasters-swap-failed'], 'said by its own name')
  assert.equal(rt.vis.rastersRefused.pixels.size, 0, 'no program marked for it')
  assert.equal(rt.vis.rastersAside, undefined)
  assert.equal(rt.vis.rasterRebuild, undefined)
})
