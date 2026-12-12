// Page of the lit front layer's proof (`lit-layer-shadow.gpu.ts`): the grating over a receiver under the wide sun from above
// (`gratingScene`), the receiver a thin translucent one lit by the sampled lighting as the nearest translucent layer
// (`sampledLightsFrontLayer`, the sun left to the forward loop), then an opaque one, each held with the slats and without them.
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { keepTextures, type Made } from '../reflections/glassDump.ts'

/** The label of the front's traced radiance (`frontLayer.ts`), with the suffix a view's resources may carry. */
const TRACED = /^Trillion3D reflection front layer traced( @t3d:\d+)?$/
import { gratingScene, shotOf, sunOf, thinReceiver, type Shot } from './frontLayerProof.ts'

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
    // The traced radiance each make of the lit layer's session made, its last one's height read.
    const traced: Made[] = []
    keepTextures(
      device,
      (label) => TRACED.test(label),
      () => traced,
    )
    result.lit = await lit(false)
    const side = Math.sqrt(result.lit.pixels.length / 4)
    result.bands = (traced.at(-1)?.texture.height ?? 0) / side
    traced.length = 0
    result.litOpen = await lit(true)
    result.opaque = await opaque(false)
    result.opaqueOpen = await opaque(true)
  })
