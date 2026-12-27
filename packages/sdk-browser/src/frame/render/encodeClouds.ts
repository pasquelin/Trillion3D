import { measureBeforeTranslucency } from '../../post/taa/frame.ts'
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { skyDrawn } from './skyRoots.ts'
import { WATER_LAID } from '../../lighting/deferred/worldAtWgsl.ts'
import { encodeOpaqueHaze, encodeSky } from './encodeAtmosphere.ts'
import { encodeHeightFog, fogLays } from './encodeHeightFog.ts'
import { encodeSeparateFog, finishSeparateFog, planSeparateFog } from './encodeFogSeparate.ts'
import { skyCode } from '../../modules/sky/engine.ts'
import { waterViewOf } from '../../modules/water/engine.ts'
import { laidOverWater } from '../../post/taa/frameState.ts'

/**
 * THE SKY, THE FOG AND THE HAZE OVER THE VIEW'S LIT IMAGE, then its clouds: the sky where no surface
 * was drawn, the fog, the haze marched on the surfaces, in the order of the image, and the clouds
 * over them (`../../modules/sky/clouds/encodeViewClouds.ts`); all but the sky held back for the thin
 * water where it is shaded over the image (`encodeAfterWater`), and the debug view of the cloud tracing
 * laid once the translucent surfaces are drawn (`encodeCloudDebugView`).
 */

/** Whether the fog, the haze and the clouds wait for the thin water: it is shaded over the image and the camera is not under
 *  it. The sky never waits: it is what the water covers and refracts. A camera under the water has them all laid before it, the water
 *  shaded over them. */
const holdsForWater = (rt: WebgpuPagesRuntime) => waterViewOf(rt).stage === 'after'

/** What the image lays over the lit image after the thin water, held until then (`encodeAfterWater`): by image, none once played. */
const afterWater = new WeakMap<
  WebgpuPagesRuntime,
  { lay: (water: boolean) => void; finish: () => void; fogs: boolean }
>()

/** Whether a fog, a haze or the loading mist waits for the thin water in this image, laid over it once it is shaded. */
export const waterFogWaits = (rt: WebgpuPagesRuntime) => !!afterWater.get(rt)?.fogs

/** The sky where no surface was drawn, the fog and the haze, in the order of the image. With no separate fog: the sky, the fog over the lit image and the sky, then the haze.
 *  In the fog's textures (`separate`) the atmosphere is one pass ahead of the fog: a dome drawn (no `airSky`) stands for the sky, none of the atmosphere's is drawn; else the textures come first and the
 *  sky is drawn over the image whole, the fog laid over it afterwards (`finishSeparateFog`). `water`: the thin water was shaded since the
 *  sky was drawn, which is not drawn again: it would cover the water where no surface lies behind it;
 *  `shaded`, whether that water was drawn, its programs compiled: else its surface is an earlier image's, which the textures leave. */
function layAtmosphere(
  rt: WebgpuPagesRuntime,
  encoder: GPUCommandEncoder,
  air: boolean,
  separate: ReturnType<typeof planSeparateFog>,
  airSky: boolean,
  water: boolean,
  shaded = water,
) {
  const sky = airSky && !water
  if (!separate) {
    if (sky) encodeSky(rt, encoder)
    encodeHeightFog(rt, encoder, air)
    if (air) encodeOpaqueHaze(rt, encoder)
    return
  }
  if (airSky) encodeSeparateFog(rt, encoder, shaded)
  if (sky) encodeSky(rt, encoder)
  if (air) encodeOpaqueHaze(rt, encoder)
  if (!airSky) encodeSeparateFog(rt, encoder, shaded)
}

/** The sky where no surface was drawn (`air`: the image shows an atmosphere), the fog over the lit image
 *  and the sky, the haze marched on the surfaces (`air` again), then the clouds over them. The temporal pass measures the
 *  lit image first (`measureBeforeTranslucency`), before any of them lies on it. Where the thin water is shaded over
 *  the image (`waterWanted`), the sky is laid and the clouds are traced here but the fog, the haze and the clouds' composition wait for
 *  the water, which is shaded over the lit image unfogged: they lie over its surface, told from the sky by its depth. */
export function encodeSkyAndClouds(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
  air: boolean,
) {
  if (rt.gpu.hdrView) measureBeforeTranslucency(rt, encoder, rt.gpu.hdrView)
  // The fog drawn into textures of its own is composed over the image with the sky and the haze in it where the sky pass drew a dome
  // (the scene has a sky material for this view), else before them (`lay`), so the share of the image its scattering takes holds them or
  // not, and is laid over the image once the clouds are in it (`finishSeparateFog`).
  const separate = planSeparateFog(rt, device, cam, air)
  // The sky pixels are the dome's where one was drawn: the atmosphere draws none of its own there.
  const airSky = air && !skyDrawn(rt)
  const water = holdsForWater(rt)
  // An image's held work never outlives it: one an earlier image left unplayed is dropped here.
  afterWater.delete(rt)
  const { none, water: shaded, overSky } = WATER_LAID
  rt.gpu.deferred?.setWaterLaid(!water ? none : airSky ? overSky : shaded)
  if (water) {
    if (airSky) encodeSky(rt, encoder)
    afterWater.set(rt, {
      lay: (drew) => layAtmosphere(rt, encoder, air, separate, airSky, true, drew),
      finish: () => finishSeparateFog(rt, encoder),
      fogs: fogLays(rt, air),
    })
  } else layAtmosphere(rt, encoder, air, separate, airSky, false)
  // The clouds are the sky's code's: none while it is absent.
  skyCode()?.encodeClouds(rt, device, encoder, cam, air, water)
  if (!water) finishSeparateFog(rt, encoder)
}

/** The composition of the clouds the image held back for `stage` (none where it held none), encoded now, once: for the water, over the
 *  image the water was shaded over, `water` the texture whose alpha marks the water's pixels, none where it drew none. */
function composeDeferredClouds(
  rt: WebgpuPagesRuntime,
  stage: 'water' | 'translucency',
  water?: GPUTextureView,
) {
  const view = rt.gpu.clouds
  const held = view?.deferred
  if (!view || !held || held.stage !== stage) return
  view.deferred = undefined
  if (held.stage === 'water') {
    held.compose(water)
    // A cloud's edge before the water would move with the bed, which the temporal pass takes where it was read.
    if (held.over) laidOverWater(rt)
  } else held.compose()
}

/** The debug view of the cloud tracing (`cloudDebugView`), laid over the lit image once the translucent surfaces are drawn: the
 *  composition the view held back, encoded now, once. Nothing where the view has no debug view. */
export function encodeCloudDebugView(rt: WebgpuPagesRuntime) {
  composeDeferredClouds(rt, 'translucency')
}

/** What the image held back for the water, in order after it: the fog, the haze, then the clouds' composition
 *  (`water` as `composeDeferredClouds` has it). Nothing where nothing was held, so the stage that finds the water done and the one
 *  that closes the image can both call it: it plays once. */
export function encodeAfterWater(rt: WebgpuPagesRuntime, water?: GPUTextureView) {
  const held = afterWater.get(rt)
  if (held) {
    afterWater.delete(rt)
    held.lay(!!water)
  }
  composeDeferredClouds(rt, 'water', water)
  held?.finish()
}
