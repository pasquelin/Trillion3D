/**
 * What the tests of the acts in a vehicle (`ragdollActs.h` law 17) share: the frames an act is
 * asked before a row's own is held, and a seat out of a body's reach. Read by
 * `ragdollBehaviourActsMediaVehicle.test.ts` and `ragdollBehaviourActsMediaVehicleSeat.test.ts`.
 * Lengths in metres, a frame one fixed step.
 */
import { HUMANOID } from './ragdollBehaviour.fixture.ts'

/** Frames an act asked before a row's own is held: taken at the first, the car set off at once not
 *  yet past a strap's slack (`belt.slack`) by the third. */
export const BEFORE = 3

/** A seat `over` legs over `at`: out of a body's reach, which it never sits in. */
export const above = (at: { x: number; y: number; z: number }, over: number) => ({
  x: at.x,
  y: at.y + over * HUMANOID.leg,
  z: at.z,
})
