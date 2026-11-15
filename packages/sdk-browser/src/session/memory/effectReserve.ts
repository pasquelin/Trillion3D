import { effectChainBytesAt } from '../../modules/effects/effectChainBytes.ts'
import type { BudgetCanvas } from './memoryBudget.ts'

/**
 * GPU bytes of the effect chain's targets on the declared canvas
 * (`../../modules/effects/effectChainBytes.ts`):
 * two pass targets and every kind's own, by the one rule the renderer counts them with. Held
 * only while a chain has a pass, as the targets follow the image's size.
 */
export const effectTargetReserve = ({ width, height }: BudgetCanvas) =>
  effectChainBytesAt(width, height)
