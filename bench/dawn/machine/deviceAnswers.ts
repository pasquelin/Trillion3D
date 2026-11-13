// The answers a device owes the engine (#1598): a program compiled aside (`create…PipelineAsync`),
// a buffer mapped (`mapAsync`), its work done (`onSubmittedWorkDone`) — each counted from its ask to
// its settling. The bench lets every one land before the next frame, as it lets the files asked
// land (`../../kit/answers.ts`): a frame draws or holds on the answers of the frames before it,
// never on how long the device took to give them, so two plays hold and draw the same frames.

/** The asks whose answer is a promise, by the interface that holds them. */
const ASKS: readonly (readonly [string, string])[] = [
  ['GPUDevice', 'createRenderPipelineAsync'],
  ['GPUDevice', 'createComputePipelineAsync'],
  ['GPUBuffer', 'mapAsync'],
  ['GPUQueue', 'onSubmittedWorkDone'],
]

/** The most a frame waits for the device's answers: a compile of a large program included. */
const DEVICE_ANSWERS_MS = 120_000

/** A promise's ask, as a prototype holds it. */
type Ask = (this: unknown, ...args: unknown[]) => Promise<unknown>

/**
 * Counts the answers owed on the interfaces of `g` (WebGPU's globals): each ask's promise is
 * handed back as one that settles as it does, the count taken down first — the engine hears the
 * same answer, a rejection it leaves unheard still unheard. Returns the count.
 */
export function countDeviceAnswers(g: Record<string, { prototype: object } | undefined>) {
  let owed = 0,
    asked = 0
  for (const [name, method] of ASKS) {
    const proto = g[name]?.prototype as Record<string, Ask> | undefined
    const ask = proto?.[method]
    if (!proto || typeof ask !== 'function') continue
    proto[method] = function (this: unknown, ...args: unknown[]) {
      const answer = ask.apply(this, args)
      owed++
      asked++
      return answer.then(
        (value) => {
          owed--
          return value
        },
        (error: unknown) => {
          owed--
          throw error
        },
      )
    }
  }
  /** `asked`: the asks ever made, which tell a round of waits that asked nothing more. */
  return { owed: () => owed, asked: () => asked }
}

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
