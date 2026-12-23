// WHAT THE TRANSPARENTS OF AN IMAGE BIND AND WHERE THEIR LAYERS GO ON (`encodeBlend.ts`): the groups their draws bind
// over the lights, the layers the sun's page marking reads ahead of the lights, and the one composition of the layers
// onto the lit image.
import { drawsFrontBeforeSampledMarking } from '../../modules/sampledLights/engine.ts'
import { cpuNow, msSince } from '../../diagnostic/time/stopwatch.ts'
import { encodePoint } from '../slots/run.ts'
import { encodeFrontPass } from '../../blend/frontPass.ts'
import { onlyWaterUnseen } from '../../modules/water/engine.ts'
import { shadowsCode } from '../../modules/shadows/engine.ts'
import { composeLateOnto, composeTranslucency } from '../../blend/translucencyCompose.ts'
import { effectsShown } from '../../modules/effects/engine.ts'
import { keepsLitImage } from '../../lighting/reflections/frame.ts'
import { blendLightResources } from '../../blend/lighting.ts'
import { directLightResources } from '../prepare/contractLight.ts'
import { voidStaleBlendGroups } from '../../blend/identity.ts'
import type { WebgpuPagesRuntime } from '../backend/runtime.ts'
import { frameRecord } from '../frameRecord.ts'

/** The material records the item records name, and the groups over the lights of `contract`, a real
 *  resource voiding a placeholder's group: what a draw of the transparents binds, the blend view
 *  (`writeBlendView`) apart, which the queue writes before the image's commands run. `sky`: the sky surfaces' (`bindSkySurfaces`). */
export function bindBlendGroups(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  contract: ReturnType<typeof directLightResources>,
  sky = false,
) {
  // The material records the item records named go up before a group names their texture.
  rt.vis.materialTable.viewFor(device)
  voidStaleBlendGroups(rt, blendLightResources(rt, contract, sky))
}

/**
 * What the sun's page marking reads of the transparents (`encodePagedShadowFrame`), drawn before the image's
 * lights, on the groups `bindBlend` makes again over the lights once they are made:
 *  - the thin water's depth (its pass slot's row, at the `markedLayers` point), where the
 *    scene has water drawn (`drawsWaterBeforeMarking`): the marking marks the sun's pages at the
 *    water's surface;
 *  - the transparents' front pass (`encodeFrontPass`), where the translucent surfaces' shadow is traced
 *    and the image before left the marking no front layer to read (`drawsFrontBeforeMarking`): the
 *    marking reads this image's own, and the pass is not drawn again after the lights.
 * `prepared`: the transparents were prepared (`prepareBlend`). Nothing where no sun's pages are marked, no front
 * pass where the transparents are all a water out of view (`onlyWaterUnseen`): it would cover no pixel.
 */
export function encodeMarkedLayers(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  prepared: boolean,
) {
  if (!prepared) return
  // The shadows' code draws them for its marking: none while it is absent, where no page is marked.
  const shadows = shadowsCode()
  const water = !!shadows?.drawsWaterBeforeMarking(rt),
    front =
      (!!shadows?.drawsFrontBeforeMarking(rt) || drawsFrontBeforeSampledMarking(rt)) &&
      !onlyWaterUnseen(rt)
  if (!water && !front) return
  const cpuStart = cpuNow()
  // Resolved here, ahead of the lights: what is held is the image before's.
  const contract = directLightResources(rt)
  bindBlendGroups(rt, device, contract)
  rt.timing.transparentPrepareMs += msSince(cpuStart)
  if (water) encodePoint(rt, 'markedLayers', device, encoder, rt.run.gate.cam)
  if (front) encodeFrontPass(rt, device, encoder)
}

/**
 * The one place the image's layers are composed onto the lit image: the translucency target drawn lies
 * over every view of `onto` (`composeTranslucency`) — but over the one the depth of field's recombine
 * composed them into, the last, and over the lit image the reflections keep only where they keep it
 * (`keepsLitImage`). Called for the layers of the pass before the depth of field (`encodeBlend`), and
 * for the others where the image composes them (`drawOverLit` where it shows no effects,
 * `encodeImageChain` else). The layers of the pass after the motion blur go on at once where the
 * image shows no effect (`effectsShown`), else after the motion blur (`encodeResolvedEffects`).
 */
function composeLayers(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  onto: readonly GPUTextureView[],
) {
  const fused = rt.gpu.translucency?.phase === 'fused'
  composeTranslucency(rt, device, encoder, onto, fused ? Number(keepsLitImage(rt)) : onto.length)
  if (!effectsShown(rt)) composeLateOnto(rt, device, encoder, onto)
}

/** The views `composeOnto` composes onto, refilled each image: `composeLayers` copies them out. */
const ontoOne: GPUTextureView[] = frameRecord([]),
  ontoTwo: GPUTextureView[] = frameRecord([])

/** `composeLayers` onto `first` alone, or onto `first` then `second`. */
export function composeOnto(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  first: GPUTextureView,
  second?: GPUTextureView,
) {
  const onto = second ? ontoTwo : ontoOne
  onto[0] = first
  if (second) onto[1] = second
  composeLayers(rt, device, encoder, onto)
}
