// Declarations the units test reads (`field-units.test.ts`): a field whose `@unit` tag names no unit
// of the engine's.

/** A machine of the test's. */
export interface Odometer {
  /** How far it has gone, in furlongs. @unit furlongs */
  travelled: number
  /** Its dial's turn, radians. @unit radians */
  dial: number
}
