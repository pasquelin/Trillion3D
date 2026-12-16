// The world budget the budget tests read: one over the world's pools, a frame's metrics as the last
// one held, and the shares a GPU total funds before its pools.
import { MIB } from '../../../../math/src/constants.ts'
import { worldBudget, worldPools, type Pools } from './budget.ts'
import { DEFAULT_PHYSICS_BUDGET } from '../../../../sdk-core/src/physics/index.ts'
import type { FrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import { SHADOW_POOL_BYTES, BOUNCE_PROBE_BYTES } from '../memory/shadowBudgetBytes.ts'
import { EFFECT_TARGET_BYTES } from '../memory/budget.fixture.ts'

export const budget = (
  frame: Partial<FrameMetrics> | null,
  asked: Omit<Pools, 'pageCache'> = {},
  pools: Pools = Object.assign(worldPools(), asked),
) =>
  worldBudget(
    pools,
    { explorer: null },
    { last: frame as FrameMetrics | null },
    {
      ...DEFAULT_PHYSICS_BUDGET,
    },
  )

/** The shares a GPU total funds before its pools: the shadows', the bounce probes', the effects'. */
export const FIXED = SHADOW_POOL_BYTES + BOUNCE_PROBE_BYTES + EFFECT_TARGET_BYTES

export const GIB = 1024 * MIB
