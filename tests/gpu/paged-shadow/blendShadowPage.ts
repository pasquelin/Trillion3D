// Page of the blended receiver's shadow proof (`blend-shadow.gpu.ts`): the real WebGPU engine on
// the generated penumbra scene (`penumbraScene.ts`), lit by its wide sun traced by rays and by
// nothing else, read back held — the receiver opaque, the same receiver blended, and the opaque
// one with the slats taken away; then, for the readings alone (`blendShadowReading.ts`), the opaque
// one with its mask not denoised and the blended one with no slats.
import { createSceneLightStore } from '../../../packages/sdk-core/src/scene/light/store.ts'
import { engine, release } from '../../kit/device/sharedSceneProof.ts'
import { untilHeld } from '../../kit/device/sceneImageProof.ts'
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { SHADOW_PAGES_LIGHT } from './shadowScene.ts'
import { PAGED_SHADOW_UNFILTERED_RAYS } from '../../../packages/sdk-core/src/contracts/shadowMapOptions.ts'
import { WIDE_SUN, penumbraCamera, penumbraScene, type Receiver } from './penumbraScene.ts'
import { difference, readings, type Difference, type Readings } from './blendShadowReading.ts'
import type { EngineContext } from '../../../packages/sdk-browser/src/session/engine/types.ts'

type Shot = { held: boolean; pixels: number[] }

export type Shots = Record<'opaque' | 'blend' | 'open', Shot> & {
  blocks?: Difference
  readings?: Readings
}

async function shot(
  device: GPUDevice,
  events: unknown[],
  receiver: Receiver,
  open: boolean,
  more: Partial<EngineContext> = {},
) {
  const prepared = penumbraScene(receiver, { open })
  const sceneLights = createSceneLightStore()
  sceneLights.add(WIDE_SUN)
  // The blended receiver is traced as the opaque one (the project switch `shadowTranslucentQuality`).
  const { backend, canvas } = engine(prepared, device, (e) => events.push(e), {
    sceneLights,
    pixelError: 1,
    shadowTranslucentQuality: 1,
    // The sun traces its disk, as many rays as a blended fragment takes: a sun of no ray (the
    // default) reads its map through a filter of a few texels, whose shadow has no penumbra.
    shadowRayCountDirectional: PAGED_SHADOW_UNFILTERED_RAYS,
    // No bounced light on either receiver: the opaque one's probes and the blended one's volume
    // are two estimators of it, which this proof does not compare. The sun is a lamp, so the
    // probes are rigged (`bounceHasLight`) and light the opaque receiver's shade, where the
    // blended one, its volume off, takes none. One exposure for the three images: an automatic
    // one brightens the shaded image (`SHADOW_PAGES_LIGHT`).
    translucentBounce: false,
    // Every image on one phase of the noise, and no history but the shadow's own path: two opens of one scene draw the same image,
    // whatever number of images each drew before it rested (wall-clock readbacks decide it). The temporal antialiasing, the
    // occlusion and the reflections integrate over those images: off, nothing of the image depends on how many there were.
    freezeTemporalSequences: true,
    temporalAntialiasing: false,
    ambientOcclusionIntensity: 0,
    reflectionQuality: 'off',
    ...SHADOW_PAGES_LIGHT,
    ...more,
  })
  try {
    await backend.prepare()
    const { settled: held, rendered } = await untilHeld(backend, penumbraCamera())
    return { held: held !== null, pixels: held ?? rendered ?? [] }
  } finally {
    release(backend, canvas, prepared)
  }
}

export const run = () =>
  runOnDevice<Shots>(async (device, events, result) => {
    const opaque = (result.opaque = await shot(device, events, 'opaque', false))
    const blend = (result.blend = await shot(device, events, 'blend', false))
    const open = (result.open = await shot(device, events, 'opaque', true))
    // The opaque receiver's trace as the projection stored it, its mask not denoised. And the blended
    // receiver's own lit plateau, with no slats.
    const raw = await shot(device, events, 'opaque', false, { shadowDenoise: false })
    const openBlend = await shot(device, events, 'blend', true)
    // The blended receiver's front mask undenoised, against the opaque one's (#1679), and the opaque
    // one's again from another open: the floor two opens of one scene part by.
    const rawBlend = await shot(device, events, 'blend', false, { shadowDenoise: false })
    const rawAgain = await shot(device, events, 'opaque', false, { shadowDenoise: false })
    const bytes = (taken: Shot) => Uint8Array.from(taken.pixels)
    result.blocks = difference(bytes(opaque), bytes(blend))
    result.readings = readings({
      ...{ opaque: bytes(opaque), blend: bytes(blend), open: bytes(open) },
      ...{ raw: bytes(raw), openBlend: bytes(openBlend), rawBlend: bytes(rawBlend) },
      rawAgain: bytes(rawAgain),
    })
  })
