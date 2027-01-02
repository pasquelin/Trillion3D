// Bounced light kept every frame from holding, converged or not, so a still view with it on
// never reached the held frame a capture waits for. Only a series still working keeps it now.
import test from 'node:test'
import assert from 'node:assert/strict'
import { unsettledMask, unsettledReasons } from './unsettled.ts'
import { sessionBounce, settledRt } from './hold.fixture.ts'
import { imagesToForget } from '../../lighting/bounce/screen/historyReady.ts'
import { createShadowMobility } from '../../lighting/shadows/casters/mobility.ts'
import {
  createPagedShadowViewSettles,
  notePagedShadowFrame,
} from '../backend/state/pagedShadowSettle.ts'
import type { PagedShadowFramePlan } from '../../modules/shadows/engine.ts'
import { servedFamily } from '../slots/passSlot.fixture.ts'
import { bounceSlotCode as passSlot } from '../../modules/bounce/kit.fixture.ts'
import { MOBILITY_CACHE_STATIC } from '../../lighting/shadows/mobilityBits.ts'
import { atImage } from './imageCount.fixture.ts'
import { casterMovesSeen, castersSettling } from '../prepare/castersSettling.ts'

/** The bounce's code arrived, as a session's preparation has it: the view probes' convergence is
 *  its to answer (`passSlot.settling`), read through its row of the pass slots. */
async function bounceArrived(t: { after(done: () => void): void }) {
  const served = servedFamily('bounce', async () => ({ passSlot }))
  t.after(served.restore)
  served.demand.get()
  served.open()
  await served.demand.settled()
}

/** Shadow maps of a previous frame, all drawn: their cache takes the invalidations that turn a caster static. */
const mapsHeld = () => ({
  settle: { ...createPagedShadowViewSettles(() => '').current, landedFrame: 0 },
  countersOn: true,
  state: { cache: { acceptsInvalidations: () => true } },
})

/** A settled world of one lamp, over the shadow maps of a frame before, one caster standing; `moved` moves it. */
function casterRt() {
  const rt = settledRt()
  const mobility = createShadowMobility()
  const world = new Float64Array(16)
  mobility.ensure(1, () => world)
  ;(rt.lights as { mobility: typeof mobility }).mobility = mobility
  ;(rt.lights as { pagedShadow?: unknown }).pagedShadow = mapsHeld()
  ;(rt.lights.store as { count: number }).count = 1
  const place = new Float64Array(16)
  place[12] = 3
  return { rt, mobility, moved: () => mobility.move(0, place) }
}

test('probes still converging keep the frame drawn, a closed series lets it hold', () => {
  // The session's bounce state, the host's word on: the image's word read from it as the frame reads it.
  const rt = sessionBounce(settledRt(), true)
  type Probes = NonNullable<typeof rt.bounce.probes>
  rt.bounce.probes = { workingFor: () => true } as unknown as Probes
  assert.deepEqual(unsettledReasons(unsettledMask(rt)), ['bounceProbes'])
  rt.bounce.probes = { workingFor: () => false } as unknown as Probes
  assert.equal(unsettledMask(rt), 0, 'a converged series is a steady state')
})

test('probes a view does not work keep no frame drawn: no image of it would close their series', () => {
  // The session's bounce state, the host's word on: the image's word read from it as the frame reads it.
  const rt = sessionBounce(settledRt(), true)
  type Probes = NonNullable<typeof rt.bounce.probes>
  rt.bounce.probes = { workingFor: () => true } as unknown as Probes
  ;(rt.bounce as { translucency?: unknown }).translucency = { probes: { workingFor: () => true } }
  assert.deepEqual(unsettledReasons(unsettledMask(rt)), ['bounceProbes'])
  const lighting = (on: boolean) => {
    rt.views.active = {
      ...rt.views.active,
      overrides: { ...rt.views.active.overrides, lighting: on },
    }
  }
  lighting(false)
  assert.equal(unsettledMask(rt), 0, 'a view of no light')
  lighting(true)
  assert.deepEqual(unsettledReasons(unsettledMask(rt)), ['bounceProbes'])
  rt.bounce.asked = false
  assert.equal(unsettledMask(rt), 0, 'the bounce switched off')
  rt.bounce.asked = true
  ;(rt.lights.store as { unlit: boolean }).unlit = true
  assert.equal(unsettledMask(rt), 0, 'the unlit view')
})

test('probes still being built keep the frame drawn, a refused bounce does not', () => {
  // The session's bounce state, the host's word on: the image's word read from it as the frame reads it.
  const rt = sessionBounce(settledRt(), true)
  rt.bounce.probes = undefined
  rt.bounce.pending = Promise.resolve()
  assert.deepEqual(unsettledReasons(unsettledMask(rt)), ['bounceProbes'])
  rt.bounce.asked = false
  assert.equal(unsettledMask(rt), 0, 'a bounce switched off while rigging is waited for no longer')
  rt.bounce.asked = true
  rt.bounce.reason = 'bounce unavailable'
  assert.equal(unsettledMask(rt), 0, 'a bounce that will never come is a steady state')
})

test('view probes still building their history keep the frame drawn, a whole one or an image that cast none does not', async (t) => {
  await bounceArrived(t)
  const rt = settledRt()
  type Read = NonNullable<typeof rt.bounce.screenSettings>
  type View = NonNullable<typeof rt.gpu.viewProbes>
  const settings = { values: { viewProbeTemporal: true }, maxFramesAccumulated: 10, tracePeriod: 1 }
  rt.bounce.screenSettings = (() => settings) as unknown as Read
  const view = { indirect: {}, frame: 3 }
  rt.gpu.viewProbes = view as unknown as View
  assert.deepEqual(unsettledReasons(unsettledMask(rt)), ['viewProbes'])
  view.frame = 10
  assert.equal(unsettledMask(rt), 0, 'a history of the frames it holds at most is a steady state')
  view.frame = 3
  settings.values.viewProbeTemporal = false
  assert.equal(unsettledMask(rt), 0, 'a history that is not temporal is never built')
  settings.values.viewProbeTemporal = true
  view.indirect = undefined as unknown as object
  assert.equal(unsettledMask(rt), 0, 'an image that cast no probe leaves nothing to wait for')
})

test('view probes follow a change by blending: a view changed (a tile landed) is drawn till the frames the history holds have passed since', async (t) => {
  await bounceArrived(t)
  const rt = settledRt()
  type Read = NonNullable<typeof rt.bounce.screenSettings>
  type View = NonNullable<typeof rt.gpu.viewProbes>
  rt.bounce.screenSettings = (() => ({
    values: { viewProbeTemporal: true },
    maxFramesAccumulated: 10,
    // The period resolved with the amortized tracing off: every probe traced at every image.
    tracePeriod: 1,
  })) as unknown as Read
  rt.gpu.viewProbes = { indirect: {}, frame: 500 } as unknown as View
  assert.equal(unsettledMask(rt), 0, 'a view that never changed, its history whole')
  atImage(rt.run, 261)
  rt.run.gate.hold.noise.changedAt = 261
  atImage(rt.run, 265)
  assert.deepEqual(
    unsettledReasons(unsettledMask(rt)),
    ['viewProbes'],
    'four images after the change',
  )
  atImage(rt.run, 261 + imagesToForget(10) - 1)
  assert.deepEqual(
    unsettledReasons(unsettledMask(rt)),
    ['viewProbes'],
    'the last image before the old light is under a display step',
  )
  atImage(rt.run, 261 + imagesToForget(10))
  assert.equal(unsettledMask(rt), 0, 'the history has taken the change in')
})

test('an arrival of finer clusters still owed to the shadow pages keeps the frame drawn, where a lamp plans them', () => {
  const { rt } = casterRt()
  Object.assign(rt.lights, { lampsOn: true, finer: { owed: true } })
  assert.deepEqual(unsettledReasons(unsettledMask(rt)), ['shadowsPending'])
  ;(rt.lights.store as { count: number }).count = 0
  assert.equal(unsettledMask(rt), 0)
})

test('a caster that moved keeps the frame drawn until the frames without a move have turned it static', () => {
  const { rt, mobility, moved } = casterRt()
  assert.equal(unsettledMask(rt), 0, 'a scene that never moved holds')
  moved()
  assert.deepEqual(unsettledReasons(unsettledMask(rt)), ['casterSettling'])
  for (let frame = 0; frame < 100; frame++) mobility.settle(100)
  assert.deepEqual(
    unsettledReasons(unsettledMask(rt)),
    ['casterSettling'],
    'a hundred frames without a move is not past the threshold',
  )
  mobility.settle(100)
  mobility.settle(100)
  assert.equal(unsettledMask(rt), 0, 'static again: the view may hold')
})

test('pages of see-through surfaces owed since something moved keep the frame drawn, a caster settling by none of them', () => {
  const { rt } = casterRt()
  const { settle } = rt.lights.pagedShadow!
  const plan = { projectionCount: 1, layersOwed: true } as PagedShadowFramePlan
  notePagedShadowFrame(settle, 0, plan, 0, settle.lodBias, true)
  assert.deepEqual(unsettledReasons(unsettledMask(rt)), ['casterSettling'])
  assert.equal(castersSettling(rt), false, 'the bounce traces nothing again')
  ;(rt.lights.store as { count: number }).count = 0
  assert.equal(unsettledMask(rt), 0, 'the last lamp gone')
  ;(rt.lights.store as { count: number }).count = 1
  settle.layersOwed = false
  assert.equal(unsettledMask(rt), 0, 'asked: the view may hold')
})

test('a caster that moved keeps only an image that ages it: no lamp left or a view of no light plans no shadow, and would never end', () => {
  const { rt, moved } = casterRt()
  const store = rt.lights.store as { count: number; simple: { count: number } }
  moved()
  assert.deepEqual(unsettledReasons(unsettledMask(rt)), ['casterSettling'], 'its shadows follow')
  store.count = 0
  assert.equal(unsettledMask(rt), 0, 'the last lamp gone')
  store.simple.count = 1
  assert.deepEqual(unsettledReasons(unsettledMask(rt)), ['casterSettling'], 'a simple lamp plans')
  store.simple.count = 0
  store.count = 1
  rt.views.active = {
    ...rt.views.active,
    overrides: { ...rt.views.active.overrides, lighting: false },
  }
  assert.equal(unsettledMask(rt), 0, 'a view of no light')
})

// Mutant: the diffuse grid's series not read (`historyMask`), red: a still view held while its grid still refines.
test('a diffuse grid whose series is open keeps the frame drawn, a closed one lets it hold', () => {
  const rt = sessionBounce(settledRt(), true)
  type Probes = NonNullable<typeof rt.bounce.probes>
  rt.bounce.probes = { workingFor: () => false } as unknown as Probes
  ;(rt.bounce as { diffuseGrid?: unknown }).diffuseGrid = { probes: { workingFor: () => true } }
  assert.deepEqual(unsettledReasons(unsettledMask(rt)), ['bounceProbes'])
  ;(rt.bounce as { diffuseGrid?: unknown }).diffuseGrid = { probes: { workingFor: () => false } }
  assert.equal(unsettledMask(rt), 0)
})

// Mutant: `casterMovesSeen` read behind the cache's word as `castersSettling` is, red: with `shadowCache` off, no image tells the probes.
test('with no shadow cache, a caster that moved keeps no image drawn, and the probes are told of its move', () => {
  const { rt, moved } = casterRt()
  rt.lights.pagedShadow!.state.cache.acceptsInvalidations = () => false
  const before = casterMovesSeen(rt)
  assert.ok(before >= 0, 'an image that draws shadows')
  moved()
  assert.equal(castersSettling(rt), false, 'nothing cached, nothing waits')
  assert.notEqual(casterMovesSeen(rt), before)
  ;(rt.lights.store as { count: number }).count = 0
  assert.equal(casterMovesSeen(rt), -1, 'no lamp, no shadow')
})

// Mutant: the moves of a pinned caster told whatever holds its shadow, red: an object deformed at each image wakes the probes for ever.
test('a deformed caster whose shadow a cache keeps tells the probes nothing; with no cache, each of its moves', () => {
  const { rt, mobility } = casterRt()
  mobility.writeRoots(() => {}, { castFlags: () => MOBILITY_CACHE_STATIC })
  const cached = casterMovesSeen(rt)
  mobility.invalidate(0)
  assert.equal(casterMovesSeen(rt), cached, 'its shadow stands as it was drawn')
  rt.lights.pagedShadow!.state.cache.acceptsInvalidations = () => false
  const drawn = casterMovesSeen(rt)
  mobility.invalidate(0)
  assert.notEqual(casterMovesSeen(rt), drawn, 'its shadow is drawn anew')
})
