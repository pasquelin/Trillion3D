// A view at rest and the wind rising (`bladesFrame.ts`): drawn again once it rises, another view having
// drawn the image, or the page having written it, and its blades moving from then on.
import test from 'node:test'
import assert from 'node:assert/strict'
import {
  settingsWritten,
  settingWriter,
  trackSettings,
} from '../../../../../../sdk-core/src/contracts/settingRules.ts'
import { Object3D } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import type { WebgpuPagesRuntime } from '../../../../frame/backend/runtime.ts'
import { bladesMoveBySelf, bladesMoving, bladesWindBuffersOf, encodeBlades } from './bladesFrame.ts'
import { camera, grassOn, nextImage, ready, session } from './bladesFrame.fixture.ts'
import { WIND_RULES } from '../../../../../../sdk-core/src/contracts/windOptions.ts'
import { createFrameGateCore } from '../../../../frame/gate/gateCore.ts'
import { creeRig } from '../../../../../../../tests/kit/device/cameraRig.ts'
import { windSpeed } from './bladesFrameKit.fixture.ts'

// A view at rest whose last image saw still air is drawn again once the wind rises, though another
// view drew the world's image the wind rose at: its blades, sown at its last image, are bent anew.
test('a view at rest is drawn again once the wind rises, another view having drawn it', async () => {
  const { store } = grassOn()
  const { device, rt, clock } = session(store)
  await ready(device)
  windSpeed(rt, 0)
  const aside = { ...rt.gpu, viewKey: {} }
  const besides = { ...rt, gpu: aside } as unknown as WebgpuPagesRuntime
  const cam = camera()
  for (let k = 0; k < 2; k++) {
    clock[0] += 1 / 60
    nextImage(rt)
    encodeBlades(rt, device, device.createCommandEncoder(), cam)
    encodeBlades(besides, device, device.createCommandEncoder(), cam)
  }
  assert.equal(bladesMoving(besides), false, 'still air: at rest')
  // The wind rises; the main view alone draws the world's next image.
  windSpeed(rt, 3)
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoving(besides), true, 'the wind rose since its image: drawn again')
})

// A view drawn less than one image of the world in two — a second view of an editor —: the wind blew
// in the images it skipped, then the world stood (its clock paused, its last advance moving
// nothing): the view's blades still stand in the pose of its last image, behind the world's — it
// is drawn again to take the world's.
test('a view that skipped the images the wind blew in is drawn again, the world since stood', async () => {
  const { store } = grassOn()
  const { device, rt, clock } = session(store)
  await ready(device)
  const aside = { ...rt.gpu, viewKey: {} }
  const besides = { ...rt, gpu: aside } as unknown as WebgpuPagesRuntime
  const cam = camera()
  const image = (seconds: number, both: boolean) => {
    clock[0] += seconds
    nextImage(rt)
    encodeBlades(rt, device, device.createCommandEncoder(), cam)
    if (both) encodeBlades(besides, device, device.createCommandEncoder(), cam)
  }
  // The wind blows, both views drawn; then the world stands, both drawn till their blades rest.
  for (let k = 0; k < 3; k++) image(1 / 60, true)
  for (let k = 0; k < 2; k++) image(0, true)
  assert.equal(bladesMoving(besides), false, 'a still world: at rest')
  // The main view alone draws an image the wind blows in, then one the world stands in.
  image(1 / 60, false)
  image(0, false)
  assert.equal(bladesMoving(besides), true, 'its blades behind the world: drawn again')
  encodeBlades(besides, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoveBySelf(besides), true, 'the image drawn bends its blades')
})

// One view at rest in still air: the page writes the world's wind (`world.wind`, its family's
// writer): the frame's entry draws the view again (`followSettings`), and the image it draws bends
// its blades — they move by themselves from then on.
test('a lone view at rest is drawn again when the page writes the wind, and its blades move', async () => {
  const { store } = grassOn()
  const { device, rt, clock } = session(store)
  await ready(device)
  const context = trackSettings(rt.context as object) as Record<string, unknown>
  const write = settingWriter(WIND_RULES, context as never)
  write('windSpeed' as never, 0 as never)
  const gate = createFrameGateCore(1),
    { camera: rig } = creeRig(),
    source = new Object3D()
  /** The frame's entry, then its keep: whether the view held its image. */
  const held = () => {
    const kept = gate.enterFrame(context as never, rig, [800, 600], source, [])
    gate.keep()
    return kept
  }
  const cam = camera()
  for (let k = 0; k < 4 && !held(); k++) {
    clock[0] += 1 / 60
    nextImage(rt)
    encodeBlades(rt, device, device.createCommandEncoder(), cam)
  }
  assert.equal(held(), true, 'the view rests')
  assert.equal(bladesMoving(rt), false, 'still air: nothing draws it again')
  write('windSpeed' as never, 3 as never)
  assert.equal(held(), false, 'the wind written: drawn again')
  clock[0] += 1 / 60
  nextImage(rt)
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  assert.equal(bladesMoveBySelf(rt), true, 'the image drawn bends its blades')
  assert.equal(bladesMoving(rt), true, 'and draws it again while the wind blows')
})

// A session that leaves a world gives back the wind buffer it wrote for it: the world keeps its
// wind, the session its buffer for the worlds it still draws alone.
test('a session that changes world three times holds one wind buffer, the world it draws', async () => {
  const { store } = grassOn()
  const { device, rt, clock } = session(store)
  await ready(device)
  const cam = camera()
  encodeBlades(rt, device, device.createCommandEncoder(), cam)
  for (let k = 0; k < 3; k++) {
    ;(rt.context as { grassBlades: unknown }).grassBlades = grassOn().store
    settingsWritten(rt.context)
    clock[0] += 1 / 60
    nextImage(rt)
    encodeBlades(rt, device, device.createCommandEncoder(), cam)
  }
  assert.equal(bladesWindBuffersOf(device), 1)
})
