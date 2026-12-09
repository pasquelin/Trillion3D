/** A few turns of the page, its timers stood in for (`t.mock.timers`): the promises and the
 *  immediates run, ten times over. */
export const pageTurns = async () => {
  for (let k = 0; k < 10; k++) await new Promise((done) => setImmediate(done))
}
