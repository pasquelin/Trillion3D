/**
 * CAR (#1598): the case a person sees in a street, made small — a car of blocks, a body, a cabin
 * and four wheels that turn, driven to and fro on a grey ground before a grey wall, under a sun
 * that casts its shadow, a building beside its way shading half of it, a light low wall behind the
 * sunlit end of its way, which the car's red tints as it stands there, every pass of a page's world
 * left as a page leaves it: the shadow maps and their filter, the indirect light, the short-range
 * occlusion, the reflections, the temporal antialiasing (the contact shadow, which a light casts
 * only when asked, is not). Whatever darkens or smears the ground or the wall round a car that moves
 * shows here, on surfaces that hold nothing else; each pass has its switch in the panel, so the one
 * that leaves the smear is the one whose switch takes it away. The charts of one pass each
 * (`shadow-cache.ts`, `contact-shadow.ts`, `indirect-light.ts`, `temporal-resolve.ts`, the
 * reflections') hold its cure; this one holds their meeting, as a street does: it isolates no
 * history (`Isolation`, `history: 'every'`), its mark is the car's presence in the passes that light
 * the room — hidden, the car is drawn and lights, shades and is reflected in nothing. Its signature
 * is its red, which the bounce carries to the light wall where it stops (`showsAt`): the bounce
 * exists, and its tint follows the car.
 *
 * Its page drives the car to and fro at the speed chosen, a turn at each end; the pause stands it,
 * the freeze stands it and draws no image, keeping the last on screen (`stand`). A proof walks its
 * motions (`ghostMotions`): the car from the shaded end of its way to the sunlit one at the default
 * speed, stopping by the light wall, the camera strafed, both.
 */
import type { Chart, ChartBox, ChartNode, ChartPose, GhostDressed, Vec3 } from './chart.ts'
import { ghostMotions, stand } from './ghost.ts'

/** The ground's size, its top at 0, and how far the car drives each way from the middle, metres. */
const GROUND: Vec3 = [60, 0.2, 30]
const REACH = 3.5
/** The wall at the ground's back: its sizes and how far behind the car's way it stands. */
const WALL: Vec3 = [60, 10, 0.2]
const WALL_BACK = 7
/** The building beside the way, between the sun and the left half of it: its sizes and its place.
 *  Its shadow lies across the ground there, so the car drives from the shade into the sun and back. */
const BUILDING: Vec3 = [4, 6, 1]
const BUILDING_AT: Vec3 = [-4.5, 3, -2.5]
/** The light low wall behind the sunlit end of the way: its sizes and its place, its face toward
 *  the way far enough back that its shadow, cast toward the eye, stops short of the car. */
const LIGHT_WALL: Vec3 = [3.2, 1.2, 0.4]
const LIGHT_WALL_AT: Vec3 = [3.5, 0.6, -2]
/** The car's parts, each a box by its sizes; the wheels' side and the axles' distance from the
 *  middle; how high the body rides over the axles. */
const BODY: Vec3 = [2.6, 0.5, 1.2]
const CABIN: Vec3 = [1.3, 0.42, 1.1]
const ROOF: Vec3 = [1.2, 0.04, 1.0]
const WHEEL = 0.56
const WHEEL_WIDTH = 0.22
const AXLES = 0.85
const RIDE = 0.05
/** How far back of the body's middle the cabin and the roof sit. */
const CABIN_BACK = 0.1
/** Where the sun stands, its light falling toward the origin: behind the car, upper left, so the
 *  shadow lies on the ground before it, toward the eye. */
const SUN_AT: Vec3 = [-5, 9, -6]
const FOV = 40
/** The car's red. */
const RED = '#c0392b'
/** Where everything stands once a proof's motion stops: the car at the right end of its way, the
 *  eye, its aim; where it starts, at the left end; how far off its rest the strafing camera starts. */
const REST: ChartPose = { mover: [REACH, 0, 0], eye: [0, 2.2, 9], target: [0, 0.5, 0] }
const FROM: Vec3 = [-REACH, 0, 0]
const STRAFE: Vec3 = [-2.2, 0, 0]
/** The speed the car drives at by default, metres a second: its way end to end in a motion. */
export const SPEED = 8

/** The body's middle over the ground, the axles' over it, the car's top over the ground. */
const AXLE = WHEEL / 2
const BODY_Y = AXLE + BODY[1] / 2 + RIDE
const TOP = BODY_Y + BODY[1] / 2 + CABIN[1] + ROOF[1]

/** The car's box with its ground point at `x`: its wheels, its body, its cabin and roof. */
const carBox = (x: number): ChartBox => ({
  centre: [x, TOP / 2, 0],
  half: [Math.max(BODY[0] / 2, AXLES + AXLE), TOP / 2, BODY[2] / 2 + WHEEL_WIDTH / 2],
})

/** Where the sun's light carries a point down to the ground over a metre of height: its way along
 *  the light, from the sun's place toward the origin. */
const SLANT: readonly [number, number] = [-SUN_AT[0] / SUN_AT[1], -SUN_AT[2] / SUN_AT[1]]

/** The ground the car's shadow may lie on with the car at `x`: the box spanning its base and its
 *  top carried down the sun's light (`SLANT`) — the shadow of a box lies within them. */
function shadowBox(x: number): ChartBox {
  const { centre, half } = carBox(x)
  const shift = [SLANT[0] * TOP, SLANT[1] * TOP] as const
  const lo = [
    centre[0] - half[0] + Math.min(0, shift[0]),
    centre[2] - half[2] + Math.min(0, shift[1]),
  ]
  const hi = [
    centre[0] + half[0] + Math.max(0, shift[0]),
    centre[2] + half[2] + Math.max(0, shift[1]),
  ]
  return {
    centre: [(lo[0]! + hi[0]!) / 2, 0, (lo[1]! + hi[1]!) / 2],
    half: [(hi[0]! - lo[0]!) / 2, 0.001, (hi[1]! - lo[1]!) / 2],
  }
}

/** The switches by which a node takes part in the passes that light the room: its shadow, its
 *  contact shadow, its cards and its distance fields, the reflections' captures and rays. */
const LIGHTING_SWITCHES = [
  'castShadow',
  'castContactShadow',
  'affectIndirectLighting',
  'affectDistanceFieldLighting',
  'visibleInReflections',
  'visibleInRayTracing',
] as const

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
  dress(world, { geometry, light, material, math, object }) {
    const matte = (color: string, roughness = 0.9) => material.meshStandard({ color, roughness })
    const ground = object.mesh(geometry.box(...GROUND), matte('#8c8c8c'))
    ground.position.y = -GROUND[1] / 2
    const wall = object.mesh(geometry.box(...WALL), matte('#9e9e9e'))
    wall.position.set(0, WALL[1] / 2, -WALL_BACK)
    const building = object.mesh(geometry.box(...BUILDING), matte('#b9b2a6'))
    building.position.set(...BUILDING_AT)
    const lightWall = object.mesh(geometry.box(...LIGHT_WALL), matte('#ececec'))
    lightWall.position.set(...LIGHT_WALL_AT)
    const part = (size: Vec3, color: string, roughness = 0.6) =>
      object.mesh(geometry.box(...size), matte(color, roughness))
    // The body carries the car's other parts: placing it places the car.
    const body = part(BODY, RED)
    const cabin = part(CABIN, '#9a9a9a')
    cabin.position.set(-CABIN_BACK, BODY[1] / 2 + CABIN[1] / 2, 0)
    const roof = part(ROOF, RED)
    roof.position.set(-CABIN_BACK, BODY[1] / 2 + CABIN[1] + ROOF[1] / 2, 0)
    body.add(cabin, roof)
    const wheels: ChartNode[] = []
    for (let k = 0; k < 4; k++) {
      const wheel = part([WHEEL, WHEEL, WHEEL_WIDTH], '#1c1c1c', 0.8)
      wheel.position.set(k < 2 ? AXLES : -AXLES, AXLE - BODY_Y, (k % 2 ? 1 : -1) * (BODY[2] / 2))
      body.add(wheel)
      wheels.push(wheel)
    }
    const sun = light.directional({
      color: '#ffffff',
      intensity: 3,
      castShadow: true,
      position: [...SUN_AT],
    })
    world.scene.background = math.color('#9fb4c8')
    world.scene.sky = { atmosphere: false, sun: false, skyLight: false, clouds: false }
    world.exposure = 1
    world.scene.add(
      ground,
      wall,
      building,
      lightWall,
      body,
      sun,
      light.hemisphere({ color: '#ffffff', groundColor: '#7a7a7a', intensity: 1 }),
    )
    const { camera } = world
    /** The car with its ground point at `x`, its wheels turned by the way run. */
    const drive = (x: number) => {
      body.position.set(x, BODY_Y, 0)
      for (const wheel of wheels) wheel.rotation.z = -x / AXLE
    }
    const place = (pose: ChartPose) => {
      drive(pose.mover[0])
      camera.fov = FOV
      camera.position.set(...pose.eye)
      camera.lookAt(...pose.target)
      camera.updateMatrixWorld(true)
    }
    place(REST)
    drive(-REACH)

    // The settings a switch puts back: what the world opened with.
    const opened = {
      indirect: world.indirectLight.screenProbes,
      occlusion: world.ambientOcclusion.ambientOcclusion,
      reflections: world.reflections.reflectionQuality,
      smoothing: world.temporalAntialiasing,
    }
    let speed = SPEED
    let hooked = false
    return {
      mover: body,
      isolates: {
        history: 'every',
        carrier: 'presence',
        mark: (shown) =>
          body.traverse((node) => {
            for (const name of LIGHTING_SWITCHES) node[name] = shown
          }),
      },
      motions: ghostMotions(REST, FROM, STRAFE, (2 * REACH) / SPEED),
      fov: FOV,
      signature: [1, -0.5, -0.5],
      place,
      boxes: ({ mover }) => [carBox(mover[0]), shadowBox(mover[0])],
      showsAt: [
        {
          centre: [LIGHT_WALL_AT[0], LIGHT_WALL_AT[1], LIGHT_WALL_AT[2] + LIGHT_WALL[2] / 2],
          half: [LIGHT_WALL[0] / 2, LIGHT_WALL[1] / 2, 0.001],
        },
      ],
      onChange(values, key) {
        const turned = (name: string) => key === undefined || key === name
        if (turned('speed')) speed = Number(values.speed)
        if (turned('pause') || turned('freeze')) stand(world, values)
        if (turned('shadows')) sun.castShadow = values.shadows !== false
        if (turned('indirectLight'))
          world.indirectLight = {
            screenProbes: values.indirectLight === false ? 'off' : opened.indirect,
          }
        if (turned('occlusion'))
          world.ambientOcclusion = {
            ambientOcclusion: values.occlusion === false ? false : opened.occlusion,
          }
        if (turned('reflections'))
          world.reflections = {
            reflectionQuality: values.reflections === false ? 'off' : opened.reflections,
          }
        if (turned('smoothing'))
          world.temporalAntialiasing = values.smoothing === false ? 'off' : opened.smoothing
        // The page drives the car from its first change on, to and fro at the speed chosen — a
        // triangle wave of the way run, a turn at each end; a proof that never calls this walks
        // the motions itself.
        if (hooked) return
        hooked = true
        world.beforeFrame(({ time }) => {
          const run = (time * speed) % (4 * REACH)
          drive(run < 2 * REACH ? run - REACH : 3 * REACH - run)
        })
      },
    }
  },
}
