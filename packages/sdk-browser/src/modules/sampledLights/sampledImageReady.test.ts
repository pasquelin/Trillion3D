// An image of the sampled lighting waits for every kernel it binds (`imageReady`): none is encoded
// while one compiles, so no pass is ever set a pipeline still in flight.
import test from 'node:test'
import assert from 'node:assert/strict'
import { CLEAR_RESOLVED_ENTRY } from './clearResolvedWgsl.ts'
import { sampledView } from './sampledView.fixture.ts'

/** Some turns of the event loop: the compiles not held land in them. */
async function turns() {
  for (let k = 0; k < 20; k++) await new Promise((resolve) => setImmediate(resolve))
}

// Fails where the image waits for every kernel but the one that marks the empty tiles' resolved
// light: the shading then sets a pipeline not yet compiled.
test('no image is encoded while the kernel that clears the empty tiles compiles', async () => {
  const { image, land } = sampledView(CLEAR_RESOLVED_ENTRY)
  for (let i = 2; i < 8; i++) {
    assert.equal(image(i), false, `image ${i} waits`)
    await turns()
  }
  land()
  await turns()
  assert.equal(image(20), true, 'encoded once it compiled')
})
