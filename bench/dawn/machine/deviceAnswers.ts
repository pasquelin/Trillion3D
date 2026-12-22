// The answers a device owes the engine (#1598): a program compiled aside (`create…PipelineAsync`),
// a buffer mapped (`mapAsync`), its work done (`onSubmittedWorkDone`) — each counted from its ask to
// its settling. The bench lets every one land before the next frame, as it lets the files asked
// land (`../../kit/answers.ts`): a frame draws or holds on the answers of the frames before it,
// never on how long the device took to give them, so two plays hold and draw the same frames.
import { pipelineLabel } from '../../../packages/sdk-browser/src/lighting/deferred/compileLedger.ts'
import type { Programs } from '../capture/programWait.ts'

/** The asks whose answer is a promise, by the interface that holds them. */
const ASKS: readonly (readonly [string, string])[] = [
  ['GPUDevice', 'createRenderPipelineAsync'],
  ['GPUDevice', 'createComputePipelineAsync'],
  ['GPUBuffer', 'mapAsync'],
  ['GPUQueue', 'onSubmittedWorkDone'],
]

/** A promise's ask, as a prototype holds it. */
type Ask = (this: unknown, ...args: unknown[]) => Promise<unknown>

/**
 * Counts the answers owed on the interfaces of `g` (WebGPU's globals): each ask's promise is
 * handed back as one that settles as it does, the count taken down first — the engine hears the
 * same answer, a rejection it leaves unheard still unheard. Returns the count.
 *
 * `lateMs` (`BENCH_LATE_PROGRAMS`): the engine hears of each program compiled aside this many
 * milliseconds after the device made it, as on a machine whose compiler is slow. The count is
 * taken down at the device's own answer, so frames play on meanwhile: what a frame shows without
 * the program, or whether it is held, is what such a play reads. `programs` keeps it in flight
 * until the engine hears of it: a loading waits for it (`settleLoading`).
 */
export function countDeviceAnswers(
  g: Record<string, { prototype: object } | undefined>,
  lateMs = 0,
) {
  let owed = 0,
    asked = 0,
    landed = 0
  /** The programs asked and not heard of yet, by ask. */
  const flying = new Map<symbol, string>()
  for (const [name, method] of ASKS) {
    const proto = g[name]?.prototype as Record<string, Ask> | undefined
    const ask = proto?.[method]
    if (!proto || typeof ask !== 'function') continue
    proto[method] = function (this: unknown, ...args: unknown[]) {
      const answer = ask.apply(this, args)
      owed++
      asked++
      const program = name === 'GPUDevice'
      const key = Symbol(method)
      if (program) flying.set(key, pipelineLabel((args[0] ?? {}) as object))
      /** The engine hears of the program now. */
      const heard = () => void (flying.delete(key) && landed++)
      return answer.then(
        (value) => {
          owed--
          if (!(lateMs > 0) || !program) return (heard(), value)
          return new Promise((hear) => setTimeout(() => (heard(), hear(value)), lateMs))
        },
        (error: unknown) => {
          owed--
          heard()
          throw error
        },
      )
    }
  }
  /** `asked`: the asks ever made, which tell a round of waits that asked nothing more. */
  const programs: Programs = { flying: () => [...flying.values()], landed: () => landed }
  return { owed: () => owed, asked: () => asked, programs }
}
