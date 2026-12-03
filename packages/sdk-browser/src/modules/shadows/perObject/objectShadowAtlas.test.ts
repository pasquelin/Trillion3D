// The atlases of a view's translucent object shadows give a slot a subject: a frame with fewer
// subjects than the last gives that many slots, where the list kept the largest length it had
// seen, its tail filled with nulls every reader walked.
import test from 'node:test'
import assert from 'node:assert/strict'
import { installGpuGlobals } from '../../../../../../tests/kit/fakeDevice/globals.ts'
import { fakeDevice } from '../../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import type { ObjectShadowSubject } from './objectShadowSubjects.ts'
import { objectShadowAtlasesOf, releaseObjectShadowAtlases } from './objectShadowAtlas.ts'

const subjects = (count: number) =>
  Array.from(
    { length: count },
    () => ({ projection: { resolutionX: 16, resolutionY: 16 } }) as unknown as ObjectShadowSubject,
  )

test("a frame's slots are its subjects', one each, however many the frame before had", () => {
  installGpuGlobals()
  const { device } = fakeDevice()
  const rt = { gpu: {} } as Parameters<typeof objectShadowAtlasesOf>[0]
  const three = objectShadowAtlasesOf(rt, device, subjects(3), 256)!
  assert.equal(three.slots.length, 3)
  assert.ok(
    three.slots.every((slot) => slot !== null),
    'each subject fits',
  )
  const one = objectShadowAtlasesOf(rt, device, subjects(1), 256)!
  assert.equal(one, three, 'the same atlases, written in place')
  assert.equal(one.slots.length, 1, 'a slot for the one subject, no tail')
  assert.notEqual(one.slots[0], null)
  releaseObjectShadowAtlases(rt.gpu)
})
