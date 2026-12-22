// The capture of the imprints shades once the twins of the classes it shades with landed — those its
// views carry and every one the census counts —, each started (`imprintClassesCompiled`), before the
// session's first image too (#1677): no frame held, a barrier waiting for them, their landing drawing
// the view again. One the device refused counts as
// landed. Read again only once the class set, the census or the views' classes moved.
import test from 'node:test'
import assert from 'node:assert/strict'
import { imprintClassesCompiled } from './imprintClasses.ts'
import { noteClass } from '../../../gpu/core/presentClasses.ts'
import { noteFirstImage, pipelinesCompiling, swapsSettled } from '../../deferred/compileLedger.ts'
import { armed, census, classes } from '../../../frame/loop/framePipelines.fixture.ts'

/** A session past prepare on a gated device, its census counting `keys`, its classes compiled. */
async function session(keys: number[]) {
  const kit = armed()
  const counted = census(keys)
  Object.assign(kit.rt.vis, { shadeCensus: counted, shadeClasses: await classes(kit, keys) })
  return { ...kit, counted, imprints: kit.rt.vis.shadeClasses!.imprints() }
}

test('after the first image the twins the views carry and the census counts are started: no frame held, a barrier waits for them, their landing draws the view again', async () => {
  const { rt, device, land, imprints } = await session([5, 9])
  noteClass(rt.vis.imprintClasses, 7, 1)
  noteFirstImage(device)
  const landed = imprintClassesCompiled(rt, device)
  assert.equal(landed(), false, 'compiling')
  const started = [5, 7, 9].filter((key) => imprints.of(key).pending)
  assert.deepEqual(started, [5, 7, 9], 'both lists, whatever the first answered')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  assert.ok(swapsSettled(device), 'a barrier waits for them')
  const drawn = rt.run.gate.revisions.resources
  await land()
  assert.ok(rt.run.gate.revisions.resources > drawn, 'their landing draws the view again')
  assert.equal(landed(), true, 'all landed: the capture shades')
})

test('before the first image too the twins are started: no image waits for them, a barrier does (#1677)', async () => {
  const { rt, device, land } = await session([5])
  const landed = imprintClassesCompiled(rt, device)
  assert.equal(landed(), false)
  assert.equal(pipelinesCompiling(device), false, 'no image waits for them')
  assert.ok(swapsSettled(device), 'a barrier waits for them')
  await land()
  assert.equal(landed(), true)
})

test('a twin the device refused counts as landed: the capture shades without it, never waits on it', async () => {
  const { rt, device, land, imprints } = await session([5, 9])
  noteFirstImage(device)
  const refused = {
    ready: false,
    pending: false,
    ask: (): unknown => refused,
    start: (): unknown => refused,
    prepare: () => Promise.reject(new Error('refused')),
  }
  const of = imprints.of.bind(imprints)
  imprints.of = (key) => (key === 9 ? (refused as never) : of(key))
  const landed = imprintClassesCompiled(rt, device)
  assert.equal(landed(), false, 'class 5 compiles')
  await land()
  assert.equal(landed(), true, 'class 9 refused: no wait on it')
})

test('a frame whose classes stand walks none; a class the census or the views count anew is waited on', async () => {
  const { rt, device, land, imprints, counted } = await session([5, 9])
  noteFirstImage(device)
  const landed = imprintClassesCompiled(rt, device)
  landed()
  await land()
  assert.equal(landed(), true)
  const of = imprints.of.bind(imprints)
  let walked = 0
  imprints.of = (key) => (walked++, of(key))
  for (let frame = 0; frame < 3; frame++) assert.equal(landed(), true)
  assert.equal(walked, 0, 'nothing moved: no class walked')
  Object.assign(counted, { keys: [5, 9, 11], revision: 1 })
  assert.equal(landed(), false, 'the census counts one anew')
  await land()
  assert.equal(landed(), true)
  noteClass(rt.vis.imprintClasses, 13, 1)
  assert.equal(landed(), false, 'the views carry one anew')
  await land()
  assert.equal(landed(), true)
})
