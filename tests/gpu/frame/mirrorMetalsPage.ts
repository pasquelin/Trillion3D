// The page of the metal before a mirror (`mirror-metals.gpu.ts`): a polished metal ball standing over a mirror floor (`y = -1`) under a sky
// light of one colour all round, drawn with the floor's planar reflection and, a twin, without it, where rays give the floor the ball. The
// ball's own reflection is the sky's whichever way it looks, so its image in the mirror is known. A second pair stands before a red
// wall behind the eye, a cube capture between them: the ball in the mirror holds the wall's light, which the sky light alone does not know. A third
// pair stands in a closed room lit by a lamp under a daylight sky, where the ball reflects walls and no sky.
import { sessionOf } from '../../../packages/sdk-browser/src/session/world/session.ts'
import { heldCubeCaptures } from '../../../packages/sdk-browser/src/frame/render/cubeCaptureState.ts'
import { object } from '../../../packages/sdk-core/src/world/object/index.ts'
import { geometry } from '../../../packages/sdk-core/src/world/geometry/index.ts'
import { light } from '../../../packages/sdk-core/src/world/light/light.ts'
import { material } from '../../../packages/sdk-core/src/world/material/index.ts'
import type { createWorld } from '../../../packages/sdk-browser/src/session/world/world.ts'
import { mean } from '../../../packages/math/src/scalar/quantile.ts'
import { addFloorMirror, flat, held, openWorld, pixelOf } from './referenceWorld.ts'
import type { ProofWorld } from './referenceWorld.ts'
import { box, shown } from './referenceReads.ts'

type World = ReturnType<typeof createWorld>

/** The sky's light all round, linear. */
const SKY = [0.2, 0.35, 0.7] as const
/** The daylight over the closed room: how much stronger than `SKY`. */
const DAYLIGHT = 10
/** The ball: its radius and the height of its centre, metres; its image stands as deep under the plane. */
const RADIUS = 0.5
const CENTRE = -0.3
const IMAGE = -2 - CENTRE

/** A sky light of one colour, `SKY` times `strength`, its cube given, and nothing else of the sky. */
function evenSky(strength = 1) {
  const texels = new Float32Array(6 * 4 * 3)
  for (let at = 0; at < texels.length; at++) texels[at] = SKY[at % 3]! * strength
  return {
    ...{ sun: false, atmosphere: false, heightFog: false, clouds: false },
    skyLight: {
      ...{ realTimeCapture: false, lowerHemisphereIsSolidColor: false },
      ...{ sourceType: 'specifiedCubemap' as const, cubemap: { size: 2, texels } },
    },
  }
}

/** The mirror's floor and the ball over it under the sky, both polished metal. */
function ballUnderSky(world: World) {
  const metal = () => material.meshStandard({ color: 0xffffff, metalness: 1, roughness: 0 })
  const floor = object.mesh(geometry.box(20, 0.2, 20), metal())
  floor.position.set(0, -1.1, 0)
  const ball = object.mesh(geometry.sphere(RADIUS, 64, 48), metal())
  ball.position.set(0, CENTRE, 0)
  world.scene.add(floor, ball)
  world.scene.sky = evenSky()
}

/** The same before a red wall behind the eye. */
function ballBeforeWall(world: World) {
  ballUnderSky(world)
  const wall = object.mesh(geometry.box(40, 20, 0.2), material.meshBasic({ color: 0xff0000 }))
  wall.position.set(0, 9, 9)
  world.scene.add(wall)
}

/** The same shut in a room of white walls under a daylight sky, lit by a white lamp under its ceiling: no ray of the ball meets the sky. */
function ballInRoom(world: World) {
  ballUnderSky(world)
  world.scene.sky = evenSky(DAYLIGHT)
  const plaster = material.meshStandard({ color: 0xcccccc, roughness: 1 })
  const walls = [
    { size: [0.2, 8, 16], at: [-5, 2, 2] },
    { size: [0.2, 8, 16], at: [5, 2, 2] },
    { size: [12, 8, 0.2], at: [0, 2, -5] },
    { size: [12, 8, 0.2], at: [0, 2, 9] },
    { size: [12, 0.2, 16], at: [0, 5, 2] },
  ] as const
  for (const { size, at } of walls) {
    const wall = object.mesh(geometry.box(...size), plaster)
    wall.position.set(at[0], at[1], at[2])
    world.scene.add(wall)
  }
  world.scene.add(light.point({ intensity: 20, intensityUnits: 'candelas', position: [0, 4, 3] }))
}

/** The mean of each channel of `rgba` over the pixels within `reach` of the plane's point `(0, y)`. */
function colourAt(rgba: Uint8Array, y: number, reach: number) {
  const [x, row] = pixelOf(0, y, 0),
    px = Math.floor(x),
    py = Math.floor(row)
  const pixels = box(px - reach, py - reach, px + reach + 1, py + reach + 1)
  return [0, 1, 2].map((c) => mean(pixels.map((at) => rgba[at * 4 + c]!)))
}

/** One world drawn till it holds: its scene, with the floor's mirror where `mirror`, with a cube capture made before the wall where
 *  `capture`; what the ball's image shows at its middle, and where it reflects the wall, over the horizon behind the eye. */
async function drawn(build: (world: World) => void, mirror: boolean, capture: boolean) {
  const made: ProofWorld = await openWorld(undefined, build)
  try {
    if (mirror) addFloorMirror(made.world)
    if (capture)
      sessionOf(made.world).addCubeCapture({
        id: 'before the wall',
        influenceRadius: 60,
        matrix: [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0.5, 3, 1],
      })
    flat(made.world)
    let holds = await held(made.world)
    const captures = () => heldCubeCaptures.get(made.runtime()!)?.made ?? 0
    for (let k = 0; k < 20 && capture && captures() === 0; k++) {
      made.world.invalidate()
      holds = await held(made.world)
    }
    const rgba = await shown(made)
    return {
      ...{ holds, captures: captures() },
      ball: colourAt(rgba, IMAGE, 3),
      // The upper half of the ball stands lowest in its image.
      wall: colourAt(rgba, IMAGE - 0.6 * RADIUS, 1),
    }
  } finally {
    made.close()
  }
}

/** The six worlds, each its reading or the error that stopped it. */
export async function run() {
  const reading = (build: (world: World) => void, mirror: boolean, capture: boolean) =>
    drawn(build, mirror, capture).catch((error: unknown) => ({ error: String(error) }))
  return {
    mirror: await reading(ballUnderSky, true, false),
    traced: await reading(ballUnderSky, false, false),
    captured: await reading(ballBeforeWall, true, true),
    tracedWall: await reading(ballBeforeWall, false, true),
    room: await reading(ballInRoom, true, false),
    tracedRoom: await reading(ballInRoom, false, false),
  }
}
