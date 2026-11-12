// Page of the class move proof: the real WebGPU engine, a real device, a real reread image. A green
// quad placed by a row over a red ground, at an exposure of one (`classMoveScene.ts`): the image's
// mean moving with the blend asks nothing of the exposure. Its material, additive (`blending`) — a
// blended copy drawn over the opaque quad would brighten it, so an image with the quad twice is
// seen —, is written blended at 0.5 in the running session, as the material API writes it, then
// opaque again, then blended again; every image between a write and the image that settles is
// read, each drawn as a page draws it, until eight show the new class, within the time the proof
// gives compiles (`compilesDeadline`): the programs a move compiles take the device's time, the old
// class drawn meanwhile, never a count of images. The references: the first image, and a session
// opened on the quad blended at 0.5. The passes each phase encodes are read off the device.
// Last, a third session's first move, of a lit glass under the temporal pass, its translucency at
// half the image: the images held while the volume, the smaller targets and their steps compile,
// and how long the opaque glass was drawn before the blended one.
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import type { Engine } from '../../../packages/sdk-browser/src/session/engine/types.ts'
import type { PageSurface } from '../../../packages/sdk-browser/src/geometry/pages/surface.ts'
import type { EngineDiagnostic } from '../../../packages/sdk-browser/src/diagnostic/events/types.ts'
import { write } from '../../../packages/sdk-browser/src/api/materialValues.ts'
import type { AlphaMode } from '../../../packages/sdk-core/src/contracts/material.ts'
import type { AlphaChange } from '../../../packages/sdk-browser/src/placement/engineSceneUpdates.ts'
import {
  BLEND_ORDER_PASS,
  TRANSPARENT_COMPACTION_PASS,
  TRANSPARENT_FRONT_PASS,
  TRANSPARENT_OCCLUSION_PASS,
  TRANSPARENTS_PASS,
} from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import { cameraFace, release } from '../../kit/device/sharedSceneProof.ts'
import { colorAt, HELD_WITHIN, untilHeld } from '../../kit/device/sceneImageProof.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { compilesDeadline } from '../../kit/device/frame.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'
import { fixedEngine, frame, HALF, heldSince, quadScene } from './classMoveScene.ts'

/** The passes of the transparents: their compaction and occlusion, order and expansion, front
 *  layer and draws. */
const TRANSPARENT_PASSES = new Set([
  TRANSPARENT_COMPACTION_PASS,
  TRANSPARENT_OCCLUSION_PASS,
  BLEND_ORDER_PASS,
  TRANSPARENT_FRONT_PASS,
  TRANSPARENTS_PASS,
])

/** The green additive quad's surface, blended at `opacity`. */
const additiveQuad = (opacity?: number) =>
  G.basicSurface({
    color: 0x20ff20,
    side: G.DOUBLE_SIDE,
    blending: 'additive',
    ...(opacity === undefined ? {} : { transparent: true, opacity }),
  })

/** The labels of every render and compute pass `device` encodes from now on, until `restore`. */
function recordPasses(device: GPUDevice) {
  const labels = new Set<string>()
  const create = device.createCommandEncoder.bind(device)
  device.createCommandEncoder = (descriptor) => {
    const encoder = create(descriptor),
      render = encoder.beginRenderPass.bind(encoder),
      compute = encoder.beginComputePass.bind(encoder)
    encoder.beginRenderPass = (pass) => (labels.add(pass.label ?? ''), render(pass))
    encoder.beginComputePass = (pass) => (labels.add(pass?.label ?? ''), compute(pass))
    return encoder
  }
  return { labels, restore: () => void (device.createCommandEncoder = create) }
}

/** The passes of the transparents `labels` hears over images drawn under a camera sliding a
 *  hair each image — none held, each encoded —, sorted. */
async function transparentPasses(backend: Engine, labels: Set<string>) {
  labels.clear()
  for (let image = 0; image < 6; image++) await frame(backend, cameraFace((image % 2) * 0.01))
  return [...labels].filter((label) => TRANSPARENT_PASSES.has(label)).sort()
}

/** Whether two colours are one, within the steps of a reread. */
const near = (a: readonly number[], b: readonly number[]) =>
  a.every((value, channel) => Math.abs(value - b[channel]) <= 3)

/** The quad's colour before a write, the one it settles in, and the ground's. */
type Colours = { before: number[]; after: number[]; ground: number[] }

/** The images from `mode` written on `surface` until eight show its settled colour, within the time
 *  the proof gives compiles (`compilesDeadline`): each centre the quad's `before` — until the first
 *  `after` —, its `after`, the ground's alone (`missing`), or none of them (`other`: the additive
 *  quad twice is brighter than either, a capture of targets no image drew yet is black, the old
 *  class after the new one is a flicker back), each `other` with its image and centre; the images
 *  held empty meanwhile, by the answer each waited for (`heldOn`); and the compiles asked
 *  meanwhile, the last by its label. */
async function move(
  backend: Engine,
  surface: PageSurface,
  mode: AlphaMode,
  colours: Colours,
  opacity = 1,
) {
  const alpha: AlphaChange = {
    surfaces: [surface],
    from: mode === 'blend' ? 'opaque' : 'blend',
    to: mode,
  }
  // Asked before any write, as the material API asks it.
  const refused = backend.materialClassRefusal(alpha)
  if (refused) throw new Error(`refused: ${refused}`)
  const start = await frame(backend)
  write(surface, { alphaMode: mode, opacity }, mode)
  backend.refreshMaterials(true, alpha)
  const seen = { before: 0, after: 0, missing: 0, other: 0, heldEmpty: 0 }
  const others: { image: number; centre: number[] }[] = [],
    end = compilesDeadline()
  let last = start
  for (let image = 0; seen.after < 8 && performance.now() < end; image++) {
    last = await frame(backend)
    const { centre } = last
    seen.heldEmpty = last.heldEmpty - start.heldEmpty
    if (near(centre, colours.after)) seen.after++
    else if (!seen.after && near(centre, colours.before)) seen.before++
    else if (near(centre, colours.ground)) seen.missing++
    else {
      seen.other++
      others.push({ image, centre: [...centre] })
    }
  }
  const heldOn = heldSince(start.byAnswer, last.byAnswer),
    asked = { count: last.asked - start.asked, last: last.lastAsked }
  return { ...seen, others, heldOn, asked }
}

/** Why the session said it kept a class (`material-class-move`), among the `events` heard from the
 *  `from`th on: none where every move asked of it landed. */
const keptSince = (events: unknown[], from: number) =>
  (events.slice(from) as EngineDiagnostic[])
    .filter((event) => event.phase === 'material-class-move')
    .map((event) => event.context.reason)

/** The first move of the lit glass `surface` into blend at 0.5, its images drawn until eight drew
 *  it blended (`transparentMeshes`), within the time the proof gives compiles (`compilesDeadline`):
 *  those that drew none blended (`opaque`), the time from the write to the first that did
 *  (`landedMs`: what a page shows the old class for), how many did, the images held empty meanwhile
 *  by the answer each waited for, the compiles asked late, the last by its label, and why the
 *  session kept the glass's class, where it said so (`keptSince`, `events`). */
async function firstLitMove(backend: Engine, surface: PageSurface, events: unknown[]) {
  const alpha: AlphaChange = { surfaces: [surface], from: 'opaque', to: 'blend' }
  const refused = backend.materialClassRefusal(alpha)
  if (refused) throw new Error(`refused: ${refused}`)
  const start = await frame(backend),
    heard = events.length,
    written = performance.now()
  write(surface, { alphaMode: 'blend', opacity: 0.5 }, 'blend')
  backend.refreshMaterials(true, alpha)
  const lit = { opaque: 0, landedMs: 0, after: 0 },
    end = compilesDeadline()
  let last = start
  while (lit.after < 8 && performance.now() < end) {
    last = await frame(backend)
    if (!last.blended) lit.opaque++
    else if (++lit.after === 1) lit.landedMs = Math.round(performance.now() - written)
  }
  const asked = { count: last.asked - start.asked, last: last.lastAsked }
  const heldEmpty = last.heldEmpty - start.heldEmpty,
    heldOn = heldSince(start.byAnswer, last.byAnswer)
  return { ...lit, heldEmpty, heldOn, asked, kept: keptSince(events, heard) }
}

/** A session opened on a lit glass, opaque, under the temporal pass, its translucency drawn at
 *  half the image, a few images drawn, then its first move into blend (`firstLitMove`). */
async function litReduced(device: GPUDevice, events: unknown[]) {
  const lit = quadScene(G.standardSurface({ color: 0x20ff20, side: G.DOUBLE_SIDE }))
  const options = { temporalAntialiasing: true, translucencyScreenPercentage: 50 }
  const c = fixedEngine(lit.scene, device, events, options)
  try {
    await c.backend.prepare()
    for (let image = 0; image < 4; image++) await frame(c.backend)
    return await firstLitMove(c.backend, lit.surface, events)
  } finally {
    release(c.backend, c.canvas, lit.scene)
  }
}

/** The moves of session `a` — into blend, out of it, into it again —, each settled image compared
 *  with its reference, and the transparents' passes encoded before any write, blended and opaque
 *  again. */
async function moves(
  a: Engine,
  surface: PageSurface,
  labels: Set<string>,
  colours: { opaqueQuad: number[]; blendedQuad: number[]; ground: number[] },
) {
  const camera = cameraFace(),
    { opaqueQuad, blendedQuad, ground } = colours
  const into: Colours = { before: opaqueQuad, after: blendedQuad, ground }
  const back: Colours = { before: blendedQuad, after: opaqueQuad, ground }
  const first = await transparentPasses(a, labels)
  const intoBlend = await move(a, surface, 'blend', into, 0.5)
  const blended = await untilHeld(a, camera, undefined, HELD_WITHIN)
  const passesBlended = await transparentPasses(a, labels)
  const outOfBlend = await move(a, surface, 'opaque', back)
  const opaque = await untilHeld(a, camera, undefined, HELD_WITHIN)
  const passesOpaque = await transparentPasses(a, labels)
  const backIntoBlend = await move(a, surface, 'blend', into, 0.5)
  const blendedAgain = await untilHeld(a, camera, undefined, HELD_WITHIN)
  return {
    moved: { intoBlend, outOfBlend, backIntoBlend },
    images: { blended, opaque, blendedAgain },
    passes: { first, blended: passesBlended, opaque: passesOpaque },
  }
}

async function sequence(device: GPUDevice, events: unknown[]) {
  const { labels, restore } = recordPasses(device)
  const moving = quadScene(additiveQuad())
  const a = fixedEngine(moving.scene, device, events)
  const opened = quadScene(additiveQuad(0.5))
  const b = fixedEngine(opened.scene, device, events)
  try {
    const camera = cameraFace()
    await a.backend.prepare()
    const first = await untilHeld(a.backend, camera, undefined, HELD_WITHIN)
    await b.backend.prepare()
    const reference = await untilHeld(b.backend, camera, undefined, HELD_WITHIN)
    const at = (pixels: number[], x: number) => colorAt(Uint8Array.from(pixels), camera, x, 0)
    // The ground's red is read beside the quad.
    const opaqueQuad = at(first.settled, 0),
      blendedQuad = at(reference.settled, 0),
      ground = at(first.settled, 2 * HALF)
    const ran = await moves(a.backend, moving.surface, labels, { opaqueQuad, blendedQuad, ground })
    const { blended, opaque, blendedAgain } = ran.images
    return {
      ...ran.moved,
      held: [first.held, reference.held, blended.held, opaque.held, blendedAgain.held],
      quadBlends: !near(opaqueQuad, blendedQuad) && !near(blendedQuad, ground),
      blendedFromOpened: compareImages(blended.settled, reference.settled).differentPixels,
      opaqueFromFirst: compareImages(opaque.settled, first.settled).differentPixels,
      blendedAgainFromOpened: compareImages(blendedAgain.settled, reference.settled)
        .differentPixels,
      transparentPasses: ran.passes,
      litReducedFirstMove: await litReduced(device, events),
    }
  } finally {
    restore()
    release(a.backend, a.canvas, moving.scene)
    release(b.backend, b.canvas, opened.scene)
  }
}

/** The moves and the references, on one device. */
export const run = () =>
  runOnDevice<{ reading: Awaited<ReturnType<typeof sequence>> }>(async (device, events, result) => {
    result.reading = await sequence(device, events)
  })
