import { EngineError } from '../../../../../sdk-core/src/contracts/cache.ts'

/** A refusal of a terrain's grass, by name: its options (`grassOptions.ts`) and its pushers
 *  (`pushersApi.ts`) refuse alike. */
export const grassRefusal = (what: string, details: Record<string, unknown>) =>
  new EngineError('INVALID_GRASS', `Terrain grass: ${what}`, details)
