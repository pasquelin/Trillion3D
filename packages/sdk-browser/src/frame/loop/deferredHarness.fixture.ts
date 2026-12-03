import type { createDeferredLighting } from '../../lighting/deferred/deferred.ts'

export const view = () => ({}) as GPUTextureView
export const surface = {
  views: () => [view(), view(), view(), view()],
  stores: () => [view(), view()],
} as unknown as Parameters<Awaited<ReturnType<typeof createDeferredLighting>>['bind']>[0]
