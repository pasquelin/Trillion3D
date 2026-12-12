// Page of the blended receiver's shadow proof (`blend-shadow.gpu.ts`): the real WebGPU engine on
// the generated penumbra scene (`penumbraScene.ts`), lit by its wide sun traced by rays and by
// nothing else, read back held — the receiver opaque, the same receiver blended, and the opaque
// one with the slats taken away; then, for the readings alone (`blendShadowReading.ts`), the opaque
// one with its mask not denoised and the blended one with no slats.
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { WIDE_SUN, penumbraScene, type Receiver } from './penumbraScene.ts'
import { shotOf, type Shot } from './frontLayerProof.ts'
import {
  FRONT_NORMALS,
  OPAQUE_LAYER,
  OPAQUE_NORMALS,
  followNormals,
  normalsApart,
} from './blendShadowNormals.ts'
import { difference, readings, type Difference, type Readings } from './blendShadowReading.ts'
import type { EngineContext } from '../../../packages/sdk-browser/src/session/engine/types.ts'

export type Shots = Record<'opaque' | 'blend' | 'open', Shot> & {
  blocks?: Difference
  readings?: Readings
  /** The opaque and the front layer's normals where the undenoised front mask parts from the opaque one (`normalsApart`). */
  normals?: ReturnType<typeof normalsApart>
}

/** The held image of the penumbra scene's `receiver` under its wide sun, the slats taken away where `open`
 *  (`shotOf`: every open the same image, the blended receiver traced as the opaque one), with `more`. */
const shot = (
  device: GPUDevice,
  events: unknown[],
  receiver: Receiver,
  open: boolean,
  more: Partial<EngineContext> = {},
  kept?: () => Promise<void>,
) => shotOf(device, events, penumbraScene(receiver, { open }), WIDE_SUN, more, kept)

export const run = () =>
  runOnDevice<Shots>(async (device, events, result) => {
    const normals = followNormals(device)
    const opaque = (result.opaque = await shot(device, events, 'opaque', false))
    const blend = (result.blend = await shot(device, events, 'blend', false))
    const open = (result.open = await shot(device, events, 'opaque', true))
    // The opaque receiver's trace as the projection stored it, its mask not denoised. And the blended
    // receiver's own lit plateau, with no slats.
    normals.follow()
    let opaqueNormals: Awaited<ReturnType<typeof normals.read>>
    const raw = await shot(device, events, 'opaque', false, { shadowDenoise: false }, async () => {
      opaqueNormals = await normals.read(OPAQUE_NORMALS, OPAQUE_LAYER)
    })
    const openBlend = await shot(device, events, 'blend', true)
    // The blended receiver's front mask undenoised, against the opaque one's (#1679), and the opaque
    // one's again from another open: the floor two opens of one scene part by.
    normals.follow()
    let frontNormals: Awaited<ReturnType<typeof normals.read>>
    const rawBlend = await shot(
      device,
      events,
      'blend',
      false,
      { shadowDenoise: false },
      async () => {
        frontNormals = await normals.read(FRONT_NORMALS, 0)
      },
    )
    const rawAgain = await shot(device, events, 'opaque', false, { shadowDenoise: false })
    const bytes = (taken: Shot) => Uint8Array.from(taken.pixels)
    result.blocks = difference(bytes(opaque), bytes(blend))
    result.readings = readings({
      ...{ opaque: bytes(opaque), blend: bytes(blend), open: bytes(open) },
      ...{ raw: bytes(raw), openBlend: bytes(openBlend), rawBlend: bytes(rawBlend) },
      rawAgain: bytes(rawAgain),
    })
    result.normals = normalsApart(result.readings.parted.at, opaqueNormals, frontNormals)
  })
