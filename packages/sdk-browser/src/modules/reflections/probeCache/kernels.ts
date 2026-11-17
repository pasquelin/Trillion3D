import {
  computeBufferEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
} from '../../../gpu/core/computeBindings.ts'
import { preparedComputeStage } from '../../../gpu/core/computeStages.ts'
import { started } from '../../../lighting/deferred/fullscreen.ts'
import { ProgramSet } from '../../../lighting/deferred/programSet.ts'
import type { LightAtlasFormat } from '../../../gpu/core/lightAtlasFormat.ts'
import { oncePerDeviceKey } from '../../../gpu/core/oncePerDevice.ts'
import { reflectionLayout } from '../../../lighting/rays/view/layouts.ts'
import { rayFogLayoutEntries } from '../../../lighting/rays/view/rayFog.ts'
import {
  REFLECTION_GRID_FORMAT,
  REFLECTION_RAY_FORMAT,
} from '../../../lighting/reflections/grids.ts'
import { BLUE_NOISE_FORMAT } from '../../../gpu/noise/blueNoiseTextures.ts'
import {
  REFLECTION_FOG_BINDINGS,
  REFLECTION_TRACE_BINDINGS as B,
} from '../../../lighting/reflections/trace/traceBindings.ts'
import {
  probeCacheEntries,
  probeCacheProgram,
} from '../../../lighting/reflections/probeCache/wgsl.ts'

/** The kernels' group 0: the opaque surface's pixels, its rays (read and written as storage) and tracing tiles, the lights and the blue noise, the fog's cubemap
 *  and the fresh grid the cache's light is written to, then the probe cache's resources. */
const cacheLayout = (device: GPUDevice, light: LightAtlasFormat) =>
  device.createBindGroupLayout({
    label: 'Trillion3D reflection probe cache',
    entries: [
      computeTextureEntry(B.flags, 'uint'),
      computeTextureEntry(B.normals, 'unfilterable-float'),
      computeTextureEntry(B.lobes, 'uint'),
      computeStorageTextureEntry(B.rays, REFLECTION_RAY_FORMAT, 'read-write', '2d-array'),
      computeBufferEntry(B.tiles, 'read-only-storage'),
      computeBufferEntry(B.lights, 'read-only-storage'),
      computeStorageTextureEntry(B.blue, BLUE_NOISE_FORMAT, 'read-only'),
      ...rayFogLayoutEntries(REFLECTION_FOG_BINDINGS, true),
      computeStorageTextureEntry(B.traceOut, REFLECTION_GRID_FORMAT),
      ...probeCacheEntries(light),
    ],
  })

const LABEL = 'Trillion3D reflection probe cache'

/**
 * The probe cache's kernels of the reflections (`wgsl.ts`) for the opaque surface, made once for the device and the format `light` the cache's final maps are
 * stored in, their compile started off the frame as they are made: one set (`programs`) the stage swaps in (`programSwapped`, `./stage.ts`) — the
 * session's first image waits for it, one after it draws without it, a page's read waits for it, and its landing draws the view again. Until it is
 * ready the rays go their whole length.
 */
export const probeCacheKernels = oncePerDeviceKey(
  (device: GPUDevice, light: LightAtlasFormat) => {
    const layout = cacheLayout(device, light)
    const pipelineLayout = device.createPipelineLayout({
      bindGroupLayouts: [layout, reflectionLayout(device)],
    })
    const module = device.createShaderModule({ label: LABEL, code: probeCacheProgram(light) })
    const kernel = (entry: string) =>
      started(
        preparedComputeStage(
          device,
          pipelineLayout,
          module,
          entry,
          { REFLECTION_LAYER: 0 },
          `${LABEL} ${entry}`,
        ),
      )
    const limits = kernel('cacheLimits'),
      reads = kernel('cacheReads')
    const programs = new ProgramSet(LABEL, [limits, reads])
    return {
      layout,
      programs,
      /** The compiled kernel `entry`: read once the set is `ready`. */
      pipeline: (entry: 'cacheLimits' | 'cacheReads') =>
        (entry === 'cacheLimits' ? limits : reads).get()!,
    }
  },
)
