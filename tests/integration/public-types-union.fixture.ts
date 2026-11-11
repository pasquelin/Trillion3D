// A facade-shaped file for `public-types-audit.test.ts`: an array-like union, whose synthesized
// members (`map`, `filter`…) the audit must not walk, and a union holding an SDK contract this
// file does not export, which it must still find; an SDK function whose parameter is named by an
// alias of a literal union (`StoredLayout`), read as the union without its alias, which it must find
// by its declared name; and two literal unions of a constant, one with a summary of its own, one
// with only the constant's, which the audit of summaries must tell apart.
import type { Box3 } from '../../packages/sdk-core/src/world/math/box3.ts'

export const samples: number[] | Float32Array = []
export const bounds: Box3 | number[] = []
export { previewLayoutBlockBytes } from '../../packages/sdk-core/src/texture/previewFormat.ts'

/** The two distances. */
export const DOCUMENTED = ['near', 'far'] as const
/** One of two distances: a summary of the type's own. */
export type Documented = (typeof DOCUMENTED)[number]
/** The kinds of a thing: the constant's summary, not the type's. */
export const UNDOCUMENTED = ['first', 'second'] as const
export type Undocumented = (typeof UNDOCUMENTED)[number]
