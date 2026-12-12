// The page of the pillars across a mirror (`mirror-pillars.gpu.ts`): a planar mirror on the floor at
// `y = -1` (`addFloorMirror`), and three shapes crossing its plane behind the scene's centre — an
// opaque red pillar, a transparent green one and a column of blue particles —, each sunk 0.9 m
// under the plane and standing 0.5 m over it. Drawn twice: on the device as it is, which cuts at the
// mirror's plane by `clip-distances` where it grants it, then with that feature taken off its device
// (`trillion3dGpuFeaturesOff`), which cuts each pixel instead. In each, the camera held still, moving
// slowly, then very fast along x; at each pose the image beside a twin world with no mirror, read pixel
// by pixel: a pillar's colour the mirror adds on the floor behind its foot is its sunk part reflected
// (it must be none), one it adds in front of its foot its standing part reflected (there must be some).
//
// Why behind the foot: the main eye and the mirrored one stand symmetric about the plane, so the floor
// pixels whose mirrored ray meets the sunk part at a depth `d` are those whose direct ray meets the
// pillar `d` over the plane; a sunk part deeper than the standing part is tall shows on floor pixels
// the pillar does not hide — farther than its foot, above it on the screen.
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { FEATURE, gpuCapsOf } from '../../../packages/sdk-browser/src/gpu/core/gpuCaps.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { addFloorMirror, flat, held, openWorld, SIZE } from './referenceWorld.ts'
import type { ProofWorld } from './referenceWorld.ts'
import { shown } from './referenceReads.ts'
import { shownAtPose } from './shownAtPose.ts'
import { added, BOTTOM, FOOT_Z, HALF, SHAPES, TOP } from './mirrorPillarsCount.ts'

/** The camera's x at each image of a regime: still, moving slowly, then very fast. */
const REGIMES = {
  still: [0, 0, 0, 0],
  moving: [0, 0.05, 0.1, 0.15],
  fast: [0, 0.6, 1.2, 1.8],
} as const

/** How far the floor and its mirror reach behind the scene: the floor pixels a sunk part's reflection
 *  falls on are those the pillar would cover up to its sunk depth over the plane — 0.9 m, from 15 m to
 *  75 m away here, past its top —; a floor of 20 metres ends at 16, and leaves under a pixel of them. */
const FLOOR_DEPTH = 200

/** The mirror's floor alone, its top the plane, reaching `FLOOR_DEPTH` behind the camera's target: what lies
 *  behind the shapes (`behind`). */
function bare(world: ReturnType<typeof createWorld>) {
  const floor = object.mesh(
    geometry.box(20, 0.2, FLOOR_DEPTH),
    material.meshStandard({ color: 0xffffff, metalness: 1, roughness: 0 }),
  )
  floor.position.set(0, -1.1, 10 - FLOOR_DEPTH / 2)
  world.scene.add(floor)
}

/** The scene: the mirror's floor (`bare`) and the three shapes across the plane; the world's clock paused, its
 *  particles born still (`column`). */
function pillars(world: ReturnType<typeof createWorld>) {
  bare(world)
  const pillar = (x: number, paint: ReturnType<typeof material.meshBasic>) => {
    const shape = object.mesh(geometry.box(2 * HALF, TOP - BOTTOM, 2 * HALF), paint)
    shape.position.set(x, (TOP + BOTTOM) / 2, FOOT_Z)
    return shape
  }
  const red = pillar(SHAPES.red, material.meshBasic({ color: 0xff0000 })),
    green = pillar(
      SHAPES.green,
      material.meshBasic({ color: 0x00ff00, transparent: true, opacity: 0.6 }),
    )
  world.scene.add(red, green)
  // A still column of blue particles: born at once in the pillar's box, at rest, living past the
  // proof; the world's clock paused from the start, so the image holds with no live particle aging,
  // the burst stepped by a step asked ahead, which a pause does not stand (`advance`).
  world.clock.paused = true
  const column = world.particles.add({
    capacity: 3000,
    rate: 0,
    origin: [SHAPES.blue, (TOP + BOTTOM) / 2, FOOT_Z],
    shape: { kind: 'box', size: [2 * HALF, TOP - BOTTOM, 2 * HALF] },
    lifetime: [1000, 1000],
    speed: 0,
    // At rest: no gravity (the default acceleration), which the first images' long steps — the
    // world's loading — would drop the column under the floor by before the clock is paused.
    acceleration: [0, 0, 0],
    blend: 'additive',
    size: 0.05,
    colorOverLife: [
      { at: 0, color: [0, 0, 1, 1] },
      { at: 1, color: [0, 0, 1, 1] },
    ],
    seed: 7,
  })
  column.burst(3000)
  column.advance(1 / 15)
}

/** Where the mirror's image and the twin's are apart behind a shape's foot (`apartAt`): what each shows there, and what
 *  lies behind the shapes there in each world (`backs`: the same pose of the floor alone, with and without the mirror),
 *  said in the run's output. A reading, judged by nothing: it tells a reflection of a sunk part from a background one
 *  world holds and the other does not. */
function behind(x: number, counts: ReturnType<typeof added>, images: Uint8Array[]) {
  const rgb = (image: Uint8Array, [row, column]: [number, number]) => {
    const at = (row * SIZE.width + column) * 4
    return [...image.subarray(at, at + 3)].join(',')
  }
  for (const [colour, { sunkAt, apartAt }] of Object.entries(counts))
    for (const place of apartAt) {
      const [mirrored, twin, mirroredBack, twinBack] = images.map((image) => rgb(image, place))
      const sunk = sunkAt.some(([row, column]) => row === place[0] && column === place[1])
      console.log(
        `[pillars] ${sunk ? 'sunk' : 'apart'} ${colour} x ${x} at ${place.join(',')}: mirrored ${mirrored} twin ${twin}; behind the shapes, mirrored ${mirroredBack} twin ${twinBack}`,
      )
    }
}

/** The worlds placed at camera `x`, its image drawn and put on the canvas — till each holds, where `hold` —, and
 *  read: the pillars with and without the mirror counted, the floor alone with and without it read where they are
 *  apart (`behind`). */
async function pose(worlds: ProofWorld[], x: number, hold: boolean) {
  const images: Uint8Array[] = []
  for (const made of worlds) {
    made.world.camera.position.set(x, 0, 6)
    made.world.camera.lookAt(x, 0, 0)
    made.world.camera.updateMatrixWorld(true)
    if (hold) await held(made.world)
    else await shownAtPose(made, `pillars x ${x}`)
    images.push(await shown(made))
  }
  const counts = added(images[0]!, images[1]!, x)
  behind(x, counts, images)
  return counts
}

/** The worlds a way opens, by name: the pillars with and without the mirror, the floor alone with and without it. */
const WORLDS = [
  ['pillars, mirror', pillars, true],
  ['pillars, twin', pillars, false],
  ['floor alone, mirror', bare, true],
  ['floor alone, twin', bare, false],
] as const

/** The page's address naming the device's features off (`trillion3dGpuFeaturesOff`), none by default. */
const featuresOff = (off: string | null) =>
  (location.search = off ? `?trillion3dGpuFeaturesOff=${off}` : '')

/** One way to cut: the mirror world and its twin, and the floor alone with and without the mirror, opened on a device with `clip-distances` taken off
 *  where `off` names it, every regime read, and how the device cut (`clipDistances`). */
async function way(off: string | null) {
  const address = location.search
  featuresOff(off)
  const worlds: ProofWorld[] = []
  try {
    for (const [, scene, mirror] of WORLDS) {
      const made = await openWorld(undefined, scene)
      worlds.push(made)
      if (mirror) addFloorMirror(made.world, FLOOR_DEPTH / 20)
      flat(made.world)
    }
    // Held first: the mirror's own programs, made apart, land before any image is read.
    for (const made of worlds) made.held = await held(made.world)
    const regimes: Record<string, ReturnType<typeof added>[]> = {}
    for (const [name, xs] of Object.entries(REGIMES)) {
      regimes[name] = []
      for (const x of xs) regimes[name].push(await pose(worlds, x, name === 'still'))
    }
    const device = sessionOf(worlds[0]!.world).gpuDevice
    return {
      clipDistances: !!device && gpuCapsOf(device).clipDistances,
      held: Object.fromEntries(worlds.map((made, k) => [WORLDS[k]![0], made.held])),
      regimes,
    }
  } finally {
    for (const { close } of worlds) close()
    location.search = address
  }
}

/** Both ways' readings, or the error that stopped one. */
export async function run() {
  const reading = (off: string | null) =>
    way(off).catch((error: unknown) => ({ error: String(error) }))
  return { device: await reading(null), fallback: await reading(FEATURE.clipDistances) }
}
