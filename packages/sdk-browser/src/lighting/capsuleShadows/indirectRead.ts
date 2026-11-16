// What the lighting reads of the indirect capsule shadows whatever they draw: the factors buffer the
// image drew (`capsuleIndirectRead`), which the indirect pass binds (`DirectLightResources.capsuleIndirect`,
// `capsuleIndirectAt`), a stand-in in its place where it drew none. Their encoding sets it
// (`../../modules/shadows/capsuleShadows/host.ts`, `encodeCapsuleIndirectFactors`). No pass.
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** The factors drawn this image, by the runtime: none until the encoding sets them, none again each image. */
export const drawn = new WeakMap<object, { frame: number; buffer: GPUBuffer }>()

/** The factors buffer this image drew, none where it drew none. */
export const capsuleIndirectRead = (rt: WebgpuPagesRuntime) => {
  const d = drawn.get(rt)
  return d && d.frame === rt.run.frame ? d.buffer : undefined
}
