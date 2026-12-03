// A thread of the ghost judge (`judgePool.ts`): judges each capture it is handed (`judgeCapture`)
// and hands back the result, its maps and pictures moved, not copied; a capture that fails is
// handed back as its error's message, which names it.
import { parentPort } from 'node:worker_threads'
import { judgeCapture, transfersOf, type CaptureJob } from './judgeJob.ts'

parentPort!.on('message', ({ at, job }: { at: number; job: CaptureJob }) => {
  try {
    const result = judgeCapture(job)
    parentPort!.postMessage({ at, result }, transfersOf(result))
  } catch (error) {
    parentPort!.postMessage({ at, error: (error as Error).message ?? String(error) })
  }
})
