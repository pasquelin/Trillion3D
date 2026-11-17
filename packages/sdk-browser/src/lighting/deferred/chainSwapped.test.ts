// A chain a frame's pass binds, swapped in (`chainSwapped`, `fullscreen.ts`): the session's first
// image waits for it; after it no frame is held while it compiles — the pass draws without it —, a
// page's read waits for it and its landing draws a view at rest again, once a program.
import test from 'node:test'
import assert from 'node:assert/strict'
import { chainSwapped, listSwapped, preparedPipeline } from './fullscreen.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  swapsSettled,
  type LandingGate,
} from './compileLedger.ts'
import { gatedDevice } from './gatedDevice.fixture.ts'
import { triangle } from './fullscreen.fixture.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'

/** A frame gate that keeps what it is told. */
const telling = () => {
  const told: number[] = []
  const gate: LandingGate = { resourcesChanged: (cause) => void told.push(cause) }
  return { told, gate }
}

test("a chain swapped in after the session's first image holds no frame: a page's read waits for it, and its landing draws the view again", async () => {
  const { device, land } = gatedDevice()
  noteFirstImage(device)
  const first = preparedPipeline(device, triangle('chain first')),
    second = preparedPipeline(device, triangle('chain second'))
  const { told, gate } = telling()
  assert.equal(
    chainSwapped(device, gate, first, undefined, second),
    false,
    'compiling: the pass draws without it',
  )
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for it')
  assert.ok(first.pending && second.pending, 'every program started, whatever the first answers')
  assert.ok(swapsSettled(device), "a page's read waits for it")
  assert.equal(chainSwapped(device, gate, first, second), false)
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
  const { told, gate } = telling()
  assert.equal(chainSwapped(device, gate, pipeline), false)
  assert.equal(pipelinesCompiling(device), true, 'the first image is drawn with it')
  await land()
  assert.equal(pipelinesCompiling(device), false)
  assert.equal(chainSwapped(device, gate, pipeline), true)
  assert.equal(told.length, 0, 'no image drew without it: nothing to draw again')
})
