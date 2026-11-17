// The field-sky occlusion's programs, each not compiled, are swapped in (`compiledOrSwapped`, `dfaoProgramsReady`): asked
// before the session's first image, which waits for them; started after it, no frame held — the image draws no occlusion
// meanwhile —, a page's read waiting for them, each landing telling the gate `programLanded`, which draws the view again. Red
// before: they were asked after the first image too, so the first field that landed after it — the global field's passes, a mesh
// made at run time — held every frame while the whole chain compiled: the view stood frozen (#1599).
// Mutant: in `ao/pipelines.ts`, `s/programSwapped\(device, (.*?), gate\)/(\1.ask(), \1.ready)/g`,
// red (the second test).
import test from 'node:test'
import assert from 'node:assert/strict'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { CAUSE } from '../../../diagnostic/why/names.ts'
import {
  noteFirstImage,
  pipelinesCompiling,
  pipelinesSettled,
  swapsSettled,
} from '../../deferred/compileLedger.ts'
import { dfaoPrograms, dfaoProgramsReady } from './pipelines.ts'

/** An image that traces the cones against the global field alone: `dfaoProgramsReady`'s `global`, `objects`, `traverseMips`. */
const USE = [true, false, false] as const

test('before the first image the occlusion programs are asked: the first image waits for them', async () => {
  const { device } = fakeDevice()
  const gate = { resourcesChanged: () => undefined }
  assert.equal(dfaoProgramsReady(device, dfaoPrograms(device), ...USE, gate), false)
  assert.equal(pipelinesCompiling(device), true, 'the frames wait for them')
  await pipelinesSettled(device, true)
})

test('after it no frame waits for them: the image goes without, their landing draws the view again', async () => {
  const { device } = fakeDevice()
  noteFirstImage(device)
  const told: number[] = []
  const gate = { resourcesChanged: (cause: number) => void told.push(cause) }
  const programs = dfaoPrograms(device)
  assert.equal(
    dfaoProgramsReady(device, programs, ...USE, gate),
    false,
    'drawn without the occlusion',
  )
  assert.equal(pipelinesCompiling(device), false, 'no frame waits for them')
  const landing = swapsSettled(device)
  assert.ok(landing, "a page's read waits for them")
  assert.deepEqual(told, [], 'not landed yet')
  await landing
  assert.ok(told.length > 0, 'their landing draws the view again')
  assert.ok(told.every((cause) => cause === CAUSE.programLanded))
  assert.equal(dfaoProgramsReady(device, programs, ...USE, gate), true)
})
