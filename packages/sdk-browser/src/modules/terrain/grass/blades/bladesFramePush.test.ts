// The blades' image under a wake (`bladesFrame.ts`, `pushers.ts`): a view whose push field still
// lives is drawn again, however short its images, until the wake has stood back up.
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import { settingsWritten } from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import { bladesMoveBySelf, bladesMoving, encodeBlades, groundHeightAt } from './bladesFrame.ts'
import { blades, camera, grassOn, nextImage, ready, session } from './bladesFrame.fixture.ts'
import { windSpeed } from './bladesFrameKit.fixture.ts'
import { ensurePushField } from './pushers.ts'
import { PUSHER_REACH } from './pusherList.ts'
import { PUSH_LIFE_SECONDS, PUSH_UPDATE } from './pushWgsl.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'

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
  return { ...kit, cam, image, field: ensurePushField(kit.device, kit.rt.gpu) }
}

test('a wake lives through images too short to sink it: the view is drawn again, never frozen', async () => {
  const { rt, image, field } = await trodden()
  // A fast screen's images: each sinks the field by less than a step, gathered, not drawn.
  for (let k = 0; k < 3; k++) {
    image(1 / 240)
    assert.equal(field.drawn, false, `image ${k}: gathered, not drawn`)
    assert.equal(bladesMoving(rt), true, `image ${k}: the wake still lives, drawn again`)
    assert.equal(bladesMoveBySelf(rt), false, `image ${k}: no blade turned, nothing moved`)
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

test('a view sinks its wake by its own seconds: drawn one image in two, by both; redone at its number, by none', async () => {
  const { rt, device, clock, cam, field } = await trodden()
  const aside = { ...rt.gpu, viewKey: {} }
  const besides = { ...rt, gpu: aside } as unknown as WebgpuPagesRuntime
  // Another view draws the world's image between two of this view's.
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(besides, device, device.createCommandEncoder(), cam)
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  const fall = field.update.words.f[PUSH_UPDATE.at.fall]!
  assert.ok(
    Math.abs(fall - 2 / 60 / PUSH_LIFE_SECONDS) < 1e-6,
    `sunk by ${fall * PUSH_LIFE_SECONDS} s`,
  )
  // Judged not drawn and done again: a frame more, no image counted.
  const now = field.now,
    then = field.then
  ;(rt.run as { frame: number }).frame++
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(field.now, now, 'redone: the field not turned')
  assert.equal(field.then, then, 'redone: its motion read as the image first drew it')
})

test('a view that changes to a world at the same revision follows its wake: its blades are trodden', async () => {
  // A world whose every variety stands under a foot: no wake.
  const still = grassOn()
  still.entry.variety = { ...blades, blades: { ...blades.blades, trampleDepth: 0 } }
  const kit = session(still.store)
  await ready(kit.device)
  windSpeed(kit.rt, 0)
  const cam = camera()
  const image = () => {
    kit.clock[0] += 1 / 60
    nextImage(kit.rt)
    encodeBlades(kit.rt, kit.device, kit.device.createCommandEncoder(), cam)
  }
  image()
  // A world of the default variety, born at the same revision, a node treading it.
  const trodden = grassOn()
  assert.equal(trodden.store.revision, still.store.revision)
  ;(kit.rt.context as { grassBlades: unknown }).grassBlades = trodden.store
  settingsWritten(kit.rt.context)
  const node = new Group()
  node.position.set(24, groundHeightAt(trodden.entry.samples, 24, 26) + 0.2, 26)
  node.updateWorldMatrix(true, false)
  trodden.entry.pushers.add(node, { radius: 0.5 })
  image()
  image()
  assert.equal(ensurePushField(kit.device, kit.rt.gpu).drawn, true, 'the foot sinks the field')
})

test('a pusher that walks into a held view draws it again; one standing out of reach does not', async () => {
  const { store, entry } = grassOn()
  const kit = session(store)
  await ready(kit.device)
  windSpeed(kit.rt, 0)
  const cam = camera()
  const image = () => {
    kit.clock[0] += 1 / 60
    nextImage(kit.rt)
    encodeBlades(kit.rt, kit.device, kit.device.createCommandEncoder(), cam)
  }
  // A held view: an image drawn, no wind, no pusher.
  image()
  assert.equal(bladesMoving(kit.rt), false, 'nothing moves: the view is held')
  // A node standing still far out of the field's reach changes nothing.
  const far = new Group()
  far.position.set(24, 0, 30 + 3 * PUSHER_REACH)
  far.updateWorldMatrix(true, false)
  entry.pushers.add(far, { radius: 0.5 })
  assert.equal(bladesMoving(kit.rt), false, 'a pusher out of reach: still held')
  far.position.x += 1
  far.updateWorldMatrix(true, false)
  assert.equal(bladesMoving(kit.rt), false, 'moving out of reach: still held')
  // A node that walks into the grass of the held view: its wake is drawn.
  const node = new Group()
  node.position.set(24, groundHeightAt(entry.samples, 24, 26) + 0.2, 26)
  node.updateWorldMatrix(true, false)
  entry.pushers.add(node, { radius: 0.5 })
  assert.equal(bladesMoving(kit.rt), true, 'a pusher arrived within reach: drawn again')
  image()
  node.position.x += 0.05
  node.updateWorldMatrix(true, false)
  assert.equal(bladesMoving(kit.rt), true, 'it walks: drawn again')
})

/** A sun overhead lighting `rt`, its clipmaps about `origin`, and the boxes the blades tell its
 *  maps: a moving one for the dynamic layer, a still one for the static. */
function lit(rt: WebgpuPagesRuntime, origin: number[]) {
  const told: { lo: number[]; hi: number[]; moving: boolean }[] = []
  const sun = { originWorld: origin, lightDirection: [0, -1, 0], levelBias: 0 }
  ;(rt as { lights: unknown }).lights = {
    changes: {
      worldChanged: (lo: ArrayLike<number>, hi: ArrayLike<number>, moving = false) =>
        told.push({ lo: Array.from(lo), hi: Array.from(hi), moving }),
    },
    pagedShadow: {
      state: { cache: { entryList: [{ view: rt.views.active.id, typeTag: 0, clipmap: sun }] } },
    },
  }
  return told
}

test('a wake stood back up turns the shadows’ near levels back to the static layer at once, drawn whole again', async () => {
  const { rt, image } = await trodden()
  const told = lit(rt, [24, 2, 26])
  let moved = false,
    seconds = 0
  while (seconds < 10) {
    told.length = 0
    image(1 / 60)
    seconds += 1 / 60
    moved ||= told.some((b) => b.moving)
    if (!bladesMoving(rt)) break
  }
  assert.ok(moved, 'the wake lying: the near levels drawn in the dynamic layer')
  // The image the wake stands again: the near levels' static layer drawn again, whole, in the pose
  // of the rest, and their dynamic layer no more — not a hold of images later.
  assert.deepEqual(
    told.map((b) => b.moving),
    [false],
    `${seconds.toFixed(2)} s: the static layer told once`,
  )
  told.length = 0
  for (let k = 0; k < 3; k++) image(1 / 60)
  assert.deepEqual(told, [], 'still after: nothing more')
})

test('a push moves the shadows of the blades about its wake alone, never every page of the near levels', async () => {
  const { store, entry } = grassOn()
  const kit = session(store)
  await ready(kit.device)
  windSpeed(kit.rt, 0)
  const cam = camera()
  const told = lit(kit.rt, [24, 2, 26])
  const image = () => {
    kit.clock[0] += 1 / 60
    nextImage(kit.rt)
    encodeBlades(kit.rt, kit.device, kit.device.createCommandEncoder(), cam)
  }
  image()
  told.length = 0
  // A node walks into the meadow: the pages its wake may reach turn dynamic, the static layer of
  // those alone drawn again without their blades; the rest of the meadow keeps its cache.
  const node = new Group()
  node.position.set(24, groundHeightAt(entry.samples, 24, 26) + 0.2, 26)
  node.updateWorldMatrix(true, false)
  entry.pushers.add(node, { radius: 0.5 })
  for (let k = 0; k < 3; k++) {
    image()
    node.position.x += 0.05
    node.updateWorldMatrix(true, false)
  }
  assert.ok(told.some((b) => !b.moving) && told.some((b) => b.moving), 'both layers told')
  for (const b of told)
    assert.ok(
      b.lo[0] <= 24 && b.hi[0] >= 24.1 && b.lo[2] <= 26 && b.hi[2] >= 26,
      `${JSON.stringify(b)} holds the wake`,
    )
  for (const b of told)
    assert.ok(
      b.hi[0] - b.lo[0] < 16 && b.hi[2] - b.lo[2] < 16,
      `${JSON.stringify(b)}: about the wake alone`,
    )
})
