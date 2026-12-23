import {
  computeStorageTextureEntry,
  computeTextureEntry,
  namedGroup,
} from '../../gpu/core/computeBindings.ts'
import { moduleStageOver } from '../../gpu/core/computeStages.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { arrayLevelView } from '../../gpu/core/textureViews.ts'
import { ceilDiv } from '../../../../math/src/scalar/integers.ts'
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import { wgslBlock } from '../../../../math/src/wgsl/decl.ts'

/** The levels of the water's own images, the caustics' map and the ripples': arrays of this format, a texel of a level the mean
 *  of the four under it, so that every level keeps what the first holds. */
export const WATER_LEVELS_FORMAT: GPUTextureFormat = 'rgba16float'
const LEVEL_BINDINGS = { finer: 0, coarser: 1 } as const
const SIDE = 8
const LABEL = 'Trillion3D water levels'

const WATER_LEVEL_WGSL = wgslBlock(
  'WATER_LEVEL_WGSL',
  [],
  `@group(0) @binding(${LEVEL_BINDINGS.finer}) var waterFiner:texture_2d_array<f32>;
@group(0) @binding(${LEVEL_BINDINGS.coarser}) var waterCoarser:texture_storage_2d_array<${WATER_LEVELS_FORMAT},write>;
@compute @workgroup_size(${SIDE},${SIDE}) fn csWaterLevel(@builtin(global_invocation_id) id:vec3u){
 let base=id.xy*2u;
 let sum=textureLoad(waterFiner,base,id.z,0)+textureLoad(waterFiner,base+vec2u(1u,0u),id.z,0)
  +textureLoad(waterFiner,base+vec2u(0u,1u),id.z,0)+textureLoad(waterFiner,base+vec2u(1u,1u),id.z,0);
 textureStore(waterCoarser,id.xy,id.z,sum*0.25);
}`,
)
/** @internal Read by the shaders' tests. */
export const waterLevelShader = () => wgslModule(WATER_LEVEL_WGSL)

/** The program that makes a level from the finer one, once a device. */
export const waterLevelKit = oncePerDevice((device: GPUDevice) => {
  const layout = device.createBindGroupLayout({
    label: LABEL,
    entries: [
      computeTextureEntry(LEVEL_BINDINGS.finer, 'unfilterable-float', '2d-array'),
      computeStorageTextureEntry(
        LEVEL_BINDINGS.coarser,
        WATER_LEVELS_FORMAT,
        'write-only',
        '2d-array',
      ),
    ],
  })
  const module = device.createShaderModule({ label: LABEL, code: waterLevelShader() })
  return { layout, level: moduleStageOver(device, [layout], module, 'csWaterLevel', LABEL) }
})

/** The groups that make each level of `texture` past its first, `levels` of them in all. */
export const waterLevelGroups = (device: GPUDevice, texture: GPUTexture, levels: number) =>
  Array.from({ length: levels - 1 }, (_, level) =>
    namedGroup(device, waterLevelKit(device).layout, LEVEL_BINDINGS, {
      finer: arrayLevelView(texture, level),
      coarser: arrayLevelView(texture, level + 1),
    }),
  )

/** Makes the levels `groups` name (`waterLevelGroups`), of an array of `layers` squares of `side` texels, into `pass`. */
export function encodeWaterLevels(
  pass: GPUComputePassEncoder,
  device: GPUDevice,
  groups: readonly GPUBindGroup[],
  side: number,
  layers: number,
) {
  pass.setPipeline(waterLevelKit(device).level.get()!)
  for (let level = 0; level < groups.length; level++) {
    const count = ceilDiv(side >> (level + 1), SIDE)
    pass.setBindGroup(0, groups[level]!)
    pass.dispatchWorkgroups(count, count, layers)
  }
}
