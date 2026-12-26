/**
 * THE NUMBERS THE OBJECTS TAKE as a world places them: the core's half of the order the coplanar layers read
 * (`placedSerial.ts`, the renderer's, which says the order and reads these).
 */
let count = 0
/** The number each node holds, read by `placedSerial`. */
export const serials = new WeakMap<object, number>()

/** `node` entered a world, or came back to one it had left: it takes the next number, placed after every node placed before. */
export const enteredWorld = (node: object) => {
  serials.set(node, ++count)
  return count
}

/** @internal The count the numbers start past, for the tests: none taken since reads it. */
export const placedCount = (from?: number) => (from === undefined ? count : (count = from))
