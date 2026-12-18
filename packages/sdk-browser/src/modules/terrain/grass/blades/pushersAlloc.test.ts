// The allocation measure first, alone in its process: it sets the optimiser's flags before any code here is compiled.
import { grown, SAMPLES } from '../../../../../../math/src/heapGrowth.fixture.ts'
import test from 'node:test'
import assert from 'node:assert/strict'
import { Group } from '../../../../../../sdk-core/src/world/object/object3d.ts'
import {
  createPusherList,
  gatherPushers,
  pushersMovedSince,
  type PusherSources,
} from './pusherList.ts'
import { ensurePushField, stepPushField } from './pushers.ts'
import { createMeadowPushers } from './pushersApi.ts'

// A device whose writes keep nothing: what is measured is the frame's own code.
Object.assign(globalThis, {
  GPUTextureUsage: { TEXTURE_BINDING: 4, RENDER_ATTACHMENT: 16 },
  GPUBufferUsage: { UNIFORM: 64, COPY_DST: 8 },
})
const device = {
  createTexture: () => ({ createView: () => ({}) }),
  createBuffer: ({ size }: GPUBufferDescriptor) => ({ size }),
  queue: { writeBuffer() {} },
} as unknown as GPUDevice

// A walker crossing a meadow among rolling bodies and a page's pusher, the eye following, the clock
// running and pausing: the field stepped and the pushers gathered at every frame.
test('a frame of the pushers — gathered, stepped, moving, paused, looked at by a held view — allocates nothing', () => {
  const field = ensurePushField(device, { viewKey: {} })
  const body = { feet: new Float64Array([0, 0, 0]), velocity: new Float64Array([1.2, 0, 0.3]) }
  // The physics' list as the session writes it (`bodiesNear`, measured on its own in
  // `physics/bodies/bodiesNearAlloc.test.ts`): the character, then a rolling ball.
  const bodiesNear = (_eye: ArrayLike<number>, _r: number, out: Float32Array, at: number) => {
    const o = at * 6
    out[o] = body.feet[0]
    out[o + 1] = 0.34
    out[o + 2] = body.feet[2]
    out[o + 3] = 0.34
    out[o + 4] = body.velocity[0]
    out[o + 5] = body.velocity[2]
    out[o + 6] = 1
    out[o + 7] = 0.2
    out[o + 8] = 1
    out[o + 9] = 0.2
    out[o + 10] = 2
    out[o + 11] = 0
    return at + 2
  }
  const page = createMeadowPushers(),
    node = new Group()
  page.add(node, { radius: 0.6 })
  const sources: PusherSources = {
    pages: [page],
    bodiesNear,
    character: null,
    groundAt: () => 0,
    groundTop: 0,
    reachUp: 0.6,
  }
  const list = createPusherList()
  let drawn = 0,
    held = 0,
    wide = 0
  // The eye and the clock read in place, as a view's frame hands them: no number crosses a call.
  // The page moves its node by the node's own setter (`setPosition`).
  const eye = new Float64Array(3),
    clock = { seconds: 0, time: 0, image: 0 }
  const step = (x: number, z: number, seconds: number, i: number) => {
    eye[0] = x
    eye[2] = z
    clock.seconds = seconds
    clock.time += seconds
    clock.image++
    const n = gatherPushers(list, eye, i, clock, sources)
    // The wake shortened and grown every 512 frames (a variety's trample edited): paths let go,
    // then the box spread over the whole window.
    const wake = i & 512 ? 2 : 1
    if (stepPushField(field, eye, clock, list.floats, n, true, wake)) drawn++
    if (field.wide > 0) wide++
    // A held view's next frame looks at them again, the node stepped on since or not.
    if (!pushersMovedSince(list, n, eye, sources)) held++
  }
  const frame = (i: number) => {
    const k = i & 3
    if (k === 0) {
      body.feet[0] = 3.25
      node.setPosition(2, 0, 0)
      step(3.25, 0, 0.016, i)
    } else if (k === 1) {
      body.feet[0] = 3.6
      node.setPosition(2.5, 0, 0)
      step(3.6, 0.5, 0.016, i)
    } else {
      // Paused, the eye still moving, then still.
      step(9.75, 0.5, 0, i)
    }
  }
  for (let i = 0; i < 100; i++) frame(i)
  assert.ok(drawn > 0)
  assert.ok(held > 0)
  const bytes = grown(frame, [frame, step, gatherPushers, stepPushField, pushersMovedSince])
  assert.ok(bytes < SAMPLES, `${bytes} bytes over ${SAMPLES} frames`)
  assert.ok(wide > 0, 'the box spread over the window')
})
