// The wait a frame owes the device's answers (#1598), light enough for the page harness the site
// reads: it imports no device module. The answers are counted in `../machine/deviceAnswers.ts`.
import { programsText, type Programs } from './programWait.ts'

/** The most a frame waits for the device's answers with none landing: a compile of a large program included. */
const DEVICE_ANSWERS_MS = 120_000

/** Waits until the device owes no answer, `mostMs` at most from the last that landed — a
 *  busy machine compiles its programs one after another —, past which the play ends by name, the
 *  programs still compiling named. */
export async function settleDevice(
  answers: { owed(): number; programs?: Programs },
  mostMs = DEVICE_ANSWERS_MS,
) {
  let owed = answers.owed(),
    until = performance.now() + mostMs
  while (owed > 0) {
    if (performance.now() > until) {
      const flying = answers.programs?.flying() ?? []
      throw new Error(
        `BENCH_DEVICE_ANSWERS: the device still owes ${owed} answers after ${mostMs / 1000} s${flying.length ? `, programs compiling: ${programsText(flying)}` : ''}`,
      )
    }
    await new Promise((done) => setTimeout(done, 1))
    const now = answers.owed()
    if (now < owed) until = performance.now() + mostMs
    owed = now
  }
}
