// Page of the class move proof: the real WebGPU engine, a real device, a real reread image. A green
// quad placed by a row, as a world places its models' meshes (`partition/rows.ts`), over a red
// ground, at an exposure of one: the image's mean moving with the blend asks nothing of the
// exposure. Its material, additive (`blending`) — a blended copy drawn over the opaque quad would
// brighten it, so an image with the quad twice is seen —, is written blended at 0.5 in the running
// session, as the material API writes it, then opaque again, then blended again; every image
// between a write and the image that settles is read. The references: the first image, and a
// session opened on the quad blended at 0.5. The passes each phase encodes are read off the device.
// Last, a third session's first move, of a lit glass under the temporal pass, its translucency at
// half the image: the images held while the volume, the smaller targets and their steps compile.
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { Matrix4 } from '../../../packages/sdk-core/src/world/math/matrix4.ts'
import {
  placedMesh,
  sizeRows,
  takeRow,
  type RowLink,
} from '../../../packages/sdk-browser/src/geometry/partition/rows.ts'
import type { Engine } from '../../../packages/sdk-browser/src/session/engine/types.ts'
import type { PageSurface } from '../../../packages/sdk-browser/src/geometry/pages/surface.ts'
import { write } from '../../../packages/sdk-browser/src/api/materialValues.ts'
import type { AlphaMode } from '../../../packages/sdk-core/src/contracts/material.ts'
import type { AlphaChange } from '../../../packages/sdk-browser/src/placement/engineSceneUpdates.ts'
import { createSceneLightStore } from '../../../packages/sdk-core/src/scene/light/store.ts'
import {
  BLEND_ORDER_PASS,
  TRANSPARENT_COMPACTION_PASS,
  TRANSPARENT_FRONT_PASS,
  TRANSPARENT_OCCLUSION_PASS,
  TRANSPARENTS_PASS,
} from '../../../packages/sdk-browser/src/diagnostic/time/stage/passLabels.ts'
import { batisseur, cameraFace, engine, release } from '../../kit/device/sharedSceneProof.ts'
import { colorAt, HELD_WITHIN, untilHeld } from '../../kit/device/sceneImageProof.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'

/** Half-width of the quad. */
const HALF = 0.4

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

/** A red ground, and a quad in `surface` drawn by one row of a placed mesh. */
function quadScene(surface: PageSurface) {
  const builder = batisseur()
  const ground = G.basicSurface({ color: 0xff2020, side: G.DOUBLE_SIDE })
  builder.place(ground, 'exact-clusters', 4, [0, 0, -2])
  const quad = builder.place(surface, 'exact-clusters', HALF)
  const scene = builder.fini()
  const link = scene.associations.get(quad) as RowLink
  const mesh = placedMesh([link], [quad])
  sizeRows(new Map([[0, mesh]]), new Map([[0, 1]]))
  const row = takeRow(mesh),
    rows = link.placements!
  rows.matrices.set(new Matrix4().elements, row * 16)
  rows.live[row] = 1
  return { scene, surface }
}

/** The real engine on `scene`, at an exposure of one, with `options`. */
function fixedEngine(
  scene: ReturnType<typeof quadScene>['scene'],
  device: GPUDevice,
  events: unknown[],
  options: Parameters<typeof engine>[3] = {},
) {
  const sceneLights = createSceneLightStore()
  sceneLights.setEnvironment({ exposure: 1 })
  return engine(scene, device, (e) => events.push(e), { sceneLights, ...options })
}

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

/** One image drawn as a page draws it — no compile awaited —: its centre, the see-through meshes it
 *  drew, the images held empty so far and by the answer each waited for, and the compiles asked
 *  since the first image, the last by its label. A held image's capture is the last one read back,
 *  or, where its targets were made again, theirs, which no image drew yet — the canvas keeps
 *  showing the last one presented. */
async function frame(backend: Engine, camera = cameraFace()) {
  backend.render(camera)
  backend.cpuFrameEnd()
  await backend.flush()
  const pixels = await backend.capture()
  const metrics = backend.metrics()
  return {
    centre: colorAt(pixels, camera, 0, 0),
    blended: metrics.transparentMeshes ?? 0,
    heldEmpty: metrics.imagesHeldEmpty ?? 0,
    byAnswer: metrics.heldEmptyByAnswer ?? {},
    asked: metrics.programsAskedLate ?? 0,
    lastAsked: metrics.lastProgramAskedLate ?? null,
  }
}

/** The images held empty from census `from` to census `to`, by the answer each waited for. */
const heldSince = (
  from: Readonly<Record<string, number | undefined>>,
  to: Readonly<Record<string, number | undefined>>,
) =>
  Object.fromEntries(
    Object.entries(to)
      .map(([answer, count]) => [answer, (count ?? 0) - (from[answer] ?? 0)] as const)
      .filter(([, count]) => count > 0),
  )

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

/** The images from `mode` written on `surface` until eight show its settled colour: each centre
 *  the quad's `before` — until the first `after` —, its `after`, the ground's alone (`missing`), or
 *  none of them (`other`: the additive quad twice is brighter than either, a capture of targets
 *  no image drew yet is black, the old class after the new one is a flicker back), each `other`
 *  with its image and centre; the images held empty meanwhile, by the answer each waited for
 *  (`heldOn`); and the compiles asked meanwhile, the last by its label. */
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
  const others: { image: number; centre: number[] }[] = []
  let last = start
  for (let image = 0; image < 600 && seen.after < 8; image++) {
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

/** The first move of the lit glass `surface` into blend at 0.5, the images drawn until eight drew it
 *  blended (`transparentMeshes`): how many did, the images held empty meanwhile by the answer each
 *  waited for, and the compiles asked late, the last by its label. */
async function firstLitMove(backend: Engine, surface: PageSurface) {
  const alpha: AlphaChange = { surfaces: [surface], from: 'opaque', to: 'blend' }
  const refused = backend.materialClassRefusal(alpha)
  if (refused) throw new Error(`refused: ${refused}`)
  const start = await frame(backend)
  write(surface, { alphaMode: 'blend', opacity: 0.5 }, 'blend')
  backend.refreshMaterials(true, alpha)
  let last = start,
    after = 0
  for (let image = 0; image < 600 && after < 8; image++) {
    last = await frame(backend)
    if (last.blended > 0) after++
  }
  const asked = { count: last.asked - start.asked, last: last.lastAsked }
  const heldEmpty = last.heldEmpty - start.heldEmpty
  return { after, heldEmpty, heldOn: heldSince(start.byAnswer, last.byAnswer), asked }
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
    return await firstLitMove(c.backend, lit.surface)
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
