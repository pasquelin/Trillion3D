// #1576: after the first image, a target grant that is late or refused never holds the image. Along a camera pan, with the
// temporal pass on, the render scale steps up where the budget holds no room for a second set of targets: the pools are funded
// for the new size beside the frames, the device's answer kept late (its out-of-memory verdicts withheld) — the path develop
// held every frame on. Then the scale steps up again to a size the device refuses. No frame after the first image is held empty;
// the frames drawn while the grant is late are the old scale's, to the bit (a play at the old scale throughout); the swap frame
// reads the history the old scale left; through the refusal the targets in place stay, every frame and the image the view rests on
// those of the same play that never asked the size refused, to the bit.
//
//   node bench/dawn/proofs.ts tests/gpu/frame/grants-never-hold.gpu.ts
import test from 'node:test'
import assert from 'node:assert/strict'
import { runOnDawn } from '../../kit/device/onDawn.ts'
import { animationFrame } from '../../kit/device/frame.ts'
import { canvasImage } from '../../kit/device/patternImage.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { MIB } from '../../../packages/math/src/constants.ts'
import type { CameraPose } from '../../../packages/sdk-core/src/contracts/base.ts'
import type { ActiveGpuMemory } from '../../../packages/sdk-browser/src/session/memory/activeMemory.ts'
import { gpuDeviceLedgerOf } from '../../../packages/sdk-browser/src/gpu/core/deviceLedger.ts'
import { FACING, FIXED_EXPOSURE, openFacingWorld } from './facingWorld.ts'

/** The frames of a play, the frame the step is asked at, the frame its grant is let through at, and the frame the refused
 *  step is asked at. */
const FRAMES = 32,
  STEP = 6,
  GRANT = 14,
  REFUSE = 22
/** The scales: the old one, the one stepped to, the one the device refuses. Fixed bounds: the controller moves none. */
const OLD = { min: 0.5, max: 0.5 },
  NEW = { min: 0.75, max: 0.75 },
  REFUSED = { min: 0.875, max: 0.875 }
/** The HDR target's label, and the widest the device makes once it refuses: the new scale's (`renderAllocation` of 192). */
const HDR = 'Trillion3D HDR lighting',
  NEW_WIDTH = 144
/** The most frames a play draws to rest, still, once its pan is over. */
const REST_FRAMES = 640

/** The pan: the eye and its target slide along the plane, a frame a step; past the pan, still at its end. */
const poseAt = (k: number): CameraPose => {
  const at = Math.min(k, FRAMES - 1)
  return {
    ...FACING,
    position: [3 + 0.04 * at, 3 - 0.02 * at, 9],
    target: [3 + 0.04 * at, 3 - 0.02 * at, 0],
  }
}

/** The device's out-of-memory verdicts withheld while `late` (`deviceMade` waits for them: the grant comes late), and a frame
 *  target past `NEW_WIDTH` refused while `refusing`, as the budget refuses one. Counts what it withheld and refused. */
function steer(device: GPUDevice) {
  const filters: GPUErrorFilter[] = []
  const push = device.pushErrorScope.bind(device),
    pop = device.popErrorScope.bind(device),
    create = device.createTexture.bind(device)
  const s = {
    late: false,
    refusing: false,
    withheld: 0,
    refused: 0,
    hdr: [] as number[],
    release: () => {},
  }
  let gate = Promise.resolve()
  device.pushErrorScope = (filter) => {
    filters.push(filter)
    push(filter)
  }
  device.popErrorScope = () => {
    const filter = filters.pop(),
      popped = pop()
    if (!s.late || filter !== 'out-of-memory') return popped
    s.withheld++
    return gate.then(() => popped)
  }
  device.createTexture = (descriptor) => {
    // The HDR target's size is a sequence (`hdrTargetDescriptor`), another target's a dictionary;
    // its label carries the session's tag after the engine's (`sessionHandle`).
    const size = descriptor.size,
      width = Array.isArray(size) ? size[0]! : (size as GPUExtent3DDict).width,
      hdr = !!descriptor.label?.startsWith(HDR)
    if (hdr) s.hdr.push(width)
    if (s.refusing && hdr && width > NEW_WIDTH) {
      s.refused++
      throw new Error('GPU_BUDGET_EXCEEDED: the frame targets, refused by the proof')
    }
    return create(descriptor)
  }
  return Object.assign(s, {
    lateOn() {
      s.late = true
      gate = new Promise((settle) => (s.release = settle))
    },
    lateOff() {
      s.late = false
      s.release()
    },
  })
}

/**
 * The session's budget: the pools at their floors and a little more, moved by a mebibyte once the step is armed (`fundFrameTargets`
 * returns their move: the targets' funding is a device answer); and, armed, a GPU total that leaves no room for a second set of
 * targets beside those in place (`asksAside`) until the step's own funding is asked, which lifts it. `funded` counts the fundings.
 */
function budget() {
  const b = { armed: false, stepped: false, limit: undefined as number | undefined, funded: 0 }
  const admit = (active: ActiveGpuMemory) => {
    b.funded++
    if (b.armed) {
      b.armed = false
      b.stepped = true
      b.limit = undefined
    }
    return {
      geometryPoolBytes: active.geometryMinimum + 2 * MIB,
      texturePoolBytes: active.textureMinimum + (b.stepped ? 63 : 64) * MIB,
    }
  }
  return Object.assign(b, { admitGpuMemory: Object.assign(admit, { limit: () => b.limit }) })
}

/** The first image, drawn before the play: the frames before it wait for the device's first answers, as any world's do. */
async function firstImage(world: World) {
  for (let k = 0; k < REST_FRAMES; k++) {
    await animationFrame()
    world.render(poseAt(0))
    await world.flush()
    const image = await canvasImage(world).catch(() => undefined)
    if (image) return image
  }
  throw new Error('no first image')
}

/** One play along the pan from `scale`, then still till the view rests: `steps` says what happens before frame `k`. Each pan frame's
 *  verdict and canvas, and the image the view rests on. */
async function play(
  scale: typeof OLD,
  steps: (k: number, world: World, steered: Steer, b: Budget) => void,
) {
  const refusedSaid: unknown[] = []
  const b = budget()
  const world = await openFacingWorld('three-stack', {
    ...FIXED_EXPOSURE,
    temporalAntialiasing: true,
    renderScale: scale,
    admitGpuMemory: b.admitGpuMemory,
    onDiagnostic: (event: { phase: string; context: unknown }) => {
      if (event.phase === 'frame-targets-refused') refusedSaid.push(event.context)
    },
  })
  const steered = steer(world.gpuDevice!)
  try {
    await firstImage(world)
    const frames: { verdict: unknown; image: Uint8Array }[] = []
    for (let k = 0; k < FRAMES; k++) {
      steps(k, world, steered, b)
      await animationFrame()
      const { frameVerdict } = world.render(poseAt(k))
      await world.flush()
      frames.push({ verdict: frameVerdict, image: await canvasImage(world) })
    }
    let rested = false
    for (let k = 0; k < REST_FRAMES && !rested; k++) {
      await animationFrame()
      rested = world.render(poseAt(FRAMES)).frameHeld === true
      await world.flush()
    }
    const rest = { rested, image: await canvasImage(world), scale: world.renderScale() }
    const { withheld, refused, hdr } = steered
    return {
      frames,
      rest,
      withheld,
      refused,
      hdr,
      refusedSaid,
      funded: b.funded,
      stepped: b.stepped,
    }
  } finally {
    world.dispose()
  }
}
type World = Awaited<ReturnType<typeof openFacingWorld>>
type Steer = ReturnType<typeof steer>
type Budget = ReturnType<typeof budget>

/** The step, late from `STEP` to `GRANT`; then, where `refuse`, the size the device refuses asked at `REFUSE`. */
const stepping = (refuse: boolean) => (k: number, world: World, steered: Steer, b: Budget) => {
  if (k === STEP) {
    // No room for a second set: a little more than the device's ledger holds now.
    b.limit = gpuDeviceLedgerOf(world.gpuDevice!)!.bytes + 4 * MIB
    b.armed = true
    steered.lateOn()
    world.setRenderScale(NEW)
  }
  if (k === GRANT) steered.lateOff()
  if (k === REFUSE && refuse) {
    steered.refusing = true
    world.setRenderScale(REFUSED)
  }
}

async function plays() {
  const old = await play(OLD, () => {})
  const scaled = await play(NEW, () => {})
  const kept = await play(OLD, stepping(false))
  const stepped = await play(OLD, stepping(true))
  return { old, scaled, kept, stepped }
}

/** Pixels that differ between two canvases. */
const differ = (a: Uint8Array, b: Uint8Array) => compareImages(a, b).differentPixels

test('a target grant funded late beside the frames, then refused, during a camera move holds no frame; the frames meanwhile are the old size’s to the bit, one swap, and through the refusal the targets in place’s to the bit', async () => {
  const errors: string[] = []
  const { old, scaled, kept, stepped } = await runOnDawn(plays, null, errors)
  assert.deepEqual(errors, [])
  const verdicts = stepped.frames.map(({ verdict }) => verdict)
  const vsOld = stepped.frames.map(({ image }, k) => differ(image, old.frames[k]!.image))
  const vsNew = stepped.frames.map(({ image }, k) => differ(image, scaled.frames[k]!.image))
  // The swap: the first frame past the grant that differs from the old scale's.
  const swap = vsOld.findIndex((pixels, k) => k >= GRANT && pixels > 0)
  console.log(
    JSON.stringify({
      verdicts,
      withheld: stepped.withheld,
      refused: stepped.refused,
      said: stepped.refusedSaid.length,
      funded: stepped.funded,
      vsOld,
      vsNew,
      swap,
      swapVsNew: vsNew[swap],
      oldNew: old.frames.map(({ image }, k) => differ(image, scaled.frames[k]!.image)),
      hdr: stepped.hdr,
      restScales: [stepped.rest.scale, scaled.rest.scale],
      rested: [stepped.rest.rested, kept.rest.rested],
      vsKept: stepped.frames.map(({ image }, k) => differ(image, kept.frames[k]!.image)),
      restVsKept: differ(stepped.rest.image, kept.rest.image),
      restVsNew: differ(stepped.rest.image, scaled.rest.image),
    }),
  )
  assert.ok(
    stepped.stepped,
    'the step was funded, the budget holding no room for a second set till then',
  )
  assert.ok(stepped.withheld > 0, 'the grant was kept late')
  assert.ok(stepped.refused > 0 && stepped.refusedSaid.length > 0, 'the refusal came and was said')
  // None held empty after the first image: the late funding and the refusal alike.
  const empty = verdicts.flatMap((verdict, k) =>
    verdict === 'heldOnAnswer' || verdict === 'targetsAwaited' ? [k] : [],
  )
  assert.deepEqual(empty, [], 'no frame after the first image is held empty')
  // The old and the new scale draw other images: the comparisons below tell them apart.
  assert.ok(differ(old.frames[STEP]!.image, scaled.frames[STEP]!.image) > 0)
  for (let k = 0; k < GRANT; k++) assert.equal(vsOld[k], 0, `frame ${k}: the old scale's image`)
  // Granted, the new size is swapped in at once, once. The swap frame reads the temporal history the old scale left: it differs from
  // a play at the new scale throughout by that history alone.
  assert.ok(swap >= GRANT && swap <= GRANT + 2, `swapped in at frame ${swap}`)
  assert.deepEqual(
    verdicts.flatMap((verdict, k) => (verdict === 'swapped' ? [k] : [])),
    [swap],
    'one swap',
  )
  assert.ok(vsNew[swap]! < vsOld[swap]!, 'the swap frame is the new scale’s, its history apart')
  // Through the refusal the targets in place stay: every frame, and the image the view rests on, are those of the play that never asked
  // the size refused, to the bit. A play at the new scale throughout rests on another image: its temporal history kept none of the pan
  // drawn at the old scale.
  assert.ok(stepped.rest.rested && kept.rest.rested, 'both views rest')
  for (let k = 0; k < FRAMES; k++)
    assert.equal(
      differ(stepped.frames[k]!.image, kept.frames[k]!.image),
      0,
      `frame ${k}: the kept play's`,
    )
  assert.equal(differ(stepped.rest.image, kept.rest.image), 0, 'at rest, the kept play’s image')
})
