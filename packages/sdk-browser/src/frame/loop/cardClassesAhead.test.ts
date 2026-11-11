// The classes the surface cache's capture shades with (`ShadeClasses.cards`) are started ahead, no
// frame waiting, only where the options demand the cache (`startCardClasses`): a world whose bounce
// is off compiles none of them, a weak machine pays nothing at open for a cache it never makes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startProgramsAhead } from './framePipelines.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { armed, census, classes } from './framePipelines.fixture.ts'

test('the cards’ classes are started ahead where the bounce demands the cache, every class of the census, and none where it does not', async () => {
  const kit = armed(),
    { rt, device } = kit
  Object.assign(rt.vis, { shadeCensus: census([5, 9]), shadeClasses: await classes(kit, [5, 9]) })
  Object.assign(rt.context, { meshCards: [{}] })
  const cards = rt.vis.shadeClasses!.cards()
  const started = () => [5, 9].filter((key) => cards.of(key).pending || cards.of(key).ready)
  Object.assign(rt, { bounce: { ...rt.bounce, wanted: false } })
  startProgramsAhead(rt)
  assert.deepEqual(started(), [], 'no bounce, no cache: none')
  Object.assign(rt, { bounce: { ...rt.bounce, wanted: true } })
  startProgramsAhead(rt)
  assert.deepEqual(started(), [5, 9], 'every class of the census')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
})
