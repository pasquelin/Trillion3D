// The blades' image under a wake (`bladesFrame.ts`, `pushers.ts`): a view whose push field still
// lives is drawn again, however short its images, until the wake has stood back up.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { bladesMoving, encodeBlades, groundHeightAt } from './bladesFrame.ts'
import { camera, grassOn, nextImage, ready, session } from './bladesFrame.fixture.ts'
import { windSpeed } from './bladesFrameKit.fixture.ts'
import { ensurePushField } from './pushers.ts'

/** A still session of the blades, no wind, the camera standing, a node treading the grass over
 *  one image then taken away: what is left is its wake. */
async function trodden() {
  const { store, entry } = grassOn()
  const kit = session(store)
  await ready(kit.device)
  windSpeed(kit.rt, 0)
  const cam = camera()
  const node = new Group()
  node.position.set(24, groundHeightAt(entry.samples, 24, 26) + 0.2, 26)
  node.updateWorldMatrix(true, false)
  entry.pushers.add(node, { radius: 0.5 })
  const image = (seconds: number) => {
    kit.clock[0] += seconds
    nextImage(kit.rt)
    encodeBlades(kit.rt, kit.device, kit.device.createCommandEncoder(), cam)
  }
  image(1 / 60)
  node.position.x += 0.05
  node.updateWorldMatrix(true, false)
  image(1 / 60)
  entry.pushers.remove(node)
  return { ...kit, image, field: ensurePushField(kit.device, kit.rt.gpu) }
}

test('a wake lives through images too short to sink it: the view is drawn again, never frozen', async () => {
  const { rt, image, field } = await trodden()
  // A fast screen's images: each sinks the field by less than a step, gathered, not drawn.
  for (let k = 0; k < 3; k++) {
    image(1 / 240)
    assert.equal(field.drawn, false, `image ${k}: gathered, not drawn`)
    assert.equal(bladesMoving(rt), true, `image ${k}: the wake still lives, drawn again`)
  }
  image(1 / 240)
  assert.equal(field.drawn, true, 'four of them sink it by a step')
})

test('a wake stops drawing the view once its blades stand again, at trampleDuration, not the field’s life', async () => {
  const { rt, image } = await trodden()
  let seconds = 0
  while (seconds < 10) {
    image(1 / 60)
    seconds += 1 / 60
    if (!bladesMoving(rt)) break
  }
  // The default variety stands again 5 s after a step (`trampleDuration`): a frame or so after.
  assert.ok(seconds > 4.8 && seconds < 5.2, `drawn again for ${seconds.toFixed(2)} s`)
})
