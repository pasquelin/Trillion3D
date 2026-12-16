// The blades of a view whose device is replaced (`bladesFrame.ts`), and what an image's scratch
// leaves named after it: the old device runs nothing more, so what the view held on it is destroyed
// at once — not left on a retire list no submit of it will walk —, and no image holds a view's
// terrain frame past its end.
import test from 'node:test'
import assert from 'node:assert/strict'
import { bladesSeedAxes, bladesWindBuffersOf, encodeBlades } from './bladesFrame.ts'
import { camera, grassOn, nextImage, ready, session } from './bladesFrame.fixture.ts'

test("a view's draws, lay and wind buffers on a replaced device are destroyed at once", async () => {
  const { store } = grassOn()
  const old = session(store)
  await ready(old.device)
  const cam = camera()
  encodeBlades(old.rt, old.device, old.device.createCommandEncoder(), cam)
  const labels = [
    'Trillion3D grass blades draw',
    'Trillion3D grass lay',
    'Trillion3D grass view wind',
    'Trillion3D grass wind',
  ]
  const held = old.fake.buffers.filter(
    (buffer) => buffer.label !== undefined && labels.includes(buffer.label),
  )
  assert.deepEqual([...new Set(held.map((buffer) => buffer.label))].sort(), [...labels].sort())
  assert.equal(bladesWindBuffersOf(old.device), 1)
  // The session's device replaced: its next image draws on the new one.
  const next = session(store)
  await ready(next.device)
  ;(old.rt.gpu as { device: GPUDevice }).device = next.device
  nextImage(old.rt)
  assert.equal(encodeBlades(old.rt, next.device, next.device.createCommandEncoder(), cam), 6)
  for (const buffer of held)
    assert.ok(old.fake.destroyed.includes(buffer as never), `${buffer.label}: destroyed now`)
  assert.equal(bladesWindBuffersOf(old.device), 0, "the old device's winds forgotten")
  assert.equal(bladesWindBuffersOf(next.device), 1)
})

test("no image's scratch names the terrain's axes after it", async () => {
  const { store } = grassOn()
  const { device, rt } = session(store)
  await ready(device)
  assert.equal(encodeBlades(rt, device, device.createCommandEncoder(), camera()), 6)
  assert.equal(bladesSeedAxes(), undefined)
})
