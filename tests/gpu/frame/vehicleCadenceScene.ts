// The scene the moving-vehicle cadence proof drives (`vehicleCadencePage.ts`): a sun and the sky's
// light, a rolled terrain and a generated car at full throttle, its chase camera written in
// `world.beforeFrame`.
import { HALF_PI } from '../../../packages/math/src/constants.ts'
import type { measurementSdk } from '../../kit/device/renderHarness.ts'
import { VEHICLE_MASSES } from '../../../packages/sdk-core/src/physics/vehicle/kit.fixture.ts'

type Sdk = Awaited<ReturnType<typeof measurementSdk>>

/** The terrain's height at `x, z`: gentle rolls a car drives over. */
const height = (x: number, z: number) => 0.4 * Math.sin(x / 13) * Math.sin(z / 17)

/** Lays the scene in `world` and drives its car: the car's body, which the camera chases, and the car. */
export function driveScene(sdk: Sdk, world: ReturnType<Sdk['createWorld']>) {
  world.scene.background = sdk.math.color('#9cc3d9')
  world.camera.far = 600
  const sun = sdk.light.directional({ intensity: 3, color: '#fff4e2', castShadow: true })
  sun.position.set(40, 60, -20)
  world.scene.add(sun, sdk.light.hemisphere({ intensity: 1.2 }))
  // The terrain: 400 m square, 160 cells a side, its height rolled, simulated as its triangles.
  const ground = sdk.geometry.plane(400, 400, 160, 160).rotateX(-HALF_PI)
  const place = ground.getAttribute('position')!
  for (let i = 0; i < place.count; i++)
    place.array[i * 3 + 1] = height(place.array[i * 3], place.array[i * 3 + 2])
  place.needsUpdate = true
  ground.computeVertexNormals()
  const terrain = sdk.object.mesh(
    ground,
    sdk.material.meshStandard({ color: '#6f8f4f', roughness: 0.9, physics: 'stone' }),
  )
  terrain.physics = { type: 'static', shape: { type: 'triangles' } }
  // The car: the body of `VEHICLE_SPECS`'s machine, four wheels at their rest, facing −z.
  const paint = sdk.material.meshStandard({ color: '#c03020', metalness: 0.6, roughness: 0.3 })
  const body = sdk.object.mesh(sdk.geometry.box(1.8, 0.5, 4.4), paint)
  body.physics = { mass: VEHICLE_MASSES.car }
  body.position.set(0, height(0, 0) + 0.33 + 0.3 + 0.05, 0)
  const rubber = sdk.material.meshStandard({ color: '#202020', roughness: 0.8 })
  const wheels = [-1, 1].flatMap((z) =>
    [-0.8, 0.8].map((x) => {
      const wheel = sdk.object.mesh(sdk.geometry.cylinder(0.33, 0.33, 0.25), rubber)
      wheel.position.set(x, -0.3, z * 1.33)
      wheel.rotation.z = HALF_PI
      body.add(wheel)
      return wheel
    }),
  )
  world.scene.add(terrain, body)
  const car = sdk.vehicle.car(body, { wheels })
  world.physics.add(car)
  car.drive({ throttle: 1, brake: 0, steer: 0, handbrake: false })
  // The chase camera, ahead of each frame: the pose this frame draws (`docs/SDK.md`, Loop).
  world.beforeFrame(() => {
    world.camera.position.set(0, 2.5, 7).applyQuaternion(body.quaternion).add(body.position)
    world.camera.lookAt(body.position)
    world.invalidate()
  })
  return { body, car }
}
