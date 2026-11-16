// The page of the surface atlas's held answers (`cache-walk.gpu.ts`): a field of boxes of two sizes under a sun, the
// imprints' captures cut to a few an image so that placements wait for them, drawn frame after frame along one script — the eye crossing the field far enough for verdicts and imprint levels to turn, a
// box moved, the sun changed, then a still eye —, once as the cache runs, holding its answers while the eyes travel
// within them (`eyeTravel.ts`), once again as a witness, and once walking every placement and every imprint at each
// image: there each image is drawn under other limits of the law than the one before, two that decide alike (the
// greatest distance an imprint is kept to, a centimetre more or less, far past the field), which the cache meets as it
// meets a jump of the eye — its answers all given again (`followEyes`). The world settles before the script, each frame waits for the device's work
// and the answers it sends back, and the rays' feedback is off. Each frame keeps what the cache decided, every fifth its
// image; the script over, the eye still, two views of the atlas are drawn — a colour for each imprint's pages, and their
// captured albedo —, each in an image of its own.
import { createHash } from 'node:crypto'
import { ceilDiv } from '../../../packages/math/src/scalar/integers.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import type { SurfaceAtlasFrameMetrics } from '../../../packages/sdk-core/src/contracts/surfaceAtlasMetrics.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { compiledFrame } from '../../kit/device/frame.ts'
import { settleBy } from '../world/proofWorld.ts'
import { apartOfImages, imageOf, open, type Image, type World } from '../world/appendProof.ts'

/** The frames of the script: the eye crosses the field over `CROSS` frames, a box moves at `MOVE`, the sun changes
 *  at `SUN`, and the eye stays still to `END`; every `EVERY`-th frame is read. */
const CROSS = 150,
  MOVE = 150,
  SUN = 175,
  END = 240,
  EVERY = 5

/** The margin of the greatest distance an imprint is kept to, centimetres, of each image of the full walk: 0 or 1, far
 *  past the field (`imprintLimits`), so that both decide alike. */
const marginOf = (frame: number) => frame % 2

/** The atlas views read once the script is over (`ATLAS_VIEWS`). */
const ATLAS = ['surface-atlas-imprints', 'surface-atlas-albedo'] as const

/** What the cache decided in an image, as its metrics tell it: what it walked to decide it (`placementsCulled`,
 *  `imprintsAsked`, `answersRead`) left out, the full walk walking everything; the pages it made counted whole, drawn or
 *  copied from an imprint that shares them — which of the two follows when the device's work for the first was ready. */
const decisionOf = (m: SurfaceAtlasFrameMetrics | null | undefined) =>
  m &&
  JSON.stringify([
    m.placements,
    m.meshImprints,
    m.meshImprintsToAdd,
    m.lockedImprintsToUpdate,
    m.hiResPagesToAdd,
    m.captured + m.copied,
    m.refreshed,
    m.waiting,
    m.desiredTexels,
  ])

/** What the geometry held in an image, which the device's answers land: its pages resident and loaded so far, and the
 *  triangles its cut selected. */
const streamOf = (last: ReturnType<typeof lastFrameOf>) =>
  JSON.stringify([last?.residentPages, last?.pageLoads, last?.selectedTriangles])

/** The eye at frame `frame`: from (-30, 2.5, 3) to (30, 2.5, 3) over `CROSS` frames. */
function eyeAt(frame: number): [number, number, number] {
  const x = -30 + (60 * Math.min(frame, CROSS)) / CROSS
  return [x, 2.5, 3]
}

/** The field: a floor, and twelve rows of six boxes of two sizes and four paints. */
function field(world: World) {
  const floor = object.mesh(
    geometry.box(80, 0.2, 80),
    material.meshStandard({ color: 0x8a8a8a, roughness: 0.9 }),
  )
  floor.position.set(0, -0.1, 0)
  world.scene.add(floor)
  const paints = [0xd04030, 0x30b050, 0x3050d0, 0xe0e0e0].map((color) =>
    material.meshStandard({ color, roughness: 0.7 }),
  )
  const small = geometry.box(0.5, 0.5, 0.5),
    large = geometry.box(1.4, 1.4, 1.4)
  const boxes = []
  for (let i = 0; i < 12; i++)
    for (let j = 0; j < 6; j++) {
      const big = (i + j) % 3 === 0
      const box = object.mesh(big ? large : small, paints[(i * 7 + j) % 4])
      box.position.set(-33 + i * 6, big ? 0.7 : 0.25, -6 + j * 3)
      boxes.push(box)
      world.scene.add(box)
    }
  return boxes
}

/** A frame of `world` drawn, the device's work done and its answers heard before the next, whatever the wall clock. */
async function draw(world: World, device: () => GPUDevice | undefined) {
  await compiledFrame(device())
  world.render()
  await device()?.queue.onSubmittedWorkDone()
  await new Promise((done) => setTimeout(done, 0))
  await new Promise((done) => setTimeout(done, 0))
}

/** The script run once, `full` walking everything at each image: what the cache decided at each frame, the images of
 *  the checked frames, and the atlas views at its end. */
async function script(full: boolean) {
  const { world, close } = open(false)
  try {
    await world.ready
    world.scene.sky = {
      sun: false,
      atmosphere: false,
      heightFog: false,
      clouds: false,
      skyLight: false,
    }
    // A few captures an image: the placements that want imprints wait for them, nearest first.
    world.surfaceAtlas = { surfaceAtlasImprintCapturesPerFrame: 3, surfaceAtlasFeedback: false }
    const sun = light.directional({ intensity: 3, position: [6, 10, 4] })
    world.scene.add(light.ambient({ intensity: 0.2 }), sun)
    const boxes = field(world)
    await world.awaitPages()
    const pose = (frame: number) => {
      const [x, y, z] = eyeAt(frame)
      world.camera.position.set(x, y, z)
      world.camera.lookAt(x + 8, 0.5, 0)
      world.camera.updateMatrixWorld(true)
    }
    const device = () => (lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined)
    pose(0)
    // The atlas's viewer compiled before the world settles.
    for (const mode of ATLAS) {
      world.diagnostic.mode = mode
      for (let k = 0; k < 3; k++) await draw(world, device)
    }
    world.diagnostic.mode = 'beauty'
    const settled = !!(await settleBy(device, () => (world.render(), lastFrameOf(world)), 8))
    const decided: string[] = []
    const streamed: string[] = []
    const images: Image[] = []
    const atlases: string[] = []
    /** A frame drawn and what the cache decided in it, under limits of its own where the cache walks everything; beside
     *  it, what the geometry's streaming and cut held (`streamOf`). */
    const frameOf = async (frame: number) => {
      if (full) world.surfaceAtlas = { surfaceAtlasImprintCaptureMargin: marginOf(frame) }
      await draw(world, device)
      const last = lastFrameOf(world)
      decided.push(decisionOf(last?.surfaceAtlas) ?? 'none')
      streamed.push(streamOf(last))
    }
    for (let frame = 0; frame < END; frame++) {
      if (frame === MOVE) boxes[40].position.x += 1.5
      if (frame === SUN) {
        sun.intensity = 5
        sun.position.set(-4, 8, 6)
      }
      pose(frame)
      await frameOf(frame)
      if (frame % EVERY === EVERY - 1) images.push(await imageOf(world))
    }
    for (const mode of ATLAS) {
      world.diagnostic.mode = mode
      await frameOf(END)
      const { body } = await imageOf(world)
      atlases.push(createHash('sha256').update(body).digest('hex'))
    }
    return { decided, streamed, images, atlases, settled }
  } finally {
    close()
  }
}

type Run = Awaited<ReturnType<typeof script>>

/** Where `b` parts from `a`: the first frame whose decisions differ and the first view of the atlas that differs (-1
 *  for none), and at each checked frame how far its image lies from `a`'s (`apartOfImages`); what parts at the first
 *  such frame, how many frames part, and the first frame whose streaming parts (`streamOf`) with what parts there. */
function apart(a: Run, b: Run) {
  const decided = a.decided.findIndex((line, at) => line !== b.decided[at])
  const streamed = a.streamed.findIndex((line, at) => line !== b.streamed[at])
  return {
    decided,
    parted: a.decided.filter((line, at) => line !== b.decided[at]).length,
    decisions: decided < 0 ? null : [a.decided[decided], b.decided[decided]],
    streamed,
    streams: streamed < 0 ? null : [a.streamed[streamed], b.streamed[streamed]],
    atlas: a.atlases.findIndex((digest, at) => digest !== b.atlases[at]),
    images: a.images.map((image, at) => apartOfImages(b.images[at], image)),
  }
}

/** The script as the cache runs, again (the witness that it decides one history and draws one atlas), and walking
 *  everything at each image: how far the second and the third lie from the first, the frames' decisions and the
 *  distinct atlas views and images. */
export async function run() {
  const held = await script(false)
  const again = await script(false)
  const full = await script(true)
  const digest = (image: Image) => createHash('sha256').update(image.body).digest('hex')
  return {
    settled: [held.settled, again.settled, full.settled],
    frames: held.decided.length,
    checked: held.images.length,
    still: ceilDiv(SUN, EVERY),
    distinct: new Set(held.images.map(digest)).size,
    distinctDecisions: new Set(held.decided).size,
    again: apart(held, again),
    full: apart(held, full),
  }
}
