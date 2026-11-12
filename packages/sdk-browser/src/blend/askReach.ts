import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { activeResponsive } from '../frame/prepare/responsiveTarget.ts'
import { holdoutPassOn } from '../frame/prepare/alphaHoldout.ts'
import { pickKeyOf } from '../frame/prepare/contractLight.ts'
import { compiledOrSwapped, track } from '../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../diagnostic/why/names.ts'
import { askHoldoutPasses } from './holdoutPasses.ts'
import { drawnBlendItems } from './drawnItems.ts'

/** What a frame asks the programs to reach: one object, refilled each entry. */
const reached = {
  responsive: false,
  refracts: false,
  chromatic: false,
  filtered: false,
  holdout: false,
}

/** At a frame's entry: widens what the blend programs have to draw without compiling by what the
 *  frame needs (`reach.ts`) — the responsiveness pass, the refracting and chromatic layers, the
 *  display layers, the holdout and its passes —; what that adds is compiled with the frames waiting
 *  for it (`pipelinesCompiling`), so the draw finds it made. The program that lights the layers with
 *  these lights — a shadow-casting or rectangle light that appears, a lobe —, on the key they are
 *  drawn with (`litBlendPipelines`), is swapped in
 *  (`litSwapped`, `compiledOrSwapped`): held for before the session's first image alone, started
 *  after it, no frame held, the layers drawn meanwhile with the program they were drawn with
 *  (`lit`), lit without the code the new light needs, and the view drawn again once it lands. A
 *  program the device refuses is said once (`onFailure`) and wakes nothing; its stand-in follows.
 *  With every item retired by a class move (`drawnBlendItems`), nothing draws: no scope is widened,
 *  nothing swapped in and no frame held, as in a session that never held a blend; the program of the
 *  lights is started alone (`litAwaited`, unheld), for the move back to find it made. */
export function askBlendReach(rt: WebgpuPagesRuntime) {
  const { vis, blendState } = rt,
    device = rt.gpu.device
  if (!vis.blendPipelines || !blendState.blendGpu.length || !device) return
  const drawn = drawnBlendItems(blendState) > 0
  if (drawn) {
    reached.responsive = !!activeResponsive(rt)
    reached.refracts = blendState.refracts
    reached.chromatic = blendState.chromatic
    reached.filtered = blendState.filtersDisplay
    reached.holdout = holdoutPassOn(rt)
    vis.blendPipelines.reach(reached)
    if (reached.holdout) askHoldoutPasses(device)
  }
  // The key the layers are drawn with, the opaque resolve's, read pure (`pickKeyOf`): it keeps the code of a capture made, a cubemap
  // set or a channel the roots are in, which the translucent programs' own key leaves out. Unlit images draw with every code path.
  const key = pickKeyOf(rt),
    { lobed } = blendState
  if (drawn)
    compiledOrSwapped(
      device,
      vis.blendPipelines.litSwapped(key, lobed),
      rt.run.gate,
      CAUSE.blendPipelines,
    )
  else track(device, vis.blendPipelines.litAwaited(key, lobed), false, 'blend lit program')
}
