// How a bench script runs its `main`: what it throws is written to stderr, its stack when it has one,
// and the process ends failed, never with an unhandled rejection.

/** Runs `main`, its failure said on stderr and the exit code set to 1. */
export const runMain = (main: () => Promise<unknown>) =>
  main().catch((error) => {
    process.stderr.write(String((error && error.stack) || error) + '\n')
    process.exitCode = 1
  })
