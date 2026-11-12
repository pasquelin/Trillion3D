// Page of the class move proof: the real WebGPU engine, a real device, a real reread image. A green
// quad placed by a row, as a world places its models' meshes (`partition/rows.ts`), over a red
// ground, at an exposure of one: the image's mean moving with the blend asks nothing of the
// exposure. Its material is written blended at 0.5 in the running session, as the material API
// writes it, then opaque again; every image between a write and the image that settles is read.
// The references: the first image, and a session opened on the quad blended at 0.5.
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
import { batisseur, cameraFace, engine, release } from '../../kit/device/sharedSceneProof.ts'
import { colorAt, HELD_WITHIN, untilHeld } from '../../kit/device/sceneImageProof.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { compareImages } from '../../../packages/sdk-core/src/diagnostic/compareImages.ts'

/** Half-width of the quad. */
const HALF = 0.4

/** A red ground, and the green quad drawn by one row of a placed mesh, blended at `opacity`. */
function quadScene(opacity?: number) {
  const builder = batisseur()
  const ground = G.basicSurface({ color: 0xff2020, side: G.DOUBLE_SIDE })
  builder.place(ground, 'exact-clusters', 4, [0, 0, -2])
  const surface = G.basicSurface({
    color: 0x20ff20,
    side: G.DOUBLE_SIDE,
    ...(opacity === undefined ? {} : { transparent: true, opacity }),
  })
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

/** The real engine on `scene`, at an exposure of one. */
function fixedEngine(
  scene: ReturnType<typeof quadScene>['scene'],
  device: GPUDevice,
  events: unknown[],
) {
  const sceneLights = createSceneLightStore()
  sceneLights.setEnvironment({ exposure: 1 })
  return engine(scene, device, (e) => events.push(e), { sceneLights })
}

/** One image drawn as a page draws it — no compile awaited —: its centre, and the images held
 *  empty so far. */
async function frame(backend: Engine) {
  const camera = cameraFace()
  backend.render(camera)
  backend.cpuFrameEnd()
  await backend.flush()
  const pixels = await backend.capture()
  return { centre: colorAt(pixels, camera, 0, 0), heldEmpty: backend.metrics().imagesHeldEmpty }
}

/** Whether two colours are one, within the steps of a reread. */
const near = (a: readonly number[], b: readonly number[]) =>
  a.every((value, channel) => Math.abs(value - b[channel]) <= 3)

/** The quad's colour before a write, the one it settles in, and the ground's. */
type Colours = { before: number[]; after: number[]; ground: number[] }

/** The images from `mode` written on `surface` until eight show its settled colour: each centre
 *  the quad's `before` — until the first `after` —, its `after`, the ground's alone (`missing`), or
 *  none of them (`other`); and the images held empty meanwhile. */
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
  const heldBefore = (await frame(backend)).heldEmpty
  write(surface, { alphaMode: mode, opacity }, mode)
  backend.refreshMaterials(true, alpha)
  const seen = { before: 0, after: 0, missing: 0, other: 0, heldEmpty: 0 }
  for (let image = 0; image < 600 && seen.after < 8; image++) {
    const { centre, heldEmpty } = await frame(backend)
    seen.heldEmpty = heldEmpty - heldBefore
    if (near(centre, colours.after)) seen.after++
    else if (!seen.after && near(centre, colours.before)) seen.before++
    else if (near(centre, colours.ground)) seen.missing++
    else seen.other++
  }
  return seen
}

async function sequence(device: GPUDevice, events: unknown[]) {
  const moving = quadScene()
  const a = fixedEngine(moving.scene, device, events)
  const opened = quadScene(0.5)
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
    const into: Colours = { before: opaqueQuad, after: blendedQuad, ground }
    const intoBlend = await move(a.backend, moving.surface, 'blend', into, 0.5)
    const blended = await untilHeld(a.backend, camera, undefined, HELD_WITHIN)
    const back: Colours = { before: blendedQuad, after: opaqueQuad, ground }
    const outOfBlend = await move(a.backend, moving.surface, 'opaque', back)
    const opaque = await untilHeld(a.backend, camera, undefined, HELD_WITHIN)
    return {
      intoBlend,
      outOfBlend,
      held: [first.held, reference.held, blended.held, opaque.held],
      quadBlends: !near(opaqueQuad, blendedQuad) && !near(blendedQuad, ground),
      blendedFromOpened: compareImages(blended.settled, reference.settled).differentPixels,
      opaqueFromFirst: compareImages(opaque.settled, first.settled).differentPixels,
    }
  } finally {
    release(a.backend, a.canvas, moving.scene)
    release(b.backend, b.canvas, opened.scene)
  }
}

/** The moves and the references, on one device. */
export const run = () =>
  runOnDevice<{ reading: Awaited<ReturnType<typeof sequence>> }>(async (device, events, result) => {
    result.reading = await sequence(device, events)
  })
