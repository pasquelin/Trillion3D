// The graph rasters' refusals together: the innocent program kept and swapped in, a program put aside
// during a round, a read waiting for the rest swapped in, the keys a refusal keeps, a swap that only
// reshuffles the programs held, and a set that brings no program.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  armed,
  census,
  cutOut,
  failures,
  joinedAfter,
  opened,
  rebuilt,
  refuseModules,
  wearing,
} from './framePipelines.fixture.ts'
import {
  graphRastersOf,
  holdsPrograms,
  liveGraphRasters,
} from '../../materials/graph/graphRasters.ts'
import { followGraphRasters, GRAPHS_REFUSED, graphRastersJoined } from '../prepare/lateGraphs.ts'
import { noteFirstImage, swapsSettled } from '../../lighting/deferred/compileLedger.ts'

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
