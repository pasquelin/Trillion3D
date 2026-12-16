// A session's layout over roots alone, for its tests (`layout.ts`).
import { createWebgpuPagesLayout } from './layout.ts'
import type { WebgpuPagesSetup } from './setup.ts'

/** The layout of `roots`, none bootstrapped, 64 pages at most: the census it reads one page a
 *  slot, 64 bytes the widest cluster; no page resident. */
export const layoutOver = (roots: readonly unknown[]) =>
  createWebgpuPagesLayout(
    { roots, bootstrap: [], cap: 64, census: { unitPages: 1 } } as unknown as WebgpuPagesSetup,
    () => -1,
  )
