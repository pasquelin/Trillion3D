// The path tracer's door: what the renderer reads of it while its code may be absent — its row of
// the pass slots (`PATH_TRACING_SLOT`), decided by the module's word alone (`./enabled.ts`). Its code,
// the traced image, its denoiser, their programs, tables and the views' accumulations, is the
// `pathTracing` family's (`./pathTracingCode.ts`), fetched by the first image that wants it.
import type { PassSlot } from '../../frame/slots/passSlot.ts'
import { pathTracingOn } from './enabled.ts'

/**
 * The path tracer's row of the pass slots: prepared at the `litImage` point, where an image it
 * traced stands in for the lit image (`PassSlotCode.replacesLighting`), and drawn over the lit
 * surfaces at the `overLitImage` point; a quiet view drawn again for it while its run has samples
 * left (`pathTracing` term). It fills no resource of the lit program, publishes no metric and owes
 * no history's convergence: while its code is absent, the image is lit as without the tracer.
 * Wanted where the view is drawn by it (`pathTracingOn`: the module's word, or a session's own
 * setting where no world hands one) — a SUPERSET of what the code draws or writes, as the code's
 * preparation reads that same word first and draws, writes and makes nothing where it is off
 * (`preparePathTracing`), and past it draws only where the sky, the scene's structures, the budget
 * and its kernels let it, none of which a fetch could change. What the code does while it is off,
 * give back what a view held, needs no fetch: no view holds anything of it before it arrived.
 */
export const PATH_TRACING_SLOT: PassSlot = {
  family: 'pathTracing',
  points: ['litImage', 'overLitImage'],
  term: 'pathTracing',
  wanted: pathTracingOn,
}
