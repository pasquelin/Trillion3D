import { wgslBlock } from '../../../../../math/src/wgsl/decl.ts'
import { linearToSrgb } from '../../../../../math/src/wgsl/color.ts'
import type { WebgpuPagesRuntime } from '../../../frame/backend/runtime.ts'
import { toneReadWgsl } from '../../toneLutRead.ts'
import { VIEW_WGSL } from '../../deferred/worldAtWgsl.ts'

/**
 * THE COLOUR A DEBUG VIEW SHOWS A LIGHT IN, over the display image: the light seen through the table the composition reads (`../../toneLut.ts`), the colour grade and the display
 * curve in one read, at the exposure the image is shown at, so a ray or a probe has the colour the surface it lights has; or, where the view asks for no tone mapping or the table
 * is not baked yet, the display's transfer alone. A kernel binds the view's uniform at `first`, the table at `first + 1` to `first + 3`.
 */
export const visualizeTonemapWgsl = (first: number) =>
  wgslBlock(
    `visualizeTonemap(${first})`,
    [VIEW_WGSL, visualizeTonemapReadWgsl(first)],
    `@group(0) @binding(${first}) var<uniform> view:View;`,
  )

/** The same function for a program that declares the view (`view:View`) itself, as the reflection group does: only the table's three bindings, from `first + 1`, are declared. */
export const visualizeTonemapReadWgsl = (first: number) =>
  wgslBlock(
    `visualizeTonemapRead(${first})`,
    [VIEW_WGSL, toneReadWgsl(first + 1), linearToSrgb],
    `fn visualizeTonemap(light:vec3f,tonemap:bool)->vec3f{
 if(!tonemap){return linearToSrgb(light);}
 return toneShown(light*view.preExposure.y,u32(view.display.x));
}`,
  )

/** What a kernel binds for `visualizeTonemapWgsl`, in the order of its bindings, and whether the table is there to read. */
export interface VisualizeTonemapBindings {
  readonly resources: readonly GPUBindingResource[]
  readonly baked: boolean
}

/** The answer of each composition (`visualizeTonemapBindings`): its resources rewritten at each ask. */
const bindingsOf = new WeakMap<
  object,
  {
    resources: GPUBindingResource[]
    baked: boolean
    uniform: GPUBufferBinding
    reading: GPUBufferBinding
  }
>()

/** What a kernel binds for `visualizeTonemapWgsl` (`VisualizeTonemapBindings`); none where the view has no composition. One record a
 *  composition, rewritten at each ask — every image a debug view shows —: read before the next. */
export function visualizeTonemapBindings(
  rt: WebgpuPagesRuntime,
): VisualizeTonemapBindings | undefined {
  const deferred = rt.gpu.deferred
  if (!deferred) return undefined
  const table = deferred.toneLut
  let held = bindingsOf.get(deferred)
  if (!held) {
    const uniform = { buffer: deferred.uniform },
      reading = { buffer: table.reading }
    held = {
      resources: [uniform, table.view(), table.sampler, reading],
      baked: false,
      uniform,
      reading,
    }
    bindingsOf.set(deferred, held)
  }
  // The buffers' bindings are made again only where a buffer moved: a binding names its buffer.
  if (held.uniform.buffer !== deferred.uniform)
    held.resources[0] = held.uniform = { buffer: deferred.uniform }
  if (held.reading.buffer !== table.reading)
    held.resources[3] = held.reading = { buffer: table.reading }
  held.resources[1] = table.view()
  held.resources[2] = table.sampler
  held.baked = table.baked
  return held
}
