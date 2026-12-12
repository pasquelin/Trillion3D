// Page of the lit front layer's proof (`lit-layer-shadow.gpu.ts`): the grating over a receiver under the wide sun from above
// (`gratingScene`), the receiver a thin translucent one lit by the sampled lighting as the nearest translucent layer
// (`sampledLightsFrontLayer`, the sun left to the forward loop), then an opaque one, each held with the slats and without them.
import * as G from '../../../packages/sdk-browser/src/scene/host/graph/graph.fixture.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { gratingScene, shotOf, sunOf, thinReceiver, type Shot } from './frontLayerProof.ts'

export type Shots = Record<'lit' | 'litOpen' | 'opaque' | 'opaqueOpen', Shot>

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
    result.lit = await lit(false)
    result.litOpen = await lit(true)
    result.opaque = await opaque(false)
    result.opaqueOpen = await opaque(true)
  })
