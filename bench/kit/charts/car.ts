/**
 * CAR (#1598): the case a person sees in a street, made small — a car of blocks, a body, a cabin
 * and four wheels that turn (`blockCar.ts`), driven to and fro on a grey ground before a grey wall,
 * under a sun that casts its shadow, a building beside its way shading half of it, a light low wall
 * behind the sunlit end of its way, which the car's red tints as it stands there, every pass of a
 * page's world left as a page leaves it: the shadow maps and their filter, the indirect light, the
 * short-range occlusion, the reflections, the temporal antialiasing (the contact shadow, which a
 * light casts only when asked, is not). Whatever darkens or smears the ground or the wall round a
 * car that moves shows here, on surfaces that hold nothing else; each pass has its switch in the
 * panel, so the one that leaves the smear is the one whose switch takes it away. The charts of one
 * pass each (`shadow-cache.ts`, `contact-shadow.ts`, `indirect-light.ts`, `temporal-resolve.ts`,
 * the reflections') hold its cure; this one holds their meeting, as a street does: it isolates no
 * history (`Isolation`, `history: 'every'`), its mark is the car's presence in the passes that light
 * the room — hidden, the car is drawn and lights, shades and is reflected in nothing. Its signature
 * is its red, which the bounce carries to the light wall where it stops (`showsAt`): the bounce
 * exists, and its tint follows the car.
 *
 * Its page drives the car to and fro at the speed chosen, a turn at each end, its way run summed
 * from the frames' seconds, so a new speed goes on from where the car stands; the pause stands it,
 * the freeze stands it and draws no image, keeping the last on screen (`stand`). A proof walks its
 * motions (`ghostWalk`, the page's player left out: the page drives the car itself): the car from
 * the shaded end of its way to the sunlit one at the default speed, stopping by the light wall,
 * the camera strafed, both.
 */
import {
  turned,
  type Chart,
  type ChartBox,
  type ChartPose,
  type GhostDressed,
  type Vec3,
} from './chart.ts'
import { blockCar, carBox, TOP } from './blockCar.ts'
import { toAndFro, wayRun } from './drive.ts'
import { ghostWalk, stand } from './ghost.ts'
import { keepOut, LIGHTING_SWITCHES, room, SKY } from './room.ts'

/** The street, the room made wide (`room`): its ground's width and depth, its top at 0, the wall's
 *  height at the ground's back and its front face's depth; how far the car drives each way from the
 *  middle, metres. */
const STREET = { width: 60, depth: 30, height: 10, wallZ: -6.9 }
const REACH = 3.5
/** The building beside the way, between the sun and the left half of it: its sizes and its place.
 *  Its shadow lies across the ground there, so the car drives from the shade into the sun and back. */
const BUILDING: Vec3 = [4, 6, 1]
const BUILDING_AT: Vec3 = [-4.5, 3, -2.5]
/** The light low wall behind the sunlit end of the way: its sizes and its place, its face toward
 *  the way far enough back that its shadow, cast toward the eye, stops short of the car. */
const LIGHT_WALL: Vec3 = [3.2, 1.2, 0.4]
const LIGHT_WALL_AT: Vec3 = [3.5, 0.6, -2]
/** Where the sun stands, its light falling toward the origin: behind the car, upper left, so the
 *  shadow lies on the ground before it, toward the eye. */
const SUN_AT: Vec3 = [-5, 9, -6]
/** The car's red. */
const RED = '#c0392b'
/** Where everything stands once a proof's motion stops: the car at the right end of its way, the
 *  eye, its aim; where it starts, at the left end. */
const REST: ChartPose = { mover: [REACH, 0, 0], eye: [0, 2.2, 9], target: [0, 0.5, 0] }
const FROM: Vec3 = [-REACH, 0, 0]
/** The speed the car drives at by default, metres a second: its way end to end in a motion. */
export const SPEED = 8

/** Where the sun's light carries a point down to the ground over a metre of height: its way along
 *  the light, from the sun's place toward the origin. */
const SLANT: readonly [number, number] = [-SUN_AT[0] / SUN_AT[1], -SUN_AT[2] / SUN_AT[1]]
/** How far the sun's light carries the car's top across the ground, along x and z (`SLANT`). */
const SHIFT = [SLANT[0] * TOP, SLANT[1] * TOP] as const

/** The ground the car's shadow may lie on with the car at `x`: the box spanning its base and its
 *  top carried down the sun's light (`SHIFT`) — the shadow of a box lies within them. */
function shadowBox(x: number): ChartBox {
  const { centre, half } = carBox(x)
  const x0 = centre[0] - half[0] + Math.min(0, SHIFT[0])
  const x1 = centre[0] + half[0] + Math.max(0, SHIFT[0])
  const z0 = centre[2] - half[2] + Math.min(0, SHIFT[1])
  const z1 = centre[2] + half[2] + Math.max(0, SHIFT[1])
  return {
    centre: [(x0 + x1) / 2, 0, (z0 + z1) / 2],
    half: [(x1 - x0) / 2, 0.001, (z1 - z0) / 2],
  }
}

export const car: Chart<GhostDressed> = {
  id: 'car',
  title: 'Car: blocks that drive on a ground',
  shows:
    'A car of blocks, its wheels turning, drives to and fro on a grey ground under a sun. Every pass is on, as in a street, and each has its switch.',
  right:
    'The shadow stays under the car and its edge stays sharp. The ground and the wall keep no dark smear before, behind or round the car, at any speed.',
  proof: 'tests/gpu/ghost/car.gpu.ts',
  controls: {
    speed: [0, 30, SPEED, 0.5],
    pause: false,
    freeze: false,
    shadows: true,
    indirectLight: true,
    occlusion: true,
    reflections: true,
    smoothing: true,
  },
  stats: true,
  dress(world, engine) {
    const { geometry, material, object } = engine
    const { sun } = room(world, engine, { ...STREET, sunAt: SUN_AT, background: SKY })
    const matte = (color: string) => material.meshStandard({ color, roughness: 0.9 })
    const building = object.mesh(geometry.box(...BUILDING), matte('#b9b2a6'))
    building.position.set(...BUILDING_AT)
    const lightWall = object.mesh(geometry.box(...LIGHT_WALL), matte('#ececec'))
    lightWall.position.set(...LIGHT_WALL_AT)
    // The body carries the car's other parts: placing it places the car.
    const { body, drive } = blockCar(engine, RED)
    world.scene.add(building, lightWall, body)
    const walked = ghostWalk(world, body, {
      rest: REST,
      from: FROM,
      seconds: (2 * REACH) / SPEED,
      signature: [1, -0.5, -0.5],
      boxes: ({ mover }) => [carBox(mover[0]), shadowBox(mover[0])],
      move: ([x]) => drive(x),
      isolates: {
        history: 'every',
        carrier: 'presence',
        mark: (shown) =>
          body.traverse((node) => {
            for (const name of LIGHTING_SWITCHES) node[name] = shown
          }),
      },
    })
    drive(-REACH)
    const way = wayRun(world, (run) => drive(toAndFro(run, REACH)))
    return {
      ...walked,
      showsAt: [
        {
          centre: [LIGHT_WALL_AT[0], LIGHT_WALL_AT[1], LIGHT_WALL_AT[2] + LIGHT_WALL[2] / 2],
          half: [LIGHT_WALL[0] / 2, LIGHT_WALL[1] / 2, 0.001],
        },
      ],
      onChange(values, key) {
        if (turned(key, 'speed')) way.speed = Number(values.speed)
        if (turned(key, 'pause', 'freeze')) stand(world, values)
        if (turned(key, 'shadows')) sun.castShadow = values.shadows !== false
        // A pass switched off is kept out, switched on given back to the world's preset.
        if (turned(key, 'indirectLight'))
          keepOut(world, { indirect: values.indirectLight === false })
        if (turned(key, 'occlusion')) keepOut(world, { occlusion: values.occlusion === false })
        if (turned(key, 'reflections'))
          keepOut(world, { reflections: values.reflections === false })
        if (turned(key, 'smoothing')) keepOut(world, { temporal: values.smoothing === false })
        // The page drives the car from its first change on, to and fro at the speed chosen, its
        // way run summed from the frames' seconds (`wayRun`); a proof that never calls this walks
        // the motions itself.
        way.start()
      },
    }
  },
}
