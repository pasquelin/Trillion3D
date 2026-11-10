// Whether an object keeps V8's fast properties, the proof of an object a frame reads: an object
// literal holding a getter or a setter, or members given to an object one by one past a few, make
// it a dictionary, every read of it a lookup by name (`packages/sdk-core/src/runtime/joined.ts`).
// Among the maths, whose tests import nothing outside the package (`check:cycles`): every
// package's tests read it here.
import { setFlagsFromString } from 'node:v8'

// Set before the probe is compiled, and left set: the probe is parsed again at its first call.
setFlagsFromString('--allow-natives-syntax')
const probe = new Function('o', 'return %HasFastProperties(o)') as (o: object) => boolean

/** The names of `objects` that do not hold their members in V8's fast mode: none when every one
 *  does. */
export const dictionaries = (objects: Readonly<Record<string, object>>) =>
  Object.entries(objects)
    .filter(([, object]) => !probe(object))
    .map(([name]) => name)

/** Gives 2000 empty objects one member each, each of its own name: the empty literal's shape then
 *  holds as many transitions as a whole engine's does, past which V8 makes an object given its
 *  members one by one a dictionary at once. A test process alone never reaches it. */
export function saturateEmptyShape() {
  for (let k = 0; k < 2000; k++) {
    const empty: Record<string, number> = {}
    empty[`saturating${k}`] = k
  }
}
