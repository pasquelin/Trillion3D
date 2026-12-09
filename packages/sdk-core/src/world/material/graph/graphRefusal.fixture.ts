import { EngineError } from '../../../contracts/cache.ts'

/** Whether `error` is the material refusal whose details name `key` as `value`, in words matching
 *  `message`. */
export const materialRefusal = (key: string, value: unknown, message: RegExp) => (error: unknown) =>
  error instanceof EngineError &&
  error.code === 'INVALID_MATERIAL' &&
  error.details[key] === value &&
  message.test(error.message)

/** Whether `error` is the material graph's refusal naming the node of rank `node`, in words matching `message`. */
export const graphRefusal = (node: number, message: RegExp) =>
  materialRefusal('node', node, message)
