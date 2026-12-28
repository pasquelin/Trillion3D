// A barrier at a pose its view converged and holds since draws no image of its own
// (`convergedStill`), whose quiet round would void the view's final image (`beginNoiseImage`): a
// view wearing one streamed texture, every tile it reads resident, holds though it waits for its
// pages at every frame, and a reference's hold — a barrier between its frames — holds it within a
// few frames. A pose that moved since is converged again: a revision moved, a tile another seat
// served, a setting written, a tile the view's own image landed, a size in the targets the dynamic
// resolution moved; and so is another view's. On a device lost while it settles, the barrier draws
// nothing more and is refused.
import test from 'node:test'
import assert from 'node:assert/strict'
import { settlePose } from './converge.ts'
import { createTileCounters } from '../../../materials/virtual/counters.ts'
import { establishedRt, keptImage } from '../../../frame/loop/hold.fixture.ts'
import { heldImage, holdWebgpuFrame } from '../../../frame/loop/hold.ts'
import { advanceImageNumber } from '../../../frame/loop/imageNumber.ts'
import { HOLD_SIGNATURE_VALUES } from '../../../frame/loop/signature.ts'
import { createViewHold } from '../../../frame/view/viewRevision.ts'
import { referenceCapture } from '../../../frame/reference/referenceCapture.ts'
import { referenceOptions } from '../../../frame/reference/referenceMode.ts'
import { CAUSE, STANDING_ASKS } from '../../../diagnostic/why/names.ts'

/**
 * An established view (`establishedRt`) wearing one streamed texture: its seat's feedback has an entry,
 * its passes serve nothing and leave nothing pending, a round of quiet passes heard. `image` plays one
 * frame entry of the view as the engine's does (`renderWebgpuPages`): held — a still frame is an
 * image of the view's number —, or drawn and ended as the hold fixture ends one (`keptImage`: a
 * barrier's image and a forced one are kept by none), the pass of an ordinary image landing the
 * tiles `pass.serves` names. `settle` is the barrier of a flush (`settlePose`), drawing by `image`,
 * `settleBy` the one drawing by `draw`; `drawn` counts the images drawn, the barrier's own
 * (`textureConverging`) apart.
 */
function streamedView() {
  const counters = createTileCounters()
  counters.quiet = Number.POSITIVE_INFINITY
  const tally = { served: 0 },
    pass = { serves: 0 }
  const textures = {
    feedback: { entries: 1 },
    counters,
    residency: { tally },
    reading: false,
    settled: async () => {},
    pump: () => ({ served: 0, pending: 0 }),
  }
  const { rt, device } = establishedRt((settled) => {
    Object.assign(settled.vis, { textures })
    Object.assign(settled.run, { lastCamera: {}, textureConverging: false })
    Object.assign(settled.diag, { engineDiagnostic: () => {} })
  })
  const drawn = { ordinary: 0, barrier: 0 }
  const image = () => {
    // A frame held: its number moves as the frame entry moves it.
    if (holdWebgpuFrame(rt, device)) return advanceImageNumber(rt.run, true, null)
    if (rt.run.textureConverging) drawn.barrier++
    else {
      drawn.ordinary++
      tally.served += pass.serves
      pass.serves = 0
    }
    // The image draws what the frames before it drew (`settledRt`): a held frame wrote its own.
    Object.assign(rt.run, { gpuDrawCalls: 2, blendDrawCalls: 0 })
    keptImage(rt)
  }
  const gpu = { queue: { onSubmittedWorkDone: async () => {} } } as unknown as GPUDevice
  const settleBy = (draw: () => void) => settlePose(rt, gpu, false, draw)
  const settle = () => settleBy(image)
  return { rt, tally, pass, image, settle, settleBy, drawn }
}

/** The view converged by a first barrier, then held: a frame held, its barrier converging, the
 *  final image drawn, its barrier drawing nothing. */
async function convergedHeld(view: ReturnType<typeof streamedView>) {
  for (let frame = 0; frame < 2; frame++) {
    view.image()
    await view.settle()
  }
  assert.equal(view.drawn.barrier, 2, 'one convergence: a quiet round of two images')
}

test('a view that waits for its pages at every frame holds once its textures converged', async () => {
  const { rt, image, settle, drawn } = streamedView()
  const held: boolean[] = []
  for (let frame = 0; frame < 6; frame++) {
    image()
    held.push(heldImage(rt.run))
    await settle()
  }
  // Held, converged; the final image; held from then on, every barrier drawing nothing.
  assert.deepEqual(held, [true, false, true, true, true, true])
  assert.equal(drawn.barrier, 2, 'the pose converged once')
  assert.equal(drawn.ordinary, 1, 'the final image, drawn once')
})

test('a reference capture holds a still view that streams a texture within a few frames', async () => {
  const { rt, image, settle } = streamedView()
  const reference = referenceOptions({
    manifestUrl: 'm.json',
    reference: { factor: 2, holdFrames: 12 },
  }).reference!
  const { hold } = rt.run.gate
  const capture = referenceCapture(reference, {
    render: image,
    metrics: () => ({
      frameHeld: rt.run.frameHeld,
      frameVerdict: rt.run.frameVerdict,
      drawnBecause: rt.run.drawnBecause,
      shadowResolutionBias: 0,
      renderWidth: 4,
      renderHeight: 4,
    }),
    read: async () => new Uint8Array(4 * 4 * 4),
    settle,
    // As the engine's stand (`standReference`): the world's clock standing, every draw forced, the
    // temporal pass turned off — a setting written, which the view's next image is drawn for.
    stand() {
      const asks = hold.asks
      hold.asks = STANDING_ASKS
      const unforce = rt.timing.forced.ask(1)
      rt.run.gate.resourcesChanged(CAUSE.settingsWritten)
      const nothing = () => {}
      return {
        ...{ settleExposure: nothing, sample: nothing, sampleDrawn: nothing },
        landed: async () => {},
        beginSamples: async () => {},
        release() {
          hold.asks = asks
          unforce()
        },
      }
    },
    now: () => 0,
  })
  await capture()
  // Drawn for the setting, confirmed, its final image, then held at two forced draws of the still view running.
  assert.equal(reference.mode.last?.holdFrames, 5)
})

test('a barrier converges again a pose that moved since its convergence, though the view holds it', async () => {
  const view = streamedView()
  await convergedHeld(view)
  // The render scale written: the image reads other levels, its ordinary images one pixel in 256.
  view.rt.run.gate.resourcesChanged(CAUSE.renderScale)
  let frames = 0
  do {
    view.image()
    frames++
  } while (!heldImage(view.rt.run) && frames < 8)
  assert.equal(heldImage(view.rt.run), true, 'the view holds its new pose')
  await view.settle()
  assert.equal(view.drawn.barrier, 4, 'every pixel of the new pose heard')
})

test('a barrier converges again the pose a tile another seat landed changed', async () => {
  const view = streamedView()
  await convergedHeld(view)
  // Another world on the device landed a tile in the pages this view reads: no revision of its own.
  view.tally.served++
  await view.settle()
  assert.equal(view.drawn.barrier, 4)
})

test('a barrier converges the pose a setting written since the last image moved', async () => {
  const view = streamedView()
  await convergedHeld(view)
  // Written after the view's last image, read by the barrier's own image of the view.
  view.rt.run.gate.resourcesChanged(CAUSE.settingsWritten)
  await view.settle()
  assert.equal(view.drawn.ordinary, 2, 'the view drawn as it stands: not held')
  assert.equal(view.drawn.barrier, 4, 'then converged')
})

test('a barrier whose image of the view landed a tile converges the pose it changed', async () => {
  const view = streamedView()
  // A measurement forces the draws: the view's image is drawn again, its pass run.
  const unforce = view.rt.timing.forced.ask(1)
  await convergedHeld(view)
  view.pass.serves = 1
  await view.settle()
  assert.equal(view.drawn.barrier, 4)
  unforce()
})

test('a barrier converges again a pose whose forced images the dynamic resolution drew at another size', async () => {
  const view = streamedView()
  const { rt } = view,
    { scale } = rt.views.main
  // The view under the dynamic resolution, its display colour apart from its lit target: each
  // image's entry draws it at the size the controller's fraction gives (`scaleOfImage`,
  // `drawFrameAt`), in place of the targets' whole size.
  scale.set('auto')
  Object.assign(rt.gpu, { displayTexture: {} })
  // A measurement forces the draws: the view's image is drawn again at each frame.
  const unforce = rt.timing.forced.ask(1)
  await convergedHeld(view)
  const converged = [...rt.gpu.targetSize],
    fraction = scale.drawn
  // A refresh of the controller halves its fraction (`refreshFraction`), which no revision says.
  scale.wanted = () => fraction / 2
  await view.settle()
  assert.notDeepEqual([...rt.gpu.targetSize], converged, 'its image drawn at another size')
  assert.equal(view.drawn.barrier, 4, 'every pixel heard at that size')
  unforce()
})

test("a view's barrier never takes another view's convergence for its own", async () => {
  const view = streamedView()
  await convergedHeld(view)
  const { gate } = view.rt.run
  // A view beside it, held, whose final image is the image after the main view's convergence.
  const anchor = gate.hold.noise.anchor
  const side = createViewHold(HOLD_SIGNATURE_VALUES, 1, 0)
  gate.useViewHold(side)
  gate.keep()
  gate.keep()
  Object.assign(side.hold.noise, { final: true, anchor })
  await view.settle()
  assert.equal(view.drawn.barrier, 4, 'its own pixels heard')
})

test('a barrier whose device is lost while it settles asks no image more and is refused as the loss', async () => {
  const view = streamedView()
  let asked = 0
  // The flush's own draw (`flush.ts`, `redraw`), which draws nothing on a lost device; the device
  // lost as the barrier's first image is drawn.
  const redraw = () => {
    asked++
    if (view.rt.run.lost) return
    view.image()
    view.rt.run.lost = true
  }
  await assert.rejects(view.settleBy(redraw), /WEBGPU_LOST/)
  assert.equal(asked, 1, 'no image asked of the lost device')
})

test('a barrier draws the one image that composites the copies of a refined field the images before left waiting', async () => {
  const view = streamedView()
  await convergedHeld(view)
  const scene = { refining: true }
  Object.assign(view.rt, { distanceFields: { scene } })
  let images = 0
  const draw = () => {
    if (!view.rt.run.textureConverging) return
    images++
    scene.refining = false
  }
  await view.settleBy(draw)
  await view.settleBy(draw)
  assert.equal(images, 1)
  scene.refining = true
  view.rt.views.active = { ...view.rt.views.active }
  await view.settleBy(draw)
  assert.equal(images, 1, 'a view aside, which the field does not follow, draws none')
})
