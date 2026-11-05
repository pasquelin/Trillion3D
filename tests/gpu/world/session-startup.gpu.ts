// An interactive session on Dawn: opened on a canvas by its id, it sizes its drawing buffer from
// the canvas's CSS box and the device pixel ratio, draws on the WebGPU page raster, and settles:
// its loop still ticks with the display (`frameScheduler.ts`: never paused, so the temporal work
// and the streaming may refine a still view), but every tick holds its image and draws none; a drag
// on the orbit a world mounts (its change asks a frame) moves the camera and it settles again; a
// new pixel ratio resizes it; once disposed, a resize schedules nothing. Then the targets and the
// job and abort paths (`sessionTargets.ts`). A box hidden or sized by its own drawing buffer needs
// a layout the bench's page does not compute (`src/session/interactive.ts` reads `clientWidth`).
import test from 'node:test'
import assert from 'node:assert/strict'
import { setTimeout as sleep } from 'node:timers/promises'
import { measureOutput } from '../../../bench/core/paths.ts'
import type { EngineDiagnostic } from '../../../packages/sdk-browser/src/diagnostic/events/types.ts'
import type { MeasuredWorld } from '../../../packages/sdk-browser/src/session/explorer.ts'
import { createOrbitCameraControls } from '../../../packages/sdk-browser/src/camera/controls/orbitControls.ts'
import { drag } from '../camera/cameraGestures.ts'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { measurementSdk, proofCanvas, threeStackCache } from '../../kit/device/renderHarness.ts'
import { sessionTargets } from './sessionTargets.ts'

/** Counts the animation frames the page is asked for until `restore`: the session's loop asks one
 *  for every display tick, and none once disposed. */
function countFrames() {
  const request = globalThis.requestAnimationFrame
  const counted = { asked: 0, restore: () => void (globalThis.requestAnimationFrame = request) }
  globalThis.requestAnimationFrame = (callback) => (counted.asked++, request(callback))
  return counted
}

/** Whether `world` comes to rest within 30 s: its frame held, and no image drawn (`drawn`, the
 *  ticks whose frame was not held) for the 400 ms after. A gesture's first frames may still be on
 *  their way when it is read. */
async function stillAfter(world: MeasuredWorld, drawn: { count: number }) {
  for (const end = performance.now() + 30_000; performance.now() < end; await sleep(16)) {
    if (!world.engine.metrics().frameHeld) continue
    const before = drawn.count
    await sleep(400)
    if (drawn.count === before) return true
  }
  return false
}

const eye = ({ camera: { position } }: MeasuredWorld) => [position.x, position.y, position.z]

async function startInteractive() {
  const { openMeasuredWorld } = await measurementSdk()
  const { manifestUrl } = threeStackCache(measureOutput('gpu-proofs', 'session-startup'))
  const viewer = proofCanvas('viewer')
  const frames = countFrames()
  /** The images the world drew: the ticks whose frame was not held. */
  const drawn = { count: 0 }
  const ratio = globalThis.devicePixelRatio
  globalThis.devicePixelRatio = 2
  const diagnostics: EngineDiagnostic[] = []
  try {
    const world = await openMeasuredWorld('viewer', {
      manifestUrl,
      scope: 'full',
      interactive: true,
      onDiagnostic: (event) => void diagnostics.push(event),
      onFrame: (metrics) => void (metrics?.frameHeld === false && drawn.count++),
    })
    const opened = {
      box: [viewer.clientWidth, viewer.clientHeight],
      size: [world.canvas.width, world.canvas.height],
      coverageReady: world.engine.metrics().coverageReady,
    }
    const startedStill = await stillAfter(world, drawn)
    const orbit = createOrbitCameraControls(world.camera, viewer)
    orbit.target.set(...world.homePose().target)
    orbit.update()
    orbit.addEventListener('change', world.invalidate)
    const home = eye(world)
    drag(viewer, [230, 100], 60, 25)
    const dragged = {
      moved: eye(world).some((v, i) => v !== home[i]),
      still: await stillAfter(world, drawn),
    }
    orbit.dispose()
    globalThis.devicePixelRatio = 1
    window.dispatchEvent(new Event('resize'))
    // The canvas takes its new size with the first image drawn at it (`drawingSize.ts`): read once
    // the session rests.
    const resizedStill = await stillAfter(world, drawn)
    const resized = { size: [world.canvas.width, world.canvas.height], still: resizedStill }
    world.dispose()
    const before = frames.asked
    window.dispatchEvent(new Event('resize'))
    await sleep(80)
    const stopped = frames.asked === before
    const targets = await sessionTargets(manifestUrl, viewer)
    const interactive = diagnostics.filter((event) => /interactive-/.test(event.phase))
    return { opened, startedStill, dragged, resized, stopped, targets, interactive }
  } finally {
    frames.restore()
    globalThis.devicePixelRatio = ratio
  }
}

test(
  'an interactive session sizes, settles, follows a drag and a resize, and stops',
  { timeout: 180_000 },
  async () => {
    const errors: string[] = []
    const read = await runOnDawn(startInteractive, null, errors)
    console.log(JSON.stringify(read))
    const { opened, dragged, resized, targets } = read
    assert.deepEqual(errors, [])
    assert.deepEqual(opened.size, [opened.box[0] * 2, opened.box[1] * 2], 'CSS box × pixel ratio')
    assert.equal(opened.coverageReady, true)
    assert.ok(read.startedStill, 'no image drawn in a still scene')
    assert.ok(dragged.moved, 'the drag moves the camera')
    assert.ok(dragged.still, 'the session settles after the drag')
    assert.deepEqual(resized.size, opened.box, 'a ratio of one draws the CSS box')
    assert.ok(resized.still, 'the session settles at its new size')
    assert.ok(read.stopped, 'a disposed session schedules nothing')
    assert.deepEqual(read.interactive, [])
    assert.deepEqual(targets.differences, [0, 0], 'an id and an element draw the same image')
    for (const [submitted, selected] of targets.triangles) assert.equal(submitted, selected)
    assert.ok(targets.hasImage)
    assert.deepEqual(targets.overrides, [240, 160])
    assert.equal(targets.disposedOnAbort, true)
    assert.equal(targets.cancelled, 'cancelled')
  },
)
