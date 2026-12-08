// What tests and tools read of the animation beyond its doors: the mixers' rich update, installed
// as the graph's family installs it, and the animation banks' clocks a test steps as a world's
// step does.
export { installRich } from './mixerRich.ts'
export { advanceBankClocks, createBankClock } from './bankClock.ts'

import { richUpdate } from './mixer.ts'

/** The counts of actions the rich update's writes walk while `run` runs, added to `into`: its
 *  write handed back after. */
export function walkedBy(run: () => void, into = new Set<number>()) {
  const write = richUpdate.write!
  richUpdate.write = (on, actions, ...rest) => (
    into.add(actions.length),
    write(on, actions, ...rest)
  )
  try {
    run()
  } finally {
    richUpdate.write = write
  }
  return into
}
