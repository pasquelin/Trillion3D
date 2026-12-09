import { EngineError } from '../../../contracts/cache.ts'

/** Whether `error` is the material graph's refusal naming the node of rank `node`, in words matching `message`. */
export const graphRefusal = (node: number, message: RegExp) => (error: unknown) =>
  error instanceof EngineError &&
  error.code === 'INVALID_MATERIAL' &&
  error.details.node === node &&
  message.test(error.message)
