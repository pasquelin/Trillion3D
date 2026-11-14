import {
  AIR_BINDING,
  AIR_FOG_BINDINGS,
  airBindEntries,
} from '../../../lighting/atmosphere/programs.ts'
import { cloudShadeResources, shadowMapResources } from '../../../lighting/atmosphere/bindings.ts'
import { cloudShadowStandIn } from '../../../lighting/atmosphere/cloudShadowStandIn.ts'
import { FRAME_FLOATS } from '../../../lighting/atmosphere/frame.ts'
import { fogReadBindEntries } from '../../../lighting/fog/read.ts'
import {
  cloudTraceExtraEntries,
  cloudTraceExtraHeld,
  cloudTraceKeyText,
} from '../clouds/traceExtraLayout.ts'
import {
  CLOUD_FACES_LAYOUT,
  CLOUD_TRACE_LAYOUT,
  cloudTraceEntries,
} from '../clouds/traceLayout.ts'
import { CLOUD_TRACE_AIR } from '../clouds/traceWgsl.ts'
import { capturedClouds, type CapturedClouds } from './captureClouds.ts'
import { sameHeld, type Held, type SkyLightInputs } from './captureInputs.ts'
import { FACE_LAYOUT, SKY_FACE_AIR, SKY_FACE_AIR_SHADOWED, skyViewCapture } from './faceWgsl.ts'
import { CUBE_FACES } from './layout.ts'
import type { SkyLightPipelines } from './pipelines.ts'
import type { SkyLightTargets } from './targets.ts'
import type { SkyMeshes } from './skyMeshes.ts'
import { backdropSampler } from '../backdrop/sampler.ts'

/** What the face passes keep from frame to frame: the groups, made again when the identities they
 *  were made of change. */
export interface FaceHolds {
  faceGroup?: { for: SkyLightTargets; group: GPUBindGroup }
  skyViewGroup?: GPUBindGroup
  skyHeld?: Held
  skyGroup?: GPUBindGroup
  shadowedHeld?: Held
  shadowedGroup?: GPUBindGroup
  fogHeld?: Held
  fogGroup?: GPUBindGroup
  /** The face block with the depth of each face of the sky meshes' cube beside it, for the fog laid at their distance. */
  depthGroups?: { for: [SkyLightTargets, SkyMeshes]; groups: GPUBindGroup[] }
  traceHeld?: Held
  /** The clouds' tracing's groups 0 and 1: one pair for the faces a frame traces at once. */
  trace?: { air: GPUBindGroup; cloud: GPUBindGroup }
  /** The clouds' tracing's group 2, where its key has one (`CloudTraceKey`): the sun's shadow maps
   *  and the sky light's harmonics. */
  extraGroup?: GPUBindGroup
  /** The sky module's backdrop's picture the faces draw as their sky, made again for another. */
  backdropGroup?: { for: GPUTextureView; group: GPUBindGroup }
}

/** The groups over the sky's air and the distant fog, made again when their resources change; none
 *  over the stand-in air of a scene with no atmosphere, whose sky is not drawn. The sky's march
 *  reads the clouds' shade of the image (`input.clouds.cloudShadow`), the stand-in where the scene
 *  has no clouds. */
function skyAndFogGroups(
  device: GPUDevice,
  { layouts, shape }: SkyLightPipelines,
  holds: FaceHolds,
  t: SkyLightTargets,
  input: SkyLightInputs,
) {
  const { fog } = input
  const air = input.atmosphere ? input.air : undefined
  const shade = input.clouds?.cloudShadow ?? cloudShadowStandIn(device)
  const shadeHeld = [shade.block, shade.maps[0], shade.maps[1], shade.ao]
  const skyKey = air && [
    air.buffer,
    air.transmittance,
    air.multiScatter,
    air.sampler,
    ...shadeHeld,
    t.blocks.skyFrame,
    t.skyViewView,
  ]
  const resources = air && {
    air: { buffer: air.buffer },
    transmittance: air.transmittance,
    multiScatter: air.multiScatter,
    sampler: air.sampler,
    frame: { buffer: t.blocks.skyFrame, size: FRAME_FLOATS * 4 },
    skyView: t.skyViewView,
    ...cloudShadeResources(shade),
  }
  if (air && resources && skyKey && !sameHeld(holds.skyHeld, skyKey)) {
    holds.skyHeld = skyKey
    holds.skyViewGroup = device.createBindGroup({
      layout: layouts.skyView,
      entries: airBindEntries(skyViewCapture(shape).bindings, shape, {
        ...resources,
        table: t.skyViewView,
      }),
    })
    holds.skyGroup = device.createBindGroup({
      layout: layouts.skyAir,
      entries: airBindEntries(SKY_FACE_AIR, shape, resources),
    })
  }
  const maps = input.part.quality.skyLightShadowFromOpaque ? air?.maps : undefined
  const shadowedKey = skyKey && maps && [...skyKey, ...Object.values(maps)]
  if (resources && maps && shadowedKey && !sameHeld(holds.shadowedHeld, shadowedKey)) {
    holds.shadowedHeld = shadowedKey
    holds.shadowedGroup = device.createBindGroup({
      layout: layouts.skyAirShadowed,
      entries: airBindEntries(SKY_FACE_AIR_SHADOWED, shape, {
        ...resources,
        ...shadowMapResources(maps),
      }),
    })
  }
  // The fog reads the light buffer alone, whichever air holds it: the stand-in of a scene with no atmosphere lays it over its sky meshes too.
  const fogAir = input.air
  if (fogAir && fog && !sameHeld(holds.fogHeld, [fogAir.buffer, fog])) {
    holds.fogHeld = [fogAir.buffer, fog]
    holds.fogGroup = device.createBindGroup({
      layout: layouts.fogAir,
      entries: [
        { binding: AIR_BINDING.air, resource: { buffer: fogAir.buffer } },
        ...fogReadBindEntries(AIR_FOG_BINDINGS, fog),
      ],
    })
  }
}

/** The clouds' tracing groups, one pair for the faces of a dispatch: the air and the frame's block,
 *  then the material, the trace block, the faces' block and every face's layer of the colour. */
function traceGroupsOf(
  device: GPUDevice,
  made: SkyLightPipelines,
  t: SkyLightTargets,
  { air, clouds, key }: CapturedClouds,
  fog: NonNullable<SkyLightInputs['fog']>,
) {
  const cloudTrace = made.cloudTrace(key)
  return {
    air: device.createBindGroup({
      layout: cloudTrace.air,
      entries: [
        ...airBindEntries(CLOUD_TRACE_AIR, made.shape, {
          air: { buffer: air.buffer },
          transmittance: air.transmittance,
          sampler: air.sampler,
          volumes: { buffer: air.volumes },
          frame: { buffer: t.blocks.frame, size: FRAME_FLOATS * 4 },
        }),
        ...fogReadBindEntries(AIR_FOG_BINDINGS, fog),
      ],
    }),
    cloud: device.createBindGroup({
      layout: cloudTrace.cloud,
      entries: cloudTraceEntries(clouds.material, {
        block: { buffer: t.blocks.trace, size: CLOUD_TRACE_LAYOUT.words * 4 },
        blueNoise: clouds.blueNoise,
        depthRange: t.cloudViews.depthRange,
        colour: t.cloudViews.colour,
        faces: { buffer: t.blocks.faces, size: CLOUD_FACES_LAYOUT.words * 4 },
      }),
    }),
  }
}

/** The groups of the face block and the depth of the sky meshes' cube, made again when either is. */
function depthGroupsFor(
  device: GPUDevice,
  { layouts }: SkyLightPipelines,
  holds: FaceHolds,
  t: SkyLightTargets,
  meshes: SkyMeshes | undefined,
) {
  if (!meshes?.depthBuffer) return
  const held = holds.depthGroups?.for
  if (held?.[0] === t && held[1] === meshes) return
  holds.depthGroups = {
    for: [t, meshes],
    groups: Array.from({ length: CUBE_FACES }, (_, face) =>
      device.createBindGroup({
        layout: layouts.faceDepth,
        entries: [
          { binding: 0, resource: { buffer: t.blocks.face, size: FACE_LAYOUT.words * 4 } },
          { binding: 1, resource: meshes.depthLayer(face)! },
        ],
      }),
    ),
  }
}

/** The face block and the groups over the air, the fog, the clouds and the backdrop's picture, for
 *  this frame's inputs. */
export function groupsFor(
  device: GPUDevice,
  made: SkyLightPipelines,
  holds: FaceHolds,
  t: SkyLightTargets,
  input: SkyLightInputs,
) {
  if (holds.faceGroup?.for !== t)
    holds.faceGroup = {
      for: t,
      group: device.createBindGroup({
        layout: made.layouts.face,
        entries: [{ binding: 0, resource: { buffer: t.blocks.face, size: FACE_LAYOUT.words * 4 } }],
      }),
    }
  skyAndFogGroups(device, made, holds, t, input)
  depthGroupsFor(device, made, holds, t, input.skyMeshes)
  const picture = input.backdrop?.view
  // None handed: the group of the last picture let go with it.
  if (!picture) holds.backdropGroup = undefined
  else if (holds.backdropGroup?.for !== picture)
    holds.backdropGroup = {
      for: picture,
      group: device.createBindGroup({
        layout: made.layouts.picture,
        entries: [
          { binding: 0, resource: picture },
          { binding: 1, resource: backdropSampler(device) },
        ],
      }),
    }
  const traced = capturedClouds(input)
  if (!traced || !input.fog) return
  const { air, clouds, key } = traced
  const extra = { maps: air.maps, skyLight: clouds.skyLight, cloudShadow: clouds.cloudShadow }
  const traceKey = [
    ...[t, cloudTraceKeyText(key), air.buffer, air.transmittance, air.sampler, air.volumes],
    ...[input.fog, clouds.material, clouds.blueNoise],
    ...cloudTraceExtraHeld(extra),
  ]
  if (sameHeld(holds.traceHeld, traceKey)) return
  holds.traceHeld = traceKey
  holds.trace = traceGroupsOf(device, made, t, traced, input.fog)
  const { extra: layout } = made.cloudTrace(key)
  holds.extraGroup = layout
    ? device.createBindGroup({ layout, entries: cloudTraceExtraEntries(key, extra) })
    : undefined
}
