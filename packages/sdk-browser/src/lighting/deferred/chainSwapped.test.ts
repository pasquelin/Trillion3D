// A chain a frame's pass binds, swapped in (`listSwapped`, `fullscreen.ts`): the session's first
// image waits for it; after it no frame is held while it compiles — the pass draws without it —, a
// page's read waits for it and its landing draws a view at rest again, once a program.
import test from 'node:test'
import assert from 'node:assert/strict'
import { listSwapped, preparedPipeline, stageSwapped } from './fullscreen.ts'
import { noteFirstImage, pipelinesCompiling, swapsSettled } from './compileLedger.ts'
import { gatedDevice, tellingGate } from './gatedDevice.fixture.ts'
import { triangle } from './fullscreen.fixture.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

test("a chain swapped in after the session's first image holds no frame: a page's read waits for it, and its landing draws the view again", async () => {
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const first = preparedPipeline(device, triangle('chain first')),
    second = preparedPipeline(device, triangle('chain second'))
  const gate = tellingGate()
  const { told } = gate
  assert.equal(
    listSwapped(device, [first, undefined, second], gate),
    false,
    'compiling: the pass draws without it',
  )
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  assert.ok(first.pending && second.pending, 'every program started, whatever the first answers')
  assert.ok(swapsSettled(device), "a page's read waits for it")
  assert.equal(listSwapped(device, [first, second], gate), false)
  assert.equal(
    pipelinesCompiling(device),
    false,
    'asked again by the next image: still no frame held',
  )
  for (let tries = 0; tries < 5 && !(first.ready && second.ready); tries++) await land()
  await land()
  assert.ok(first.ready && second.ready, 'landed')
  assert.deepEqual(
    told,
    [CAUSE.programLanded, CAUSE.programLanded],
    'each landing told once, as a program landed',
  )
  assert.equal(swapsSettled(device), undefined, 'nothing left for a read to wait for')
  assert.equal(listSwapped(device, [first, second], gate), true, 'landed: the pass draws with it')
  assert.equal(told.length, 2, 'a compiled chain is only read')
})

test("the session's first image waits for the chain it binds", async () => {
  const { device, land } = gatedDevice()
  const pipeline = preparedPipeline(device, triangle('chain at the first image'))
  const gate = tellingGate()
  const { told } = gate
  assert.equal(listSwapped(device, [pipeline], gate), false)
  assert.equal(pipelinesCompiling(device), true, 'the first image is drawn with it')
  await land()
  assert.equal(pipelinesCompiling(device), false)
  assert.equal(listSwapped(device, [pipeline], gate), true)
  assert.equal(told.length, 0, 'no image drew without it: nothing to draw again')
})

// One stage of a chain (`stageSwapped`), what a caller of many stages with no list held ANDs in
// turn — the sampled lighting's kernels and its volume's —: an absent stage counts as compiled, a
// compiling one is swapped in, the next asked whatever it answered. Before, the sampled lighting kept
// a twin of it (`missing`) in its volume's module.
test('one stage swapped in: an absent one compiled, each of a run of them followed whatever the others answer', async () => {
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const first = preparedPipeline(device, triangle('stage first')),
    second = preparedPipeline(device, triangle('stage second'))
  const gate = tellingGate()
  assert.equal(stageSwapped(device, undefined, gate), true, 'an absent stage holds nothing back')
  let ready = stageSwapped(device, first, gate)
  ready = stageSwapped(device, second, gate) && ready
  assert.equal(ready, false, 'compiling: the pass draws without them')
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  assert.ok(first.pending && second.pending, 'both started, whatever the first answered')
  for (let tries = 0; tries < 5 && !(first.ready && second.ready); tries++) await land()
  await land()
  assert.deepEqual(gate.told, [CAUSE.programLanded, CAUSE.programLanded], 'each landing told once')
  assert.equal(stageSwapped(device, first, gate), true, 'landed: only read')
  assert.equal(gate.told.length, 2)
})

// One way to ask a chain: a list held (`listSwapped`) or each stage in turn (`stageSwapped`). Before,
// a variadic form beside them made an array at every image of every pass that asked through it.
test('a chain is asked through a list held or stage by stage, never a variadic form', async () => {
  const fullscreen = await import('./fullscreen.ts')
  assert.equal(Reflect.has(fullscreen, 'chainSwapped'), false)
})
