// Page of the blended receiver's shadow proof (`blend-shadow.gpu.ts`): the real WebGPU engine on
// the generated penumbra scene (`penumbraScene.ts`), lit by its wide sun traced by rays and by
// nothing else, read back held — the receiver opaque, the same receiver blended, and the opaque
// one with the slats taken away; then, for the readings alone (`blendShadowReading.ts`), the opaque
// one with its mask not denoised and the blended one with no slats.
import { runOnDevice } from '../../kit/device/deviceProof.ts'
import { WIDE_SUN, penumbraScene, type Receiver } from './penumbraScene.ts'
import { shotOf, type Shot } from './frontLayerProof.ts'
import { pixelLuminance } from './shadowScene.ts'
import { followProjectionView, traceInputs } from './blendShadowOrigins.ts'
import { receiverAt } from './blendShadowReceiver.ts'
import {
  apartByLevel,
  aroundRead,
  followMapTables,
  levelsAt,
  tablesApart,
} from './blendShadowPages.ts'
import {
  DEPTHS,
  FRONT_NORMALS,
  FRONT_FLAGS,
  OPAQUE_LOBES,
  OPAQUE_WORDS,
  OPAQUE_LAYER,
  apartCount,
  depthsApart,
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
  /** Their depths, the opaque receiver's and the front layer's (`depthsApart`). */
  depths?: ReturnType<typeof depthsApart>
  /** Their traces' inputs, each open's: the noise's phase and pixel, and the map rays' origin (`traceInputs`). */
  /** Their receivers' fields, each pass's (`receiverAt`: `PagedShadowSurfaceInfo` as the projection sets it). */
  /** How the two opens' page tables and projection data part (`tablesApart`). */
  tables?: ReturnType<typeof tablesApart>
  /** At each pixel, each clipmap level's page under the ray origin and its table entry, each open's (`levelsAt`). */
  /** The parting entries by the level of the sun's clipmap that holds them (`apartByLevel`). */
  apartByLevel?: ReturnType<typeof apartByLevel>
  /** At each pixel, the pages around its ray origin at the level its trace reads, each open's (`aroundRead`). */
  around?: { opaque: ReturnType<typeof aroundRead>; front: ReturnType<typeof aroundRead> }[]
  levels?: { opaque: ReturnType<typeof levelsAt>; front: ReturnType<typeof levelsAt> }[]
  receivers?: { opaque: ReturnType<typeof receiverAt>; front: ReturnType<typeof receiverAt> }[]
  origins?: { opaque: ReturnType<typeof traceInputs>; front: ReturnType<typeof traceInputs> }[]
  /** The pixels the two undenoised masks part at with no screen ray (`shadowScreenRayLength` 0): the trace over the maps alone. */
  screenless?: number
}

/** The held image of the penumbra scene's `receiver` under its wide sun, the slats taken away where `open`
 *  (`shotOf`: every open the same image, the blended receiver traced as the opaque one), with `more`; an opaque receiver casts
 *  no shadow into the maps (`receiverCasts`). */
const shot = (
  device: GPUDevice,
  events: unknown[],
  receiver: Receiver,
  open: boolean,
  more: Partial<EngineContext> = {},
  kept?: () => Promise<void>,
) =>
  // The opaque receiver casts nothing into the maps, as the blended one never does: the two are shaded by the same casters. The floor
  // is unlit: seen under the blended receiver alone, a lit one would ask pages of the maps the opaque receiver's scene does not hold.
  shotOf(
    device,
    events,
    penumbraScene(receiver, { open, receiverCasts: false, floorLit: false }),
    WIDE_SUN,
    more,
    kept,
  )

export const run = () =>
  runOnDevice<Shots>(async (device, events, result) => {
    const normals = followNormals(device)
    const views = followProjectionView(device)
    const maps = followMapTables(device)
    let opaqueTables: Awaited<ReturnType<typeof maps.read>> | undefined
    let frontTables: Awaited<ReturnType<typeof maps.read>> | undefined
    let opaqueView: ReturnType<typeof views.take> | undefined
    let opaqueWords: Awaited<ReturnType<typeof normals.words>> | undefined
    let opaqueLobes: Awaited<ReturnType<typeof normals.words>> | undefined
    let frontFlags: Awaited<ReturnType<typeof normals.words>> | undefined
    let frontView: ReturnType<typeof views.take> | undefined
    const opaque = (result.opaque = await shot(device, events, 'opaque', false))
    const blend = (result.blend = await shot(device, events, 'blend', false))
    const open = (result.open = await shot(device, events, 'opaque', true))
    // The opaque receiver's trace as the projection stored it, its mask not denoised. And the blended
    // receiver's own lit plateau, with no slats.
    normals.follow()
    views.follow()
    maps.follow()
    let opaqueNormals: Awaited<ReturnType<typeof normals.read>>
    let opaqueDepths: Awaited<ReturnType<typeof normals.read>>
    const raw = await shot(device, events, 'opaque', false, { shadowDenoise: false }, async () => {
      opaqueNormals = await normals.read(OPAQUE_NORMALS, OPAQUE_LAYER)
      opaqueDepths = await normals.read(DEPTHS, 0)
      opaqueView = views.take()
      opaqueTables = await maps.read()
      opaqueWords = await normals.words(OPAQUE_WORDS, 0, 'surface words')
      opaqueLobes = await normals.words(OPAQUE_LOBES, 0, 'physical lobes')
    })
    const openBlend = await shot(device, events, 'blend', true)
    // The blended receiver's front mask undenoised, against the opaque one's (#1679), and the opaque
    // one's again from another open: the floor two opens of one scene part by.
    normals.follow()
    views.follow()
    maps.follow()
    let frontNormals: Awaited<ReturnType<typeof normals.read>>
    let frontDepths: Awaited<ReturnType<typeof normals.read>>
    const rawBlend = await shot(
      device,
      events,
      'blend',
      false,
      { shadowDenoise: false },
      async () => {
        frontNormals = await normals.read(FRONT_NORMALS, 0)
        frontDepths = await normals.read(DEPTHS, 1)
        frontView = views.take()
        frontTables = await maps.read()
        frontFlags = await normals.words(FRONT_FLAGS, 0, 'front layer flags')
      },
    )
    normals.stop()
    maps.stop()
    const rawAgain = await shot(device, events, 'opaque', false, { shadowDenoise: false })
    // The two undenoised masks again with no screen ray: where the opaque receiver's own depth, which the front layer's march does
    // not meet, would stop a ray.
    const screenless = { shadowDenoise: false, shadowScreenRayLength: 0 }
    const rawScreenless = await shot(device, events, 'opaque', false, screenless)
    const rawBlendScreenless = await shot(device, events, 'blend', false, screenless)
    const bytes = (taken: Shot) => Uint8Array.from(taken.pixels)
    result.blocks = difference(bytes(opaque), bytes(blend))
    result.readings = readings({
      ...{ opaque: bytes(opaque), blend: bytes(blend), open: bytes(open) },
      ...{ raw: bytes(raw), openBlend: bytes(openBlend), rawBlend: bytes(rawBlend) },
      rawAgain: bytes(rawAgain),
    })
    result.normals = normalsApart(result.readings.parted.at, opaqueNormals, frontNormals)
    result.depths = depthsApart(result.readings.parted.at, opaqueDepths, frontDepths)
    result.origins = result.depths.map(({ at, opaque: zo, front: zf }, k) => ({
      opaque: traceInputs(opaqueView!, at, zo, result.normals![k].opaque),
      front: traceInputs(frontView!, at, zf, result.normals![k].front),
    }))
    result.tables = tablesApart(opaqueTables!, frontTables!)
    result.levels = result.origins.map(({ opaque: o, front: f }) => ({
      opaque: levelsAt(opaqueTables!, opaqueView!, o.origin),
      front: levelsAt(frontTables!, frontView!, f.origin),
    }))
    result.apartByLevel = apartByLevel(opaqueTables!, frontTables!, opaqueView!)
    result.around = result.levels.map(({ opaque: o, front: f }) => ({
      opaque: aroundRead(opaqueTables!, opaqueView!, o[0]),
      front: aroundRead(frontTables!, frontView!, f[0]),
    }))
    result.receivers = result.readings.parted.at.map((at) => ({
      opaque: receiverAt(opaqueWords!, opaqueLobes, at),
      front: receiverAt(frontFlags!, undefined, at),
    }))
    result.screenless = apartCount(bytes(rawScreenless), bytes(rawBlendScreenless), pixelLuminance)
  })
