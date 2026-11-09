import type { CellFrameIo } from './cellsPrime.ts'

/** The io of a partition no session lends to: it reads, asks and tells nothing, and its decodes
 *  are refused. What a model's cells close by with no session open (`modelFates.ts`), in a module
 *  of its own: the world's models read it without the CDN core holding the cells' code
 *  (`cells.ts`). */
const NO_DECODE = () => Promise.reject(new Error('a partition no session lends to decodes nothing'))
export const NO_SESSION: CellFrameIo = {
  bytes: () => undefined,
  ...{ decode: NO_DECODE, decodePage: NO_DECODE, failed: () => false },
  ...{ request() {}, admit() {}, forget() {}, update() {} },
}
