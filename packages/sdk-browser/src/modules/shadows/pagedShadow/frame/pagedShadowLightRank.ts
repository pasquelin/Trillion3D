import type { PagedShadowFrame } from './pagedShadowProject.ts'

/** The slot in the light store of the frame's projected light `k`. */
export const rankOf = ({ rt, plan }: PagedShadowFrame, k: number) =>
  rt.lights.store.slotOf(plan.projected[k]!.id)
