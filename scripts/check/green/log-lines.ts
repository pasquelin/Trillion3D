import { createHash } from 'node:crypto'
import type { Look } from './fs-calls.ts'

/** The environment variable that names the folder a run's logs are written to. */
export const LOG_FOLDER = 'TRILLION3D_GREEN_LOGS'

/** One line of a test's log (`observe.ts`): when its process started and how it ended (its exit
 *  code, the milliseconds of processor it took, the milliseconds it lasted); each worker thread
 *  asked for (`worker`) and each that was watched (`thread`); what it looked at, a module loaded
 *  among it, and what it looked at after having made it itself (`own`); the variables it read; what
 *  nobody could follow. */
export type Line =
  | ['start', number]
  | ['exit', number, number, number]
  | ['worker', number, number]
  | ['thread', number]
  | ['look', Look, string]
  | ['own', Look, string]
  | ['env', string]
  | ['unknown', string]

/** The name of the log of the test at `file`, an absolute path. */
export const logName = (file: string) =>
  `${createHash('sha256').update(file).digest('hex').slice(0, 24)}.log`
