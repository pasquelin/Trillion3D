/**
 * THE CAR OF BLOCKS (#1598) the car's chart drives in its street (`car.ts`) and the colour bounce's
 * along its white wall (`colour-bounce-car.ts`): a body and a roof of its paint, a grey cabin, four
 * dark wheels that turn as it rolls. It drives along x, its sides facing ±z; its ground point is
 * the middle of its body over the ground. A wheel is a box that turns about its axle: at an eighth
 * of a turn its corners reach its half diagonal, 0.396 m, from the axle 0.28 m up, so they dip up
 * to 0.116 m under the ground, within the car's box across and along (`carBox`), which starts at
 * the ground: the ground hides what sinks.
 */
import type { ChartBox, ChartEngine, ChartNode, Vec3 } from './chart.ts'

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

/** The body's middle over the ground, the axles' over it, the car's top over the ground. */
const AXLE = WHEEL / 2
const BODY_Y = AXLE + BODY[1] / 2 + RIDE
export const TOP = BODY_Y + BODY[1] / 2 + CABIN[1] + ROOF[1]
/** How far the car reaches from its middle across its way, its wheels' outer faces. */
export const CAR_HALF_WIDTH = BODY[2] / 2 + WHEEL_WIDTH / 2

/** The car's box with its ground point at `x` on the lane z = `lane`: its wheels, its body, its
 *  cabin and roof. */
export const carBox = (x: number, lane = 0): ChartBox => ({
  centre: [x, TOP / 2, lane],
  half: [Math.max(BODY[0] / 2, AXLES + AXLE), TOP / 2, CAR_HALF_WIDTH],
})

/** A car painted `colour` on the lane z = `lane`: its body, which carries every other part — adding
 *  it to a scene adds the car —, its paint, one material of its body and its roof, and its drive,
 *  which sets its ground point at `x` and turns its wheels by the way rolled. Made at x = 0. */
export function blockCar({ geometry, material, object }: ChartEngine, colour: string, lane = 0) {
  const matte = (color: string, roughness = 0.6) => material.meshStandard({ color, roughness })
  const part = (size: Vec3, paint: ReturnType<typeof matte>) =>
    object.mesh(geometry.box(...size), paint)
  const paint = matte(colour)
  const body = part(BODY, paint)
  const cabin = part(CABIN, matte('#9a9a9a'))
  cabin.position.set(-CABIN_BACK, BODY[1] / 2 + CABIN[1] / 2, 0)
  const roof = part(ROOF, paint)
  roof.position.set(-CABIN_BACK, BODY[1] / 2 + CABIN[1] + ROOF[1] / 2, 0)
  body.add(cabin, roof)
  // The four wheels, one geometry and one material for all.
  const wheelShape = geometry.box(WHEEL, WHEEL, WHEEL_WIDTH)
  const tyre = matte('#1c1c1c', 0.8)
  const wheels: ChartNode[] = []
  for (let k = 0; k < 4; k++) {
    const wheel = object.mesh(wheelShape, tyre)
    wheel.position.set(k < 2 ? AXLES : -AXLES, AXLE - BODY_Y, (k % 2 ? 1 : -1) * (BODY[2] / 2))
    body.add(wheel)
    wheels.push(wheel)
  }
  const drive = (x: number) => {
    body.position.set(x, BODY_Y, lane)
    for (const wheel of wheels) wheel.rotation.z = -x / AXLE
  }
  drive(0)
  return { body, paint, drive }
}
