/**
 * THE SAMPLED LIGHTING'S CODE, the `sampledLights` family (`session/host/families.ts`): its passes,
 * encoded at its five points where the renderer called them before they moved, the light it left
 * the lit pass (its row's `fills`), the debug views' readbacks once the image is submitted, and
 * what the module's stop, or a view parked or let go, gives back, as the pass slots call them once
 * the family arrived (`frame/slots/run.ts`); and, lent
 * to the owners that call it inside their own passes as it loads (`lendSampledLights`), the
 * translucent light volume's own cells and the hair strands' draws.
 */
import type { EngineCamera } from '../../camera/engineCamera.ts'
import type { PassSlotCode } from '../../frame/slots/passSlot.ts'
import { heldDirectLightResources } from '../../frame/prepare/contractLight.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import { directTiles } from '../../frame/render/directTiles.ts'
import { cloudShadowOf } from '../../frame/render/encodeCloudShadow.ts'
import { imageFogMedium } from '../../frame/render/encodeFogVolume.ts'
import { fogSettingsOf } from '../../frame/render/fogSettings.ts'
import { preExposureOf } from '../../post/exposure/pre.ts'
import { cloudShadowStandIn } from '../../lighting/atmosphere/cloudShadowStandIn.ts'
import { encodeSampledDebug, sampledDebugSubmitted } from './debug/frame.ts'
import {
  encodeLightPower,
  encodeSampledFront,
  encodeSampledLights,
  encodeSampledSamples,
} from './frame.ts'
import { encodeSampledHair, sampledHairReady } from './hairFrame.ts'
import { findRecord, releaseSampledLightsView } from './release.ts'
import { lendSampledLights, letGoEarlySamples } from './sampledOutputs.ts'
import { releaseSampledLights } from './stop.ts'
import {
  encodeSampledVolume,
  sampleTranslucencyCells,
  volumeFrameInputsOf,
} from './volumeFrame.ts'

/** The fog's volume of the image sampled before the fog is built (`encodeSampledVolume`), over the
 *  medium the image's pre-light step resolved (`imageFogMedium`) and what the frame gives it of the
 *  modules it does not own: the light grid's columns and rows, the pre-exposure, the clouds' shade
 *  and the fog's softening of the lamps. */
function encodeVolume(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  cam: EngineCamera,
) {
  const volumeCells = directTiles()
  const inputs = volumeFrameInputsOf(rt)
  inputs.lightCells[0] = volumeCells[1]!
  inputs.lightCells[1] = volumeCells[2]!
  inputs.preExposure = preExposureOf(rt).now
  inputs.cloudShadow = cloudShadowOf(rt) ?? cloudShadowStandIn(device)
  inputs.lampSoftening = fogSettingsOf(rt).volumetricFogLampSoftening
  encodeSampledVolume(rt, device, encoder, cam, imageFogMedium())
}

export const passSlot: PassSlotCode = {
  // At `beforeMarking` and `litPass`, the lit image's resources as the frame resolved them just
  // before the point (`heldDirectLightResources`).
  encode(rt, point, { device, encoder, cam }) {
    if (point === 'lightingHead') encodeLightPower(rt, encoder, cam.eye, preExposureOf(rt))
    else if (point === 'beforeMarking')
      encodeSampledSamples(rt, encoder, heldDirectLightResources())
    else if (point === 'beforeFog') encodeVolume(rt, device, encoder, cam)
    else if (point === 'litPass') {
      // The surfaces, then the nearest translucent layer the transparents' front pass wrote, lit by
      // the same lighting with its own histories.
      const direct = heldDirectLightResources()
      encodeSampledLights(rt, encoder, direct)
      encodeSampledFront(rt, encoder, direct)
      // Both layers read what their samples phase left before the shadow maps: let go now.
      letGoEarlySamples(rt)
    } else encodeSampledDebug(rt, device, encoder, cam)
  },
  // The light its surfaces' kit last left the view (`SampledView.light`): none where the view is not
  // lit, or holds no record of it — after the module's stop, among others.
  resources(rt, into, lit) {
    const record = lit && rt.gpu.device ? findRecord(rt.gpu, rt.gpu.device) : undefined
    into.sampledLight = record?.light
  },
  submitted: sampledDebugSubmitted,
  release: releaseSampledLights,
  releaseView: releaseSampledLightsView,
}

lendSampledLights({
  translucencyCells: sampleTranslucencyCells,
  hairReady: sampledHairReady,
  encodeHair: encodeSampledHair,
})
