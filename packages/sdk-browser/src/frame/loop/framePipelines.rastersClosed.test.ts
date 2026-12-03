// A join of the graph rasters met by a swap that left its programs out, a close of the session during
// its rebuild or a refusal's wait, the retry timer's hold, and a throw once a set is made.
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
} from './framePipelines.fixture.ts'
import { holdsPrograms } from '../../materials/graph/graphRasters.ts'
import { followGraphRasters, graphRastersJoined } from '../prepare/lateGraphs.ts'
import { noteFirstImage } from '../../lighting/deferred/compileLedger.ts'
import { SESSION_CLOSED } from '../../placement/engineSceneUpdates.ts'
import { fakeClock } from '../../lighting/deferred/fullscreen.fixture.ts'
import { MAX_RETRY_MS } from '../../gpu/core/backoff.ts'
import { RetryRow } from '../../lighting/deferred/fullscreen.ts'
import { settledNow } from '../../materials/table/materialTable.fixture.ts'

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
