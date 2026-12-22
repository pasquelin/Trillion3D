/** The time limit of `node --test`, in milliseconds (`--test-timeout`): the suite's and
 *  `test:unfinished`'s alike. */
export const TEST_TIMEOUT_MS = 300_000

/** The flags every unit test runs under, wherever it runs: a test green under others proves nothing
 *  here (`environmentKey`). How many run at once is no such flag. */
export const RUNNER_FLAGS = [
  '--experimental-strip-types',
  '--test',
  `--test-timeout=${TEST_TIMEOUT_MS}`,
] as const
