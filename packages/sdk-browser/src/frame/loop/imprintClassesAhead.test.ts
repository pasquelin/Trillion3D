// The classes the surface atlas's capture shades with (`ShadeClasses.imprints`) are started ahead, no
// frame waiting, only where the options demand the cache (`startImprintClasses`): a world whose bounce
// is off, or whose surface atlas is (`surfaceAtlasOn`), compiles none of them, a weak machine pays
// nothing at open for a cache it never makes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { startProgramsAhead } from './framePipelines.ts'
import { pipelinesCompiling } from '../../lighting/deferred/compileLedger.ts'
import { armed, census, classes } from './framePipelines.fixture.ts'

test('the imprints’ classes are started ahead where the bounce demands the cache, every class of the census, and none where it does not', async () => {
  const kit = armed(),
    { rt, device } = kit
  Object.assign(rt.vis, { shadeCensus: census([5, 9]), shadeClasses: await classes(kit, [5, 9]) })
  Object.assign(rt.context, { meshImprints: [{}] })
  const imprints = rt.vis.shadeClasses!.imprints()
  const started = () => [5, 9].filter((key) => imprints.of(key).pending || imprints.of(key).ready)
  Object.assign(rt, { bounce: { ...rt.bounce, wanted: false } })
  startProgramsAhead(rt)
  assert.deepEqual(started(), [], 'no bounce, no cache: none')
  Object.assign(rt, { bounce: { ...rt.bounce, wanted: true } })
  startProgramsAhead(rt)
  assert.deepEqual(started(), [5, 9], 'every class of the census')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
})

// Every frame entry runs the list, a held one too: the classes are walked once a census, as the
// displaced classes are, never at each entry while the cache is not made.
test('an entry that moved nothing walks the imprints’ classes no more, a census taken anew walks them again', async () => {
  const kit = armed(),
    { rt } = kit
  const counted = census([5, 9])
  Object.assign(rt.vis, { shadeCensus: counted, shadeClasses: await classes(kit, [5, 9]) })
  Object.assign(rt.context, { meshImprints: [{}] })
  Object.assign(rt, { bounce: { ...rt.bounce, wanted: true } })
  const imprints = rt.vis.shadeClasses!.imprints()
  const of = imprints.of.bind(imprints)
  let walked = 0
  imprints.of = (key) => (walked++, of(key))
  startProgramsAhead(rt)
  assert.equal(walked, 2, 'every class of the census, once')
  startProgramsAhead(rt)
  assert.equal(walked, 2, 'nothing moved: no class walked again')
  Object.assign(counted, { revision: 1 })
  startProgramsAhead(rt)
  assert.equal(walked, 4, 'the census taken anew: its classes started again')
})

test('the surface atlas off (`surfaceAtlasOn`): none of the imprints’ classes started, the bounce wanting it or not', async () => {
  const kit = armed(),
    { rt } = kit
  Object.assign(rt.vis, { shadeCensus: census([5, 9]), shadeClasses: await classes(kit, [5, 9]) })
  Object.assign(rt.context, { meshImprints: [{}], surfaceAtlasOn: false })
  Object.assign(rt, { bounce: { ...rt.bounce, wanted: true } })
  const imprints = rt.vis.shadeClasses!.imprints()
  startProgramsAhead(rt)
  assert.deepEqual(
    [5, 9].filter((key) => imprints.of(key).pending || imprints.of(key).ready),
    [],
    'the atlas off: none',
  )
})
