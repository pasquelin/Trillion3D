import { readPathTracingSetting } from '../../../../sdk-core/src/contracts/pathTracingOptions.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'

/** Whether the view is drawn by the path tracer: the world's word on the path tracing module where
 *  the world hands its session one (`EngineContext.pathTracingGate`, read live), else the session's
 *  own `pathTracing` setting — a measurement's session, which no world opened. One switch: in a
 *  world's session the setting is the page's word on the module (`followPathTracingWord`), never
 *  read here beside it. The lighting then makes the scene trace its rays go through for the image,
 *  and the lit image is the tracer's. */
export const pathTracingOn = (rt: Pick<WebgpuPagesRuntime, 'context'>) => {
  const gate = rt.context.pathTracingGate
  return gate ? gate.drawn : readPathTracingSetting(rt, 'pathTracing')
}
