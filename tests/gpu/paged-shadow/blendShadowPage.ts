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
  FRONT_DEPTHS,
  FRONT_NORMALS,
  FRONT_FLAGS,
  OPAQUE_LOBES,
  OPAQUE_WORDS,
  OPAQUE_DEPTHS,
  OPAQUE_LAYER,
  apartCount,
  depthsApart,
  OPAQUE_NORMALS,
  followNormals,
  normalsApart,
} from './blendShadowNormals.ts'
import { difference, readings, type Difference, type Readings } from './blendShadowReading.ts'
import type { EngineContext } from '../../../packages/sdk-browser/src/session/engine/types.ts'

/** One reading `F` makes, in the opaque receiver's open and in the blended one's. */
type Pair<F extends (...args: never[]) => unknown> = { opaque: ReturnType<F>; front: ReturnType<F> }

export type Shots = Record<'opaque' | 'blend' | 'open', Shot> & {
  blocks?: Difference
  readings?: Readings
  /** The opaque and the front layer's normals where the undenoised front mask parts from the opaque one (`normalsApart`). */
  normals?: ReturnType<typeof normalsApart>
  /** Their depths, the opaque receiver's and the front layer's (`depthsApart`). */
  depths?: ReturnType<typeof depthsApart>
  /** Their traces' inputs, each open's: the noise's phase, and the map rays' origin (`traceInputs`). */
  origins?: Pair<typeof traceInputs>[]
  /** Their receivers' fields, each pass's (`receiverAt`: `PagedShadowSurfaceInfo` as the projection sets it). */
  receivers?: Pair<typeof receiverAt>[]
  /** How the two opens' page tables and projection data part (`tablesApart`). */
  tables?: ReturnType<typeof tablesApart>
  /** At each pixel, each clipmap level's page under the ray origin and its table entry, each open's (`levelsAt`). */
  levels?: Pair<typeof levelsAt>[]
  /** The parting entries by the level of the sun's clipmap that holds them (`apartByLevel`). */
  apartByLevel?: ReturnType<typeof apartByLevel>
  /** At each pixel, the pages around its ray origin at the level its trace reads, each open's (`aroundRead`). */
  around?: Pair<typeof aroundRead>[]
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
    const follow = () => [normals, views, maps].forEach((followed) => followed.follow())
    // What an undenoised shot's trace read, once its image is held: the receiver's normals and depths, the view, the maps' tables,
    // and the receiver's flags (with the opaque surfaces' lobes).
    const trace = async (
      [normalsOf, normalLayer]: [typeof OPAQUE_NORMALS, number],
      [depthOf, depthName]: [typeof OPAQUE_DEPTHS, string],
      [flagsOf, flagsName]: [typeof OPAQUE_WORDS, string],
      lobes: boolean,
    ) => {
      const view = views.take()
      const [n, depths, tables, flags, lobesRead] = await Promise.all([
        normals.read(normalsOf, normalLayer),
        normals.depth(depthOf, depthName),
        maps.read(),
        normals.words(flagsOf, 0, flagsName),
        lobes ? normals.words(OPAQUE_LOBES, 0, 'physical lobes') : undefined,
      ])
      return { normals: n, depths, view, tables, flags, lobes: lobesRead }
    }
    let opaqueTrace: Awaited<ReturnType<typeof trace>> | undefined
    let frontTrace: Awaited<ReturnType<typeof trace>> | undefined
    const opaque = (result.opaque = await shot(device, events, 'opaque', false))
    const blend = (result.blend = await shot(device, events, 'blend', false))
    const open = (result.open = await shot(device, events, 'opaque', true))
    // The opaque receiver's trace as the projection stored it, its mask not denoised. And the blended
    // receiver's own lit plateau, with no slats.
    follow()
    const raw = await shot(device, events, 'opaque', false, { shadowDenoise: false }, async () => {
      opaqueTrace = await trace(
        [OPAQUE_NORMALS, OPAQUE_LAYER],
        [OPAQUE_DEPTHS, 'opaque depth'],
        [OPAQUE_WORDS, 'surface words'],
        true,
      )
    })
    const openBlend = await shot(device, events, 'blend', true)
    // The blended receiver's front mask undenoised, against the opaque one's (#1679), and the opaque
    // one's again from another open: the floor two opens of one scene part by.
    follow()
    const rawBlend = await shot(
      device,
      events,
      'blend',
      false,
      { shadowDenoise: false },
      async () => {
        frontTrace = await trace(
          [FRONT_NORMALS, 0],
          [FRONT_DEPTHS, 'front layer depth'],
          [FRONT_FLAGS, 'front layer flags'],
          false,
        )
      },
    )
    ;[normals, views, maps].forEach((followed) => followed.stop())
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
    if (!opaqueTrace || !frontTrace)
      throw new Error('blendShadowPage: an undenoised shot was never held')
    const [o, f] = [opaqueTrace, frontTrace]
    const parted = result.readings.parted.at
    const normalsAt = (result.normals = normalsApart(parted, o.normals, f.normals))
    result.depths = depthsApart(parted, o.depths, f.depths)
    const origins = (result.origins = result.depths.map(({ at, opaque: zo, front: zf }, k) => ({
      opaque: traceInputs(o.view, at, zo, normalsAt[k].opaque),
      front: traceInputs(f.view, at, zf, normalsAt[k].front),
    })))
    result.tables = tablesApart(o.tables, f.tables)
    const levels = (result.levels = origins.map((at) => ({
      opaque: levelsAt(o.tables, o.view, at.opaque.origin),
      front: levelsAt(f.tables, f.view, at.front.origin),
    })))
    result.apartByLevel = apartByLevel(o.tables, f.tables, o.view)
    result.around = levels.map((at, k) => ({
      opaque: aroundRead(o.tables, o.view, origins[k].opaque.origin, at.opaque[0]),
      front: aroundRead(f.tables, f.view, origins[k].front.origin, at.front[0]),
    }))
    result.receivers = parted.map((at) => ({
      opaque: receiverAt(o.flags, o.lobes, at),
      front: receiverAt(f.flags, undefined, at),
    }))
    result.screenless = apartCount(bytes(rawScreenless), bytes(rawBlendScreenless), pixelLuminance)
  })
