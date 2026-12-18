// Page of the lit front layer's proof (`lit-layer-shadow.gpu.ts`): the grating over a receiver under the wide sun from above
// (`gratingScene`), the receiver a thin translucent one lit by the sampled lighting as the nearest translucent layer
// (`sampledLightsFrontLayer`, the sun left to the forward loop), then an opaque one, each held with the slats and without them.
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { keepTextures, type Made } from '../reflections/glassDump.ts'
import { gratingScene, shotOf, sunOf, thinReceiver, type Shot } from './frontLayerProof.ts'
import { DEPTH_FORMAT } from '../../../packages/sdk-browser/src/scene/targetFormats.ts'

/** The labels of the front layer's textures (`frontLayer.ts`) — its traced radiance's apart —, with the suffix a view's resources
 *  may carry. */
const FRONT = /^Trillion3D reflection front layer( traced)?( @t3d:\d+)?$/
const TRACED = /^Trillion3D reflection front layer traced( @t3d:\d+)?$/

export type Shots = Record<'lit' | 'litOpen' | 'opaque' | 'opaqueOpen', Shot> & {
  /** The bands the front's traced radiance of the lit layer's session held at its last make, a view tall each: the reflections',
   *  the sampled lighting's and, packed for the fragments that read it, the suns' shadow's (`growFrontBands`). */
  bands?: number
}

/** The sampled lighting lights the nearest translucent layer; the sun, which it does not sample, is the forward loop's. */
const LIT_LAYER = {
  sampledLights: true,
  sampledLightsFrontLayer: true,
  sampledLightsDirectional: false,
}

/** An opaque receiver of the thin one's colours. */
const opaqueReceiver = () =>
  G.standardSurface({ color: 0x606060, roughness: 0.8, side: G.DOUBLE_SIDE })

export const run = () =>
  runOnDevice<Shots>(async (device, events, result) => {
    const sun = sunOf(false)
    const lit = (open: boolean) =>
      shotOf(device, events, gratingScene(thinReceiver(), false, open), sun, LIT_LAYER)
    const opaque = (open: boolean) =>
      shotOf(
        device,
        events,
        gratingScene(opaqueReceiver(), false, open, 'exact-clusters'),
        sun,
        LIT_LAYER,
      )
    // The front layer's textures the lit layer's session made, kept while it draws: its last traced radiance's height over its depth's,
    // the view's height the layer is made at. None kept past it.
    let kept: Made[] | undefined = []
    keepTextures(
      device,
      (label) => FRONT.test(label),
      () => kept,
    )
    result.lit = await lit(false)
    const traced = kept.findLast(({ label }) => TRACED.test(label))?.texture
    const depth = kept.findLast(({ texture }) => texture.format === DEPTH_FORMAT)?.texture
    result.bands = traced && depth ? traced.height / depth.height : 0
    kept = undefined
    result.litOpen = await lit(true)
    result.opaque = await opaque(false)
    result.opaqueOpen = await opaque(true)
  })
