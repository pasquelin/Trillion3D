import type { WebgpuPagesRuntime } from '../frame/backend/runtime.ts'
import { shadowsArrived } from '../frame/backend/state/lights.ts'
import { shadowsOn } from './shadows/pagedShadow/frame/pagedShadowGates.ts'
import { blueNoisePending } from '../gpu/noise/blueNoiseTextures.ts'

/**
 * WHETHER THE INPUTS THE LIGHT IS MADE OF ARE READY: the shadows arrived, the coarse level of the
 * textures the imprints read in, and the blue noise's file in its texture (`blueNoisePending`), whose
 * stand-in the images before it read. The one rule of what accumulates light — the
 * surface atlas's lighting and radiosity (`surfaceAtlas/lighting/frame.ts`), the view probes' history (`bounce/viewProbes/historyReady.ts`) —:
 * nothing enters a history before them, so that none keeps a residue of the instant they came, and the settling counts from their arrival. The scene's objects are among them:
 * one whose material class still compiles is drawn out of the image, and no history is made of an image that lacks it.
 */
export function lightInputsReady(
  rt: Pick<WebgpuPagesRuntime, 'lights' | 'vis' | 'run' | 'context' | 'gpu'>,
) {
  const { store, pagedShadow } = rt.lights
  // A scene that holds a shadowed light but whose shadow maps are not yet made has its shadows still to come: `shadowsArrived` answers
  // "arrived" for lack of maps, and the light would begin without them. Arrived, not settled: moving casters redraw every image, and a
  // light waiting for them would never begin, its noise held at the first phase (`noiseFrame`).
  // Maps come only if the shadows run (`shadowsOn`) and the pool was not refused (`lights.pagedShadowRefusal`): with them cut or refused, none will exist and the light does not wait for them.
  const mapsToCome =
    store.shadowedSuns + store.shadowedLocals > 0 &&
    !store.unlit &&
    !pagedShadow &&
    shadowsOn(rt) &&
    !rt.lights.pagedShadowRefusal
  return (
    !mapsToCome &&
    shadowsArrived(rt.lights) &&
    // The coarse level of the textures the imprints read, never the finer tiles the view asks for as it moves: a moving camera over a streamed world has some pending all the time.
    !rt.vis.textures?.counters.pendingCoarse &&
    !rt.run.textureConverging &&
    !blueNoisePending(rt.gpu.device)
  )
}
