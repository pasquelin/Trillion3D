// WHAT THE SORTED TRANSLUCENCY ASKS OF THE DEVICE AND THE LAYOUTS OF ITS GROUPS, whatever its passes do: the verdicts the blend programs, their
// group layouts and the world's variant read (`grantsOit`, `oitProgramsWanted`, `oitProgramsAsked`), and the layouts the stage that collects is
// built on (`oitLayouts`). Its passes — the buffers, the combination, the frame's asks — read them too (`oitResources.ts`).
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import {
  computeBufferEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import {
  blendTextureBudget,
  grantsStageStorage,
  stageStorageGranted,
} from '../../gpu/core/stageStorage.ts'
import { foldsDepth, objectShadowAtlasRead } from '../../gpu/core/objectShadowRead.ts'
import { OIT_PARAMS } from './oitLayout.ts'

/**
 * WHAT THE SORTED TRANSLUCENCY NEEDS OF THE DEVICE: the fragment stage of the blend programs binds eight storage buffers (the engine's
 * guarantee), and the two buffers the fragments are collected in (the head and the pool, `oitLayout.ts`) are a ninth and a tenth. A device that
 * grants fewer keeps every layer blended in the order it is drawn, and the programs are made without the stage that collects.
 */
export const OIT_STORAGE_BUFFERS = 10
/** Whether the fragment stage of the programs that sort binds the collect's depth beside the blends' own textures: within the device's sampled
 *  textures (`blendTextureBudget` with the collect group), or folded into the object shadow's packed table where the programs read their
 *  object's shadow (`objectShadow`, `foldsDepth`). On WebGPU's sixteen, without the read, the depth is a seventeenth: never asked of it. */
const grantsCollectDepth = (device: Pick<GPUDevice, 'limits'>, objectShadow: boolean) =>
  blendTextureBudget(device, true).granted.has('collect') ||
  (objectShadow && foldsDepth(objectShadowAtlasRead(device, true)))
/** @internal Read by oit.test.ts. Whether `device` grants the stage that collects: its buffers and its depth (`grantsCollectDepth`). */
export const grantsOit = (device: Pick<GPUDevice, 'limits'>, objectShadow = false) =>
  grantsStageStorage(device, 'fragment', OIT_STORAGE_BUFFERS) &&
  grantsCollectDepth(device, objectShadow)

/** Whether the programs of a session hold the stage that collects the layers a pixel sorts: `wanted` (the project switch `sortedTranslucentPixels`, and no diagnostic variant where the caller has one), on a device that grants the stage (`grantsOit`, the programs reading their object's shadow or not: `objectShadow`). The one answer the programs, their layouts and the groups drawn on them ask. */
export const oitProgramsWanted = (
  wanted: boolean,
  device: Pick<GPUDevice, 'limits'> | undefined,
  objectShadow = false,
) => wanted && !!device && grantsOit(device, objectShadow)

/** What the world asks of the programs for the project switch `wanted` on `device` (`oitProgramsWanted`), at the open or written since: a switch
 *  on that the device cannot honour — its fragment stage binds fewer storage buffers than the collect asks, or fewer sampled textures than the
 *  blends' with the collect's depth — is said once per device, by name, the layers staying blended in drawing order; nothing is asked of it. */
export function oitProgramsAsked(
  wanted: boolean,
  device: GPUDevice | undefined,
  objectShadow = false,
) {
  const granted = oitProgramsWanted(wanted, device, objectShadow)
  if (wanted && device && !granted) {
    const { bound, spare } = blendTextureBudget(device, true)
    sayOnce(
      device,
      'device',
      grantsStageStorage(device, 'fragment', OIT_STORAGE_BUFFERS)
        ? `sortedTranslucentPixels asks ${bound} sampled textures a fragment stage and the device binds ${bound + spare}: the layers stay blended in drawing order`
        : `sortedTranslucentPixels asks ${OIT_STORAGE_BUFFERS} storage buffers a fragment stage and the device binds ${stageStorageGranted(device, 'fragment')}: the layers stay blended in drawing order`,
    )
  }
  return granted
}

/** The parameters are read from a uniform buffer of the pass's own (`createUniformPool`: one per pass of an encoder, given back when the encoder is submitted or dropped). */
const PARAMS_BINDING = { minBindingSize: OIT_PARAMS.words * 4 }

/** The layouts of the buffer: written by the fragments that collect (with the parameters and the depth they test against), written by the pass that combines them (the figures of a pixel). */
export const oitLayouts = oncePerDevice((device: GPUDevice) => {
  const combine = device.createBindGroupLayout({
    label: 'Trillion3D sorted translucency combine',
    entries: [
      computeBufferEntry(0, 'storage', GPUShaderStage.FRAGMENT),
      computeUniformEntry(1, PARAMS_BINDING, GPUShaderStage.FRAGMENT),
      computeBufferEntry(3, 'storage', GPUShaderStage.FRAGMENT),
    ],
  })
  return {
    collect: device.createBindGroupLayout({
      label: 'Trillion3D sorted translucency collect',
      entries: [
        computeBufferEntry(0, 'storage', GPUShaderStage.FRAGMENT),
        computeUniformEntry(1, PARAMS_BINDING, GPUShaderStage.FRAGMENT),
        computeTextureEntry(2, 'depth', '2d', GPUShaderStage.FRAGMENT),
        computeBufferEntry(3, 'storage', GPUShaderStage.FRAGMENT),
      ],
    }),
    combine,
    /** The collect group's layout of a device that folds the depth into the packed table (`ObjectShadowAtlasRead` `'foldedDepth'`, `foldOitDepth`): the head buffer, the parameters and the pool buffer, no depth texture, which are the combination's three bindings. */
    foldedCollect: combine,
  }
})

/** The warnings of a device, each said once. */
const said = {
  samples: new WeakSet<GPUDevice>(),
  memory: new WeakSet<GPUDevice>(),
  device: new WeakSet<GPUDevice>(),
}
/** Says `text` once per device and `kind` (the device's verdict here, the buffers' samples and memory where they are asked, `oitResources.ts`). */
export function sayOnce(device: GPUDevice, kind: keyof typeof said, text: string) {
  if (said[kind].has(device)) return
  said[kind].add(device)
  console.warn(`[trillion3d] sorted translucency: ${text}`)
}
