import {
  fullscreenDescriptor,
  preparedPipeline,
  type PreparedPipeline,
} from '../../lighting/deferred/fullscreen.ts'
import { computeUniformEntry } from '../../gpu/core/computeBindings.ts'
import type { Material } from '../../../../sdk-core/src/world/material/material.ts'
import {
  lightFunctionRenderWgsl,
  type AtlasFormat,
} from '../../lighting/lightFunction/renderWgsl.ts'
import { ATLAS_TEXTURE_FORMAT } from '../../lighting/lightFunction/layout.ts'
import { mapLayoutEntries } from '../../lighting/lightFunction/maps.ts'
import { graphSlotWgsl, usableGraphSlot } from '../../lighting/lightFunction/graphSlot.ts'
import type { AtlasShape } from './plan.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'
import { keyedValues } from '../../gpu/core/oncePerDevice.ts'

/** The bytes of a slot's parameters when it has no graph: its colour and the slot of its map. */
export const GIVEN_BYTES = 16

/** The programs that draw a slot and the layouts of their groups, made on first use: by what owns
 *  them — a graph's compiled slot (`graphSlotOf`), held weakly, an edit's programs going with the
 *  graph they were compiled of; the set itself for a material's colour and map (`'plain'`) —, then
 *  by what decides each. */
export interface SlotPrograms {
  readonly device: GPUDevice
  readonly programs: ReturnType<
    typeof keyedValues<object | 'plain', Map<number, PreparedPipeline<GPURenderPipeline>>>
  >
  readonly layouts: Map<number, GPUBindGroupLayout>
}

export const createSlotPrograms = (device: GPUDevice): SlotPrograms => ({
  device,
  programs: keyedValues(),
  layouts: new Map(),
})

const newPrograms = () => new Map<number, PreparedPipeline<GPURenderPipeline>>()

/** The layout of a program whose parameters take `bytes`, with the colour atlas when `mapped`. */
export function layoutOf({ device, layouts }: SlotPrograms, bytes: number, mapped: boolean) {
  const key = bytes * 2 + (mapped ? 1 : 0)
  let layout = layouts.get(key)
  if (!layout) {
    const entry = computeUniformEntry(
      0,
      { hasDynamicOffset: true, minBindingSize: bytes },
      GPUShaderStage.FRAGMENT,
    )
    const entries = [entry, ...(mapped ? mapLayoutEntries() : [])]
    layouts.set(key, (layout = device.createBindGroupLayout({ entries })))
  }
  return layout
}

/** The program that draws `material` at `at` and `format`, its compile started on first use: the
 *  material's graph when it has one that compiles, else its colour and map. */
export function programOf(
  set: SlotPrograms,
  material: Material,
  at: AtlasShape,
  format: AtlasFormat,
) {
  const { device } = set
  const graph = usableGraphSlot(material)
  const mapped = graph ? graph.textured : !!material.emissiveMap
  const programs = entryOf(set.programs, graph ?? 'plain', newPrograms)
  // A number, not a text: asked by every image for every slot.
  const key = at.slot * 4 + (format === 'colour' ? 2 : 0) + (mapped ? 1 : 0)
  let program = programs.get(key)
  if (!program) {
    const label = `Trillion3D light function ${format}|${at.slot}|${mapped}`
    const module = device.createShaderModule({
      label,
      code: graph
        ? graphSlotWgsl(at.slot, format, graph)
        : lightFunctionRenderWgsl(at.slot, format, mapped),
    })
    const layout = layoutOf(set, graph?.bytes ?? GIVEN_BYTES, mapped)
    const targets = [{ format: ATLAS_TEXTURE_FORMAT }]
    program = preparedPipeline(
      device,
      fullscreenDescriptor(device, module, layout, 'slotTexel', targets, label),
    )
    programs.set(key, program)
  }
  return program
}
