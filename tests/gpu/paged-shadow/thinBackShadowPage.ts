// Page of the thin layer's back proof (`thin-back-shadow.gpu.ts`): a thin translucent receiver lit from behind by the wide sun
// through a grating of slats under it (`gratingScene`), the camera above it — what it shows is the light it transmits, its
// back's —, held with the slats and without them.
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { gratingScene, shotOf, sunOf, thinReceiver, type Shot } from './frontLayerProof.ts'

export type Shots = Record<'slats' | 'open', Shot>

export const run = () =>
  runOnDevice<Shots>(async (device, events, result) => {
    const sun = sunOf(true)
    result.slats = await shotOf(device, events, gratingScene(thinReceiver(), true), sun)
    result.open = await shotOf(device, events, gratingScene(thinReceiver(), true, true), sun)
  })
