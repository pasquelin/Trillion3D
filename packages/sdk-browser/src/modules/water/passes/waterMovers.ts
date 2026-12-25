// The own vectors of what moves by itself under the water (`encodeWaterMovers`), kept before the water's velocity covers them, for the
// bed's motion (`waterBedMotionWgsl.ts`) to follow a thing that swims or falls there: only in an image where something moves.
import { ceilDiv } from '../../../../../math/src/scalar/integers.ts'
import { wgslProgram } from '../../../../../math/src/wgsl/assemble.ts'
import {
  computeStorageTextureEntry,
  computeTextureEntry,
} from '../../../gpu/core/computeBindings.ts'
import { moduleStageOver } from '../../../gpu/core/computeStages.ts'
import type { ComputeRun } from '../../../gpu/core/lazyComputePass.ts'
import { storageTexture } from '../../../gpu/core/storageTexture.ts'
import {
  createWebgpuBindIdentity,
  type WebgpuBindIdentity,
} from '../../../gpu/bind/bindIdentity.ts'
import { oncePerDevice } from '../../../gpu/core/oncePerDevice.ts'
import { WATER_VELOCITY_PASS } from '../../../diagnostic/time/stage/passLabels.ts'
import { swappedPipeline } from '../../../lighting/deferred/compileLedger.ts'
import { VECTOR_CODEC_WGSL } from '../../../post/taa/velocityWgsl.ts'
import { WATER_TILE_PIXELS } from '../waterLayout.ts'
import type { WaterFrame } from './waterFrame.ts'
import { waterBedMoves } from './waterPlaced.ts'
import { WATER_BED_FORMAT } from './waterBedMotionWgsl.ts'

const LABEL = 'Trillion3D water movers'
const PASS: GPUComputePassDescriptor = { label: WATER_VELOCITY_PASS }

/** Each texel's vector where its surface moves by itself, else 0. */
const waterMoversWgsl = () =>
  wgslProgram(
    `
@group(0) @binding(0) var vectors:texture_2d<u32>;
@group(0) @binding(1) var ownOut:texture_storage_2d<${WATER_BED_FORMAT},write>;
@compute @workgroup_size(${WATER_TILE_PIXELS},${WATER_TILE_PIXELS})
fn csWaterMovers(@builtin(global_invocation_id) id:vec3u){
 if(any(id.xy>=textureDimensions(ownOut))){return;}
 let word=textureLoad(vectors,id.xy,0).r;
 textureStore(ownOut,id.xy,vec4u(select(0u,word,hasOwnMotion(word)),0u,0u,0u));
}`,
    [VECTOR_CODEC_WGSL],
  )

const program = oncePerDevice((device) => {
  const layout = device.createBindGroupLayout({
    label: LABEL,
    entries: [computeTextureEntry(0, 'uint'), computeStorageTextureEntry(1, WATER_BED_FORMAT)],
  })
  const module = device.createShaderModule({ label: LABEL, code: waterMoversWgsl() })
  return { layout, stage: moduleStageOver(device, [layout], module, 'csWaterMovers', LABEL) }
})

/** The texture of the own vectors: a texel until something moves, then the image's size. */
const moversTexture = (device: GPUDevice, width = 1, height = 1) =>
  storageTexture(device, LABEL, { width, height }, WATER_BED_FORMAT)

/** What the pass keeps before anything moved. */
export const moversOf = (device: GPUDevice): WaterMovers => ({
  texture: moversTexture(device),
  named: createWebgpuBindIdentity(),
  drawn: false,
})

/** What the pass keeps beside the bed's motion: its texture, the group that writes it with what that group names, and whether
 *  this image did. */
export interface WaterMovers {
  texture: GPUTexture
  group?: GPUBindGroup
  named: WebgpuBindIdentity
  drawn: boolean
}

/** Keeps the vectors `vectors` of what moves by itself in the image, ahead of the water's own over them. Nothing where nothing moves,
 *  before the bed's motion is first drawn (`bed`), where no such motion reads them (`waterBedMoves`), nor while the program compiles: the bed is then taken to stand. */
export function encodeWaterMovers(f: WaterFrame, steps: ComputeRun) {
  const { rt, device, targets } = f
  const { velocity } = rt.gpu
  const movers = targets.bed?.movers
  if (!movers || !velocity?.movers || !velocity.vectors || !waterBedMoves(f)) return
  const { layout, stage } = program(device)
  const pipeline = swappedPipeline(device, stage, rt.run.gate)
  if (!pipeline) return
  if (movers.texture.width !== targets.width || movers.texture.height !== targets.height) {
    movers.texture.destroy()
    movers.texture = moversTexture(device, targets.width, targets.height)
  }
  movers.named.next[0] = velocity.vectors
  movers.named.next[1] = movers.texture
  if (movers.named.moved())
    movers.group = device.createBindGroup({
      label: LABEL,
      layout,
      entries: [
        { binding: 0, resource: velocity.vectors },
        { binding: 1, resource: movers.texture.createView() },
      ],
    })
  const pass = steps.pass(PASS)
  pass.setPipeline(pipeline)
  pass.setBindGroup(0, movers.group)
  pass.dispatchWorkgroups(ceilDiv(f.width, WATER_TILE_PIXELS), ceilDiv(f.height, WATER_TILE_PIXELS))
  movers.drawn = true
}
