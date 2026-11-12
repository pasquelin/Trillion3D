// The pawn family's chunk held on its way until a test lets it come: what a world whose controls
// wait for it does meanwhile (`controlsNoHold.test.ts`, `controlsWorldWait.test.ts`).
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { families } from '../../host/families.ts'

/** The pawn family, not arrived yet, held on its way: `come()` lets it come, `arriving` settles
 *  once it loaded. One round, as the loader's (`onDemand.ts`): one promise its whole way. */
export function pawnComing(t: TestContext) {
  assert.equal(families.pawn.arrived, false)
  let come = () => {}
  const coming = new Promise<void>((done) => (come = done))
  const load = families.pawn.load.bind(families.pawn),
    get = families.pawn.get.bind(families.pawn)
  const arriving = coming.then(load),
    round = arriving.then(() => {})
  t.mock.method(families.pawn, 'settled', () => round)
  t.mock.method(families.pawn, 'get', () => (families.pawn.arrived ? get() : undefined))
  return { come, arriving }
}
