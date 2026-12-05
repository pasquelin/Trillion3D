// The read of a box capture that saw through an opening (`cubeCapturesAt`, `compositeWgsl.ts`), run in JavaScript by `shaderRun`
// over the records the host packs (`packCubeCaptures`): two rooms side by side along x, a box capture each, sharing the opening's
// plane at x = 2; a mirror floor's point in the near room reflects a ray toward the far room. The near capture's distance, read
// along the vector it is read along, says whether its texel lies on its box (kept) or beyond it (handed to the capture the ray
// enters next, read with that capture's own projection); with no capture beyond, the texel is kept.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  box,
  room,
  near,
  far,
  unit,
  close,
  NEAR_EXIT,
  FAR_EXIT,
  distanceRead,
  fadeAt,
  read,
} from './beyondBox.fixture.ts'

test('a texel the near capture saw on its own box is kept: its distance read along its own vector, its colour taken', () => {
  const { specular, reads } = read([near, far], Math.hypot(...NEAR_EXIT))
  const at = distanceRead(reads)
  assert.ok(at, 'the near capture’s distance is read')
  close(unit(at.direction), unit(NEAR_EXIT), 'along the vector to its box’s exit')
  close(specular, [1, 0, 0, 0], 'the near room’s colour, nothing let through')
  assert.ok(!reads.some((r) => r.texture === 'cube' && r.layer === 1), 'the far cube is not read')
})

test('a texel the near capture saw beyond its box goes to the capture the ray enters next, read along that capture’s own box', () => {
  const { specular, reads } = read([near, far], 10)
  assert.ok(distanceRead(reads), 'the near capture’s distance is read')
  assert.ok(!reads.some((r) => r.texture === 'cube' && r.layer === 0), 'the near cube is not taken')
  const farRead = reads.find((r) => r.texture === 'cube' && r.layer === 1)
  assert.ok(farRead, 'the far cube is read')
  close(unit(farRead.direction), unit(FAR_EXIT), 'along the far box’s own exit')
  close(specular, [0, 1, 0, 0], 'the far room’s colour, nothing let through')
})

test('a texel beyond the box with no capture beyond it is kept, as a lone room’s window shows outside', () => {
  const { specular, reads } = read([near], 10)
  assert.ok(distanceRead(reads), 'the near capture’s distance is read')
  close(specular, [1, 0, 0, 0], 'the near room’s colour, as before')
})

test('the distance is read texel by texel, the four about the vector, so a door frame’s edge is never blended', () => {
  const at = distanceRead(read([near, far], 10).reads)
  assert.equal(at?.sampler, 'nearest')
})

test('a box capture that covers nothing at the point reads no distance and hands nothing on', () => {
  // Under the near room's floor: inside its reach, outside its box and its fade.
  const { specular, reads } = read([near, far], 10, { at: [0, -0.5, 0] })
  assert.ok(!distanceRead(reads), 'no distance read')
  close(specular, [0, 0, 0, 1], 'nothing taken, everything let through')
})

test('the next capture is one past the opening: a box nested in the room, ahead of the point, is not it', () => {
  // An alcove's box the ray crosses inside the near room, before its exit.
  const alcove = box('alcove', [1.5, 0.6, 0], [0.4, 0.4, 0.4])
  const { specular, reads } = read([near, far, alcove], 10)
  assert.ok(!reads.some((r) => r.texture === 'cube' && r.layer === 2), 'the alcove is not read')
  close(specular, [0, 1, 0, 0], 'the far room')
})

test('the next capture is one the capture could have seen: a box past what it saw is not it', () => {
  // A metre's gap between the rooms; the near capture saw a wall 0.3 m past its exit.
  const gapped = room('far', 5)
  const { specular } = read([near, gapped], Math.hypot(...NEAR_EXIT) + 0.3)
  close(specular, [1, 0, 0, 0], 'the near room, kept')
})

test('the next room shows in the place of the through capture, before a larger capture that holds both rooms', () => {
  const house = box('house', [2, 1.5, 0], [4, 1.5, 2])
  const { specular } = read([near, far, house], 10)
  close(specular, [0, 1, 0, 0], 'the far room, the house left nothing')
})

test('the next room takes the through capture’s own share where that capture fades', () => {
  // The near room faded over a metre: the floor's point half a metre inside its shrunk box's reach.
  const x = 0.5 / 0.7
  const alpha = 1 - x * x * (3 - 2 * x)
  const { specular } = read([room('near', 0, 1), far], 10)
  close(specular, [0, alpha, 0, 1 - alpha], 'the far room at the near room’s share')
})

test('a point within the next box’s fade counts the next room once: its own share, then the near room’s in its place', () => {
  // A few centimetres from the opening, inside both fades: the near room faded over a metre, the far box over two.
  const nearShare = fadeAt(0.45, 1)
  const farShare = fadeAt(Math.hypot(1.05, 0.5), 2)
  assert.ok(nearShare > 0 && nearShare < 1 && farShare > 0 && farShare < 1, 'inside both fades')
  const { specular } = read([room('near', 0, 1), room('far', 4, 2)], 10, { at: [1.95, 0.5, 0] })
  const green = farShare + (1 - farShare) * nearShare
  close(specular, [0, green, 0, 1 - green], 'the far room at its share and at the near room’s')
})
