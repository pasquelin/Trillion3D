import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { poolPasses } from './translucencyPasses.ts'

/** The passes whose pools an image may draw, by the session's context: noted at each frame's entry
 *  (`../modules/particles/gpu/webgpuParticleFrame.ts`), every pass before the first one. */
const shown = new WeakMap<object, number>()

/** The set of passes the image draws pools in: those of its pools whose programs landed. A pool that
 *  joined changes nothing of the image before — the targets its layers need are made then, which
 *  restarts the reflections' history. */
export function shownPoolPasses({ context }: Pick<WebgpuPagesRuntime, 'context'>) {
  const pools = context.particles
  return pools?.length ? poolPasses(pools) & (shown.get(context) ?? ~0) : 0
}

/** Notes the passes `context`'s images may draw pools in. */
export const showPoolPasses = ({ context }: Pick<WebgpuPagesRuntime, 'context'>, passes: number) =>
  void shown.set(context, passes)
