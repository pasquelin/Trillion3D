// Whether rays march through the field is read from the view's reflection's one reader of its
// settings, once an image (`encodeDistanceFields`): the readiness of the trace those settings read is
// the view's own, never a second reader's beside it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { disposeDistanceFields } from './frame.ts'
import { rig } from './frameRig.fixture.ts'

test("the march through the field is the view's reflection's settings', read once an image", async (t) => {
  const seen = rig(1)
  t.after(() => disposeDistanceFields(seen.rt))
  let reads = 0
  const reflection = {
    settings: () => (reads++, { marchesField: true }),
  }
  Object.assign(seen.rt.gpu, { reflection })
  Object.assign(seen.rt, { blendState: { waterItems: [] } })
  await seen.image()
  assert.equal(reads, 1, 'its one reader, read once')
  await seen.image()
  assert.equal(reads, 2)
})
