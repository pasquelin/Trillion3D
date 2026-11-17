// The graph rasters' refusals the engine may pass or hold: a refusal that may pass tried again after
// the backoff, a program the device refuses alone marked for good, programs refused together but not
// alone marked together, and the program refused only beside the set in place.
import '../../materials/graph/compilerHeld.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  armed,
  census,
  cutOut,
  failures,
  failVisRasters,
  joinedAfter,
  landUntil,
  opened,
  rebuilt,
  refuseModules,
  wearing,
} from './framePipelines.fixture.ts'
import { graphRastersOf, holdsPrograms } from '../../materials/graph/graphRasters.ts'
import {
  followGraphRasters,
  GRAPHS_REFUSED,
  graphRastersHeld,
  graphRastersJoined,
} from '../prepare/lateGraphs.ts'
import { noteFirstImage } from '../../lighting/deferred/compileLedger.ts'
import { fakeClock } from '../../lighting/deferred/fullscreen.fixture.ts'
import { RETRY_MS } from '../../gpu/core/backoff.ts'
import { settledNow } from '../../materials/table/materialTable.fixture.ts'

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
