import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import type { ContractKey } from '../../../lighting/deferred/contractCuts.ts'
import { openWaterFrame, type WaterFrame } from './waterFrame.ts'
import { waterProgramsLanded } from './waterProgramSet.ts'
import { encodeBedMotion } from './waterBedMotion.ts'
import {
  encodeDepthPrepass,
  encodeShadedTiles,
  encodeTileList,
  handOverDepth,
} from './waterDepthPhases.ts'
import {
  encodeColourCopy,
  encodeComposite,
  encodeCloudsBehindWater,
  encodeRefractionMask,
  encodeSceneDepth,
  encodeShading,
} from './waterPassPhases.ts'
import { encodeSunShadow } from './waterSunPhase.ts'

/** Whether every program the frame's passes read is compiled: the water's set, asked in any case, and those of the fog behind it. */
function programsLanded(rt: WebgpuPagesRuntime, device: GPUDevice, frame: WaterFrame) {
  const landed = waterProgramsLanded(device, frame.pipelines, rt.run.gate)
  return landed && frame.fogCopy?.ready !== false
}

/**
 * THE THIN WATER'S PASSES, after the opaque scene is lit and before any translucent layer is
 * drawn over it (`encodeBlend`), in the order the water has. Where the frame is `tiled` (`drawsOverTiles`)
 * none copies the scene: the water reads it as it was lit, is shaded in a target of its own, and is laid on
 * the scene over the listed tiles.
 *  1. the water's depth (`WATER_DEPTH_PASS`, with `thinWaterDepthPrepass`): the scene's depth
 *     copied, the water drawn into the copy; tiled, the water drawn alone, its tiles listed (3), then the
 *     scene's depth laid under it over them and those beside; without it the shading writes the scene's depth
 *     itself, and the pass is drawn only where a fog behind the water reads it (4b);
 *  2. the scene without the water: its linear depth, at `thinWaterRefractionDownsample`
 *     (`WATER_COPY_PASS`), none tiled;
 *  3. the tiles that hold water (`WATER_TILES_PASS`), when the composite or the colour copy is tiled
 *     (`thinWaterTiledComposite`, `thinWaterTiledSceneColorCopy`): marked, then listed,
 *     with subgroup operations where `thinWaterWaveOps` and the device allow;
 *  4. the scene's colour (`WATER_COPY_PASS`): over the target, or the listed tiles alone where the
 *     refraction mask limits what is read, undownsampled; none tiled;
 *  4b. in the same pass, the fog that lies behind the water on that copy (`fsWaterFogCopy`): the fog without end under the sky, less the one up
 *     to the water, and, with `thinWaterUnderwaterFogWhenCameraIsAboveWater` (off by default), the height fog over the surfaces;
 *  4c. the clouds on that copy (`encodeCloudsBehindWater`), for a camera that may intersect the water without being under it;
 *  5. the mask of the refraction (`WATER_MASK_PASS`) where a culling asks for it;
 *  6. the water shaded over the scene (`WATER_PASS`, `fsWater`): volume and lights, no blend, its
 *     surface written beside; tiled, its colour then laid on the scene (`WATER_COPY_PASS`);
 *  6a. without the depth pass, the tiles listed from the shaded depth (`encodeShadedTiles`) and the water's depth kept;
 *  6b. the motion of the bed seen through the water (`encodeBedMotion`), where a temporal pass draws a larger display;
 *  6c. the sun's shadow on the water (`WATER_SUN_SHADOW_PASS`), with `thinWaterPagedShadowFiltering`: the shadow maps
 *     projected onto the water's surface over the listed tiles, then the forward sun's share multiplied into
 *     the separated sun;
 *  7. the reflection composite (`WATER_COMPOSITE_PASS`, `fsWaterComposite`): the reflection of that
 *     surface added over the water, over the target or the listed tiles, unless the water reflects nothing;
 *  8. the water's depth is the scene's from here on, laid over the listed tiles or copied whole, so that every layer drawn after is hidden by it.
 * Returns the draws encoded.
 */
export function encodeWater(
  rt: WebgpuPagesRuntime,
  device: GPUDevice,
  encoder: GPUCommandEncoder,
  key?: Partial<ContractKey>,
) {
  const frame = openWaterFrame(rt, device, encoder, key)
  // One chain: each pass reads what the one before wrote (the depths, the tiles, the copies, the
  // shaded surface), so none is encoded while a program of the water's set compiles — no frame held
  // for it past the preparation (`programsLanded`).
  if (!frame || !programsLanded(rt, device, frame)) return 0
  const drawn =
    encodeDepthPrepass(frame) +
    encodeSceneDepth(frame) +
    encodeTileList(frame) +
    encodeColourCopy(frame) +
    encodeCloudsBehindWater(frame) +
    encodeRefractionMask(frame) +
    encodeShading(frame) +
    encodeShadedTiles(frame) +
    encodeBedMotion(frame) +
    encodeSunShadow(frame) +
    encodeComposite(frame)
  handOverDepth(frame)
  return drawn
}
