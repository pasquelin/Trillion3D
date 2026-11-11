/**
 * The browser's named types a public signature reads that no other line of the entry carries:
 * published so a caller can name what it passes and receives
 * (`tests/integration/public-types-audit.test.ts`). Types alone: nothing reaches the bundle.
 */
export type { ChangedRuns } from '../geometry/residency/ranges.ts'
export type { DrawDistance, RootParent } from '../geometry/selection/types.ts'
export type { RowCell } from '../geometry/partition/rowCells.ts'
export type { PhysicsField } from '../physics/physicsByName.ts'
export type { TexelKind } from '../materials/texture/floatTexels.ts'
