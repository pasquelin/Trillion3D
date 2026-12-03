import type { WebgpuLightState } from './lights.ts'

/** The shadow contents' version: the paged shadow map pages drawn, as their counts read back
 *  (`pagedShadowSettle.ts`); another count is another shadow. */
export const shadowEpoch = (lights: WebgpuLightState) =>
  lights.pagedShadow?.settle.renderedTotal ?? 0
