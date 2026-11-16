/**
 * THE PER-LIGHT PATH'S PIPELINE (`perLightPass.ts`), made for a pool layout at the first light that asks: the
 * projection's compute pipeline (`perLightProjectionWgsl.ts`) with its group layout. It is the projection's own
 * (`projectionPipelines.ts`): its view and tables group, its shared bindings.
 */
import {
  computeStorageTextureEntry,
  computeUniformEntry,
} from '../../../../gpu/core/computeBindings.ts'
import {
  preparedComputePipeline,
  type PreparedPipeline,
} from '../../../../lighting/deferred/fullscreen.ts'
import { PER_LIGHT_MASK_FORMAT } from '../../../../lighting/shadows/vsm/projection/maskFormat.ts'
import { VSM_PER_LIGHT_ENTRY, vsmPerLightProjectionWgsl } from './perLightProjectionWgsl.ts'
import { PER_LIGHT_RECORD_BINDING_BYTES } from '../../../../lighting/shadows/vsm/projection/perLightRecord.ts'
import { VSM_PROJECTION_PASS } from '../../../../diagnostic/time/stage/passLabels.ts'
import { hairShadowEntry, sharedEntries, type Pipelines } from './projectionPipelines.ts'
import { VSM_PROJECTION_BINDING } from './projectionWgsl.ts'

/** The per-light path's pipeline for one pool layout. */
export interface PerLightPipelines {
  /** The projection's group layout (group 1, beside the tables') and its pipeline. */
  projectionLayout: GPUBindGroupLayout
  projection: PreparedPipeline<GPUComputePipeline>
}

/** The per-light pipeline of `p`, made at its first ask. */
export function perLightPipelinesOf(p: Pipelines, hair = false): PerLightPipelines {
  const held = hair ? p.perLightHair : p.perLight
  if (held) return held
  const { device } = p
  const projectionLayout = device.createBindGroupLayout({
    label: hair ? 'vsm.projection.perLight.hair' : 'vsm.projection.perLight',
    entries: [
      ...sharedEntries(),
      computeStorageTextureEntry(
        VSM_PROJECTION_BINDING.mask,
        PER_LIGHT_MASK_FORMAT,
        'write-only',
        '2d-array',
      ),
      computeUniformEntry(VSM_PROJECTION_BINDING.perLight, {
        hasDynamicOffset: true,
        minBindingSize: PER_LIGHT_RECORD_BINDING_BYTES,
      }),
      ...(hair ? [hairShadowEntry()] : []),
    ],
  })
  const label = `vsm.projection.perLight${hair ? '.hair' : ''}`
  const made = {
    projectionLayout,
    projection: preparedComputePipeline(device, {
      label: VSM_PROJECTION_PASS,
      layout: device.createPipelineLayout({ bindGroupLayouts: [p.vsmLayout, projectionLayout] }),
      compute: {
        module: device.createShaderModule({
          label,
          code: vsmPerLightProjectionWgsl(p.layout, hair),
        }),
        entryPoint: VSM_PER_LIGHT_ENTRY,
      },
    }),
  }
  if (hair) p.perLightHair = made
  else p.perLight = made
  return made
}
