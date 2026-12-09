import { turns } from '../../../../../../tests/kit/turns.ts'

/** A few turns of the page, its timers stood in for (`t.mock.timers`): the promises and the
 *  immediates run, ten times over. */
export const pageTurns = () => turns(10)
