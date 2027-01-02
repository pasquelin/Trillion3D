// The page of the emissive bounce proof (`emissive-bounce.gpu.ts`): a world lit by an emissive panel alone — no lamp, no sky — over a
// grey floor, as it holds; the floor in front of the panel is lit by the bounce
// from its emissive surfaces. Its witness is the same world with the panel dark; and the panel switched off, or on, once the world
// held, the floor follows: as dark, or as lit, as the world opened so. Each world names its quality level: under `auto`, the default, the
// hardware benchmark's answer moves the level, and the floor read hung on whether it came before the world held (#1798). A world whose level
// climbs once it held, as that answer makes it, is lit as one opened at the level it climbs to.
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import { lastFrameOf, sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { imageOf, open, type World } from '../world/appendProof.ts'
import { settleBy } from '../world/proofWorld.ts'

/** The panel's emission in each case: as the world opens, then once it held where it changes. */
const CASES = { lit: [8], dark: [0], dimmed: [8, 0], brightened: [0, 8], low: [2], lowered: [8, 2] }

/** The levels the floor is lit at, a gather each: the view probes', then the diffuse grid's, which a world is drawn with until the
 *  hardware benchmark answers. */
export const LEVELS = ['max', 'balanced'] as const

/** What a case's floor is: its mean, and whether the world held. */
type Floor = { mean: number; held: boolean }

/** The mean of the red, green and blue of the floor in front of the panel, the bottom third of the image (its first rows). */
function floorMean({ body, w, h }: { body: Uint8Array; w: number; h: number }) {
  let sum = 0,
    count = 0
  for (let y = 0; y < Math.floor(h / 3); y++)
    for (let x = Math.floor(w / 4); x < Math.floor((3 * w) / 4); x++, count++) {
      const at = (y * w + x) * 4
      sum += (body[at] + body[at + 1] + body[at + 2]) / 3
    }
  return sum / count
}

/** Whether `world` holds its image, drawn until it does. */
const held = async (world: World) =>
  !!(await settleBy(
    () => (lastFrameOf(world) ? sessionOf(world).gpuDevice : undefined),
    () => (world.render(), lastFrameOf(world)),
  ))

type Level = (typeof LEVELS)[number]
/** A change made to a world that holds: its panel's emission, or its level. */
type Change = { emission: number } | { preset: Level }

/** An emitter over the floor — the box it is and where it stands — and where the camera stands and looks. */
interface Placed {
  readonly size: readonly [number, number, number]
  readonly at: readonly [number, number, number]
  readonly eye: readonly [number, number, number]
  readonly look: readonly [number, number, number]
}
/** The panel, in the image. */
const PANEL: Placed = { size: [3, 0.1, 3], at: [0, 1.2, 0], eye: [0, 2.5, 6], look: [0, 0.3, 0] }

/** The floor of a world opened at the level `preset` before an emitter (`placed`, the panel) of `emission`, once it holds after the
 *  last of `changes`, and whether it held each time. */
export async function floorAt(
  preset: Level,
  emission: number,
  changes: Change[],
  placed = PANEL,
): Promise<Floor> {
  const { world, close } = open(false, { quality: { preset } })
  try {
    await world.ready
    world.scene.sky = {
      sun: false,
      atmosphere: false,
      heightFog: false,
      clouds: false,
      skyLight: false,
    }
    const floor = object.mesh(
      geometry.box(10, 0.2, 10),
      material.meshStandard({ color: 0x9a9a9a, roughness: 0.9 }),
    )
    floor.position.set(0, -0.1, 0)
    const paint = material.meshStandard({
      color: 0x000000,
      emissive: 0xffffff,
      emissiveIntensity: emission,
    })
    const panel = object.mesh(geometry.box(...placed.size), paint)
    panel.position.set(...placed.at)
    world.scene.add(floor, panel)
    await world.awaitPages()
    world.camera.position.set(...placed.eye)
    world.camera.lookAt(...placed.look)
    world.camera.updateMatrixWorld(true)
    let all = await held(world)
    for (const change of changes) {
      if ('preset' in change) world.quality.preset = change.preset
      else paint.emissiveIntensity = change.emission
      all = (await held(world)) && all
    }
    return { mean: floorMean(await imageOf(world)), held: all }
  } finally {
    close()
  }
}

/** Each case's floor at the level `preset`. */
async function floorsAt(preset: Level) {
  const floors = {} as Record<keyof typeof CASES, Floor>
  for (const [name, [first, ...then]] of Object.entries(CASES))
    floors[name as keyof typeof CASES] = await floorAt(
      preset,
      first,
      then.map((emission) => ({ emission })),
    )
  return floors
}

/** Each level's floors (`floorsAt`), and the lit floor of a world that held at the diffuse grid's level, then climbed to the view
 *  probes'. */
export async function run() {
  const floors = {} as Record<Level, Awaited<ReturnType<typeof floorsAt>>>
  for (const preset of LEVELS) floors[preset] = await floorsAt(preset)
  return { floors, climbed: await floorAt('balanced', CASES.lit[0], [{ preset: 'max' }]) }
}
