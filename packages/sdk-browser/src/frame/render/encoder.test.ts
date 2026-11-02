// `submitColorCopy` (lot 3): the `encoding-submit` trace publishes `pose: enginePose(run.gate.cam)`,
// never again `cameraPose(run.lastCamera)`. Under a rig the host does not walk, only the engine
// camera's world pose discriminates — the host camera's local pose does not move.
import test from 'node:test'
import assert from 'node:assert/strict'
import * as G from '../../scene/host/graph/graph.fixture.ts'
import { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import { Vector3 } from '../../../../sdk-core/src/world/math/vector3.ts'
import { installGpuGlobals } from '../../../../../tests/kit/fakeDevice/globals.ts'
import { BACKEND } from '../../../../../tests/kit/fakeDevice/fakeRecords.ts'
import { fakeDevice } from '../../../../../tests/kit/fakeDevice/fakeDevice.ts'
import { commitOnSubmit, commitSubmitted, onSettled } from '../../gpu/core/frameRetire.ts'
import { submitColorCopy, withRenderEncoder } from './encoder.ts'
import { camera, disposeQuadRun, quadBackend } from '../backend/testScenes.fixture.ts'
import { stubEncoder, submitting } from './encoder.fixture.ts'

/** The quad backend on a mock GPU, tracing every diagnostic into `events`. */
function tracedQuad() {
  installGpuGlobals()
  const events: Array<{ phase: string; context: Record<string, unknown> }> = []
  const { device } = fakeDevice(BACKEND)
  const { fixture, backend } = quadBackend(device, {
    diagnosticDetail: 'trace' as never,
    onDiagnostic: (event) => events.push(event),
  })
  return { events, fixture, backend }
}

test("encoding-submit: the traced pose is the engine camera's, not the host camera's local pose", async () => {
  const { events, fixture, backend } = tracedQuad()
  try {
    await backend.prepare()
    // Rig nobody else walks: the local host camera stays at the origin, only the rig carries the
    // translation. The traced pose must follow the rig, not the camera's local pose.
    const rig = new Object3D()
    rig.position.set(7, -1, 4)
    const hostCamera = G.perspectiveCamera(55, 1, 0.1, 100)
    rig.add(hostCamera)
    rig.updateWorldMatrix(true, false)
    const attendu = G.worldPosition(hostCamera, new Vector3()).toArray()
    assert.notDeepEqual(attendu, G.xyz(hostCamera.position), 'witness: the rig does move the eye')

    backend.render(hostCamera)
    await backend.flush()

    const submissions = events.filter((event) => event.phase === 'encoding-submit')
    assert.ok(submissions.length > 0, 'at least one traced submit')
    for (const event of submissions) {
      const pose = event.context.pose as { position: number[] } | null
      assert.ok(pose, 'the pose must not be null after a render')
      assert.deepEqual(pose.position, attendu)
    }
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

// The trace publishes the triangles drawn as the metrics do (the cut's selected), without the
// `pending` guard that hid `submittedTriangles`: a number once an image has been submitted, never
// `null`.
test("encoding-submit: drawnTriangles is the metrics' count, never null once the image is submitted", async () => {
  const { events, fixture, backend } = tracedQuad()
  try {
    await backend.prepare()
    const cam = camera()
    const submissions = () => events.filter((event) => event.phase === 'encoding-submit')
    /** An image drawn: its submit traces the count the run held as it went out — 0 before the GPU
     *  cut's first readback lands (#1483), its count after —, never null. An image that waits for
     *  its root cover submits no draw and traces none. Returns the submits it traced. The count is
     *  read as the image leaves; the trace channel hands its events over one microtask later
     *  (`../../diagnostic/events/frameEvents.ts`), so they are read once it has. */
    const image = async () => {
      const before = submissions().length
      backend.render(cam)
      const held = backend.metrics().drawnTriangles
      await Promise.resolve()
      const traced = submissions().slice(before)
      for (const { context } of traced) {
        assert.equal(typeof context.drawnTriangles, 'number')
        assert.equal(context.drawnTriangles, held)
      }
      return traced.length
    }
    let traced = await image()
    await backend.flush()
    traced += await image()
    assert.ok(traced > 0, 'an image traced its submit')

    assert.ok(
      (backend.metrics().drawnTriangles ?? 0) > 0,
      'witness: the camera does see the quad, or 0 would prove nothing',
    )
    for (const event of submissions()) assert.equal(typeof event.context.drawnTriangles, 'number')
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

// The timer's sample carries what the controller pairs the image's time with: the render scale it
// was drawn at (`../prepare/timing.ts`).
test('a timed image’s sample carries the render scale it was drawn at', async () => {
  installGpuGlobals()
  const events: Array<{ phase: string; context: Record<string, unknown> }> = []
  const { device } = fakeDevice({ ...BACKEND, features: ['timestamp-query'] })
  const { fixture, backend } = quadBackend(device, {
    diagnosticDetail: 'trace' as never,
    onDiagnostic: (event) => events.push(event),
  })
  try {
    await backend.prepare()
    backend.render(camera())
    await backend.flush()
    // The sample's readback lands a few tasks later.
    for (let wait = 0; wait < 5; wait++) await new Promise((done) => setTimeout(done, 5))
    const samples = events.filter((event) => event.phase === 'gpu-timing')
    assert.ok(samples.length > 0, 'an image was timed')
    for (const { context } of samples) assert.equal(context.renderScale, 1)
  } finally {
    disposeQuadRun(backend, fixture)
  }
})

test('an encoder the queue took commits; one the released session’s queue refused is dropped', () => {
  const ran: string[] = []
  const queue = { submits: 0, submit: () => void queue.submits++ }
  const device = { queue } as unknown as GPUDevice
  const taken = stubEncoder()
  commitOnSubmit(taken, () => ran.push('taken'))
  submitColorCopy(submitting(device), device, taken, 1, 1, true)
  assert.deepEqual(ran, ['taken'])

  // A released session's queue takes nothing and its count stands.
  const released = { submits: 3, submit: () => undefined }
  const gone = { queue: released } as unknown as GPUDevice
  const refused = stubEncoder()
  commitOnSubmit(refused, () => ran.push('refused'))
  submitColorCopy(submitting(gone), gone, refused, 1, 1, true)
  commitSubmitted(refused)
  assert.deepEqual(ran, ['taken'])
})

test('an encoder whose submit throws is dropped, never committed later', () => {
  const ran: string[] = []
  const device = {
    queue: {
      submits: 0,
      submit: () => {
        throw new Error('refused')
      },
    },
  } as unknown as GPUDevice
  const failing = stubEncoder()
  commitOnSubmit(failing, () => ran.push('failing'))
  assert.throws(() => submitColorCopy(submitting(device), device, failing, 1, 1, true), /refused/)
  commitSubmitted(failing)
  assert.deepEqual(ran, [])
})

test('a timed part beside the frame encoder that the queue refused cancels its timer image', () => {
  const gone = { queue: { submits: 3, submit: () => undefined } } as unknown as GPUDevice
  const timed = stubEncoder()
  const plain = stubEncoder()
  let cancelled = 0
  const rt = submitting(gone)
  ;(rt.timing as { gpuTiming?: unknown }).gpuTiming = {
    isSampled: (encoder: GPUCommandEncoder) => encoder === timed,
    cancelUnsubmitted: () => cancelled++,
    markSubmitted: () => undefined,
    hasSubmittedPart: () => false,
    submitted: () => undefined,
  }
  submitColorCopy(rt, gone, plain, 1, 1, true)
  assert.equal(cancelled, 0)
  submitColorCopy(rt, gone, timed, 1, 1, true)
  assert.equal(cancelled, 1)
})

test('an image encoder that throws before its submit is dropped: its releases run, its commits never', () => {
  const ran: string[] = []
  const made = stubEncoder()
  const device = { createCommandEncoder: () => made } as unknown as GPUDevice
  assert.throws(
    () =>
      withRenderEncoder(submitting(device), device, (encoder) => {
        commitOnSubmit(encoder, () => ran.push('commit'))
        onSettled(encoder, () => ran.push('release'))
        throw new Error('encode failed')
      }),
    /encode failed/,
  )
  commitSubmitted(made)
  assert.deepEqual(ran, ['release'])
})

test('a commit that throws after a successful submit counts the image rendered and is reported through diag, not rethrown', () => {
  const device = { queue: { submits: 0, submit: () => void 0 } } as unknown as GPUDevice
  device.queue.submit = () => {
    ;(device.queue as unknown as { submits: number }).submits++
  }
  const rt = submitting(device)
  const failures: Array<[string, unknown]> = []
  ;(rt.diag as { diagnosticFailure: unknown }).diagnosticFailure = (code: string, error: unknown) =>
    failures.push([code, error])
  const encoder = stubEncoder()
  const ran: string[] = []
  commitOnSubmit(encoder, () => {
    throw new Error('commit failed')
  })
  onSettled(encoder, () => ran.push('settled'))
  submitColorCopy(rt, device, encoder, 1, 1, true)
  assert.equal(rt.run.imageRevision, 1)
  assert.deepEqual(ran, ['settled'])
  assert.equal(failures.length, 1)
  assert.equal(failures[0]![0], 'gpu-commit-failed')
  assert.match(String((failures[0]![1] as Error).message), /commit failed/)
})
