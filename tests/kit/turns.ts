/** `count` turns of the event loop, each a task (`setImmediate`): the promises, the immediates and
 *  the answers a step let go run their course meanwhile. */
export async function turns(count: number) {
  for (let turn = 0; turn < count; turn++) await new Promise<void>((next) => setImmediate(next))
}
