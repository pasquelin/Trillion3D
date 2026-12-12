// The timed image across the frame submit: when it closes, what runs after, and the sample numbers it takes.
import test from 'node:test'
import assert from 'node:assert/strict'
import { onSettled, retire } from '../../gpu/core/frameRetire.ts'
import {
  abandonFrameEncoder,
  abandonPart,
  createImagePart,
  openFrameEncoder,
  submitColorCopy,
  submitPart,
  withRenderEncoder,
} from './encoder.ts'
import { listedTimer, makerDevice, stubEncoder, submitting } from './encoder.fixture.ts'

/** The steps after an image's submit on `rt`, its view the main one, written in `order`: the
 *  lights' readback (`readback`) and the inspection (`inspect`); `device` answers its work done. */
function afterSubmit(rt: ReturnType<typeof submitting>, device: GPUDevice, order: string[]) {
  ;(rt.lights as { tiles?: unknown }).tiles = { submitted: () => void order.push('readback') }
  ;(rt.run as { inspect?: unknown }).inspect = () => void order.push('inspect')
  Object.assign(rt.views, { main: rt.views.active })
  Object.assign(device.queue, { onSubmittedWorkDone: () => Promise.resolve() })
  Object.assign(rt.run, { gpuFramesInFlight: 0 })
}

/** A device that takes its work, an image's run on it, its timer listing what it does in `calls`. */
function timedImage() {
  const device = makerDevice('takes')
  const rt = submitting(device)
  const calls: string[] = []
  listedTimer(rt, calls)
  return { device, rt, calls }
}

type Closing = (encoder: unknown, metadata: { submission: number }) => void

/** `timedImage`, its timer's close the one `closing` makes of the true one, the steps after the
 *  submit written in `order` (`afterSubmit`); `submit` submits one image. */
function closedBy(closing: (closed: Closing, order: string[]) => Closing) {
  const { device, rt, calls } = timedImage()
  const order: string[] = []
  const timer = (rt.timing as { gpuTiming: { submitted: Closing } }).gpuTiming
  timer.submitted = closing(timer.submitted, order)
  afterSubmit(rt, device, order)
  const submit = () => submitColorCopy(rt, device, createImagePart(rt, device), 1, 1, true)
  return { rt, calls, order, submit }
}

test('a part the queue took is never let go afterwards: abandoning it, or submitting it again, leaves the timer image as it is', () => {
  const { device, rt, calls } = timedImage()
  // withRenderEncoder abandons whatever its encode left, a part the encode submitted included.
  withRenderEncoder(rt, device, (encoder) => submitColorCopy(rt, device, encoder, 1, 1, true))
  assert.deepEqual(calls, ['marked', 'closed:1'])
  // A part submitted twice: the second answer is a settled refusal, which says nothing of the queue.
  const calls2: string[] = []
  listedTimer(rt, calls2)
  const part = createImagePart(rt, device)
  assert.equal(submitPart(rt, device, part), true)
  assert.equal(submitPart(rt, device, part), false)
  abandonPart(rt, part)
  assert.deepEqual(calls2, ['marked'])
})

test('the timed image closes as soon as the queue took the image, before the readbacks, the inspection and the trace', () => {
  const { rt, calls, order, submit } = closedBy(
    (closed, written) => (encoder, metadata) => (written.push('closed'), closed(encoder, metadata)),
  )
  submit()
  assert.deepEqual(order, ['closed', 'readback', 'inspect'])
  assert.deepEqual(calls, ['marked', 'closed:1'], 'the image keeps the revision it takes')
  assert.equal(rt.run.imageRevision, 1)
})

test('what the image retired goes whatever ended the frame submit: a throw, or a release that threw', () => {
  const probe = (device: GPUDevice) => {
    const held = { destroyed: false, destroy: () => void (held.destroyed = true) }
    retire(device, held)
    return held
  }
  const throwing = makerDevice('throws')
  const thrown = probe(throwing)
  assert.throws(
    () => submitColorCopy(submitting(throwing), throwing, stubEncoder(), 1, 1, true),
    /refused/,
  )
  assert.equal(thrown.destroyed, true)

  // The frame's encoder refused by the queue: its release throws, the retirements still go.
  const refusing = makerDevice('refuses')
  const rt = submitting(refusing)
  const frame = openFrameEncoder(rt, refusing)
  onSettled(frame, () => {
    throw new Error('release failed')
  })
  const refused = probe(refusing)
  assert.throws(() => submitColorCopy(rt, refusing, frame, 1, 1, true), /release failed/)
  assert.equal(refused.destroyed, true)
})

test('a timed image whose closing throws still reads back, inspects and counts: each post-submit step runs, the first error is thrown', () => {
  const { rt, order, submit } = closedBy(() => () => {
    throw new Error('closing failed')
  })
  assert.throws(submit, /closing failed/)
  assert.deepEqual(order, ['readback', 'inspect'])
  assert.equal(rt.run.imageRevision, 1)
})

test('an abandoned image takes its own sample number: no two closed samples share one, and the image revision is left as it is', () => {
  const { device, rt, calls } = timedImage()
  rt.run.imageRevision = 4
  openFrameEncoder(rt, device)
  submitPart(rt, device, createImagePart(rt, device))
  abandonFrameEncoder(rt)
  submitColorCopy(rt, device, createImagePart(rt, device), 1, 1, true)
  assert.deepEqual(calls, ['marked', 'unreached', 'closed:1', 'marked', 'closed:2'])
  assert.equal(rt.run.imageRevision, 5)
})

test('a timed part the queue refused closes the image the other parts reached when no frame encoder owns it, and leaves it to the frame encoder otherwise', () => {
  for (const framed of [false, true]) {
    const { device, rt, calls } = timedImage()
    submitPart(rt, device, createImagePart(rt, device))
    const refused = createImagePart(rt, device)
    if (framed) openFrameEncoder(rt, device)
    Object.assign(device.queue, { submit: () => undefined })
    submitColorCopy(rt, device, refused, 1, 1, true)
    assert.deepEqual(calls, framed ? ['marked', 'unreached'] : ['marked', 'unreached', 'closed:1'])
  }
})
