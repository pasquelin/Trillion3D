import {
  withNodeWorkerShim,
  type NodeWorkerLike,
} from '../../../../../bench/oracles/browser/pageWorkNodeWorker.ts'

/** What a held worker is posted: a request's id and the name a test tells it by — its `name`, or its `op`. */
type Asked = { id: number; name?: string; op?: string }

/** A worker that holds what it is posted till the test answers it by name, `ok` and nothing else. */
export class HeldWorker {
  static made: HeldWorker[] = []
  onmessage: ((event: { data: { id: number; ok: true } }) => void) | null = null
  onerror = null
  onmessageerror = null
  readonly posted: Asked[] = []
  terminated = false
  constructor() {
    HeldWorker.made.push(this)
  }
  postMessage(message: Asked) {
    this.posted.push(message)
  }
  terminate() {
    this.terminated = true
  }
  answer(name: string) {
    const asked = this.posted.find((one) => (one.name ?? one.op) === name)!
    this.onmessage!({ data: { id: asked.id, ok: true } })
  }
}

/** `run` with every worker a held one, none made before it. */
export function withHeldWorkers(run: () => Promise<void>) {
  HeldWorker.made = []
  return withNodeWorkerShim(HeldWorker as unknown as NodeWorkerLike, run)
}

/** The names posted to each worker made, in order. */
export const postedNames = () =>
  HeldWorker.made.map((worker) => worker.posted.map((one) => one.name ?? one.op))
