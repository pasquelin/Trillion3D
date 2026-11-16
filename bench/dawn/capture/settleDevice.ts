// The wait a frame owes the device's answers (#1598), light enough for the page harness the site
// reads: it imports nothing. The answers are counted in `../machine/deviceAnswers.ts`.

/** The most a frame waits for the device's answers: a compile of a large program included. */
const DEVICE_ANSWERS_MS = 120_000

/** Waits until the device owes no answer, `mostMs` at most, past which the play ends by name. */
export async function settleDevice(answers: { owed(): number }, mostMs = DEVICE_ANSWERS_MS) {
  const until = performance.now() + mostMs
  while (answers.owed() > 0) {
    if (performance.now() > until)
      throw new Error(
        `BENCH_DEVICE_ANSWERS: the device still owes ${answers.owed()} answers after ${mostMs / 1000} s`,
      )
    await new Promise((done) => setTimeout(done, 1))
  }
}
