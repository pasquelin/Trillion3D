import { createWebgpuBindIdentity } from '../gpu/bind/bindIdentity.ts'
import { atlasLayoutEntries } from '../gpu/bind/bindLayout.ts'
import {
  computeSamplerEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../gpu/core/computeBindings.ts'
import { retire } from '../gpu/core/frameRetire.ts'
import { oncePerDevice } from '../gpu/core/oncePerDevice.ts'
import { uniformBlock, type UniformBlock } from '../gpu/core/uniformBlock.ts'
import { pipelineLayoutOf, preparedPipeline } from '../lighting/deferred/fullscreen.ts'
import { SURFACE_COLOURS_FORMAT } from '../materials/surface/surfaceOutputs.ts'
import { HDR_FORMAT } from '../scene/targetFormats.ts'
import { DECAL_BINDINGS, DECAL_MAPS, DECAL_SAMPLER, DECAL_VIEW } from './decalWgsl.ts'
import { decalMasks, type DecalProgram } from './decalProgram.ts'

/** The label of the decals' passes. */
const LABEL = 'Trillion3D decals'
/** The vertices of a box's faces: six faces of two triangles. */
const BOX_VERTICES = 36

/** The stages of a decal (`decalWgsl.ts`): the fade and the lay over the surfaces, the emission. */
export type DecalStage = 'fade' | 'lay' | 'emit'

/** The surface targets' blend of the fade: the target times the source's alpha (one minus the
 *  decal's opacity), the source added to nothing; of the lay and the emission: the source added. */
const FADE: GPUBlendComponent = { srcFactor: 'zero', dstFactor: 'src-alpha', operation: 'add' }
const ADD: GPUBlendComponent = { srcFactor: 'one', dstFactor: 'one', operation: 'add' }
const ENTRIES = { fade: 'decalFade', lay: 'decalLay', emit: 'decalEmit' } as const

/** The device's two layouts: a plain decal's (the view, its uniform, the depth) and a textured
 *  graph's, the colour atlas and its sampler besides. */
const layouts = oncePerDevice((device: GPUDevice) => {
  const both = GPUShaderStage.VERTEX | GPUShaderStage.FRAGMENT
  const base = [
    computeUniformEntry(DECAL_BINDINGS.view, {}, both),
    computeUniformEntry(DECAL_BINDINGS.given, {}, both),
    computeTextureEntry(DECAL_BINDINGS.depth, 'depth', '2d', GPUShaderStage.FRAGMENT),
  ]
  return {
    plain: device.createBindGroupLayout({ label: LABEL, entries: base }),
    textured: device.createBindGroupLayout({
      label: `${LABEL} textured`,
      entries: [
        ...base,
        ...atlasLayoutEntries(DECAL_MAPS),
        computeSamplerEntry(DECAL_SAMPLER, 'filtering', GPUShaderStage.FRAGMENT),
      ],
    }),
  }
})

/** @internal The targets of `stage` for `program`: the surfaces' two, each under its write mask, or
 *  the lit image's colour alone. */
export function decalTargets(program: DecalProgram, stage: DecalStage): GPUColorTargetState[] {
  if (stage === 'emit')
    return [{ format: HDR_FORMAT, blend: { color: ADD, alpha: ADD }, writeMask: 7 }]
  const blend = stage === 'fade' ? { color: FADE, alpha: FADE } : { color: ADD, alpha: ADD }
  return decalMasks(program.writes).map((writeMask) => ({
    format: SURFACE_COLOURS_FORMAT,
    blend,
    writeMask,
  }))
}

/** What a decal draws with this image: its program, its uniform and the resources of its group —
 *  the colour atlas and its sampler where its graph reads a texture. */
export interface DecalDraw {
  readonly program: DecalProgram
  readonly given: UniformBlock
  readonly maps?: readonly GPUBindingResource[]
}

/** The resources every decal of an image reads: the view's uniform and the scene's depth. */
export interface DecalScene {
  readonly depth: GPUTextureView
  readonly size: readonly [number, number]
}

/** The device's two layouts (`layouts`). */
type DecalLayouts = ReturnType<typeof layouts>

/** The pipelines of the decals' programs on `device`, by program and stage: the one asked,
 *  compiled off the frame, none until it landed. */
function decalPipelines(device: GPUDevice, kit: DecalLayouts) {
  const modules = new Map<string, GPUShaderModule>()
  const pipelines = new Map<string, ReturnType<typeof preparedPipeline>>()
  return (program: DecalProgram, stage: DecalStage) => {
    const key = `${stage}:${program.key}`
    let made = pipelines.get(key)
    if (!made) {
      let module = modules.get(program.key)
      if (!module)
        modules.set(
          program.key,
          (module = device.createShaderModule({ label: LABEL, code: program.wgsl })),
        )
      const layout = program.textured ? kit.textured : kit.plain
      made = preparedPipeline(device, {
        label: `${LABEL} ${stage}`,
        layout: pipelineLayoutOf(device, [layout]),
        vertex: { module, entryPoint: 'decalVs' },
        fragment: { module, entryPoint: ENTRIES[stage], targets: decalTargets(program, stage) },
        primitive: { topology: 'triangle-list' },
      })
      pipelines.set(key, made)
    }
    return made.get()
  }
}

/** The groups of the decals on `device`, by uniform: `of` the one of a draw, made again where a
 *  resource it binds moved; `forget` lets go of a uniform's. */
function decalGroups(device: GPUDevice, kit: DecalLayouts, view: UniformBlock) {
  const identities = new Map<UniformBlock, ReturnType<typeof createWebgpuBindIdentity>>()
  const held = new Map<UniformBlock, GPUBindGroup>()
  const made = (draw: DecalDraw, scene: DecalScene) =>
    device.createBindGroup({
      label: LABEL,
      layout: draw.program.textured ? kit.textured : kit.plain,
      entries: [
        { binding: DECAL_BINDINGS.view, resource: { buffer: view.buffer } },
        { binding: DECAL_BINDINGS.given, resource: { buffer: draw.given.buffer } },
        { binding: DECAL_BINDINGS.depth, resource: scene.depth },
        ...(draw.maps ?? []).map((resource, at) => ({
          binding: DECAL_BINDINGS.depth + 1 + at,
          resource,
        })),
      ],
    })
  return {
    of(draw: DecalDraw, scene: DecalScene) {
      let identity = identities.get(draw.given)
      if (!identity) identities.set(draw.given, (identity = createWebgpuBindIdentity()))
      identity.next.length = 0
      identity.next.push(view.buffer, draw.given.buffer, scene.depth, ...(draw.maps ?? []))
      let group = held.get(draw.given)
      if (identity.moved() || !group) held.set(draw.given, (group = made(draw, scene)))
      return group
    },
    forget(given: UniformBlock) {
      identities.delete(given)
      held.delete(given)
    },
  }
}

/** Draws `stages` of each of `draws` whose pipelines landed into `pass`, then ends it: the draws
 *  encoded. */
function drawAll(
  pass: GPURenderPassEncoder,
  scene: DecalScene,
  draws: readonly DecalDraw[],
  stages: readonly DecalStage[],
  pipelineOf: ReturnType<typeof decalPipelines>,
  groups: ReturnType<typeof decalGroups>,
) {
  const [width, height] = scene.size
  pass.setViewport(0, 0, width, height, 0, 1)
  pass.setScissorRect(0, 0, width, height)
  let drawn = 0
  for (const draw of draws) {
    const made = stages.map((stage) => pipelineOf(draw.program, stage))
    if (made.some((pipeline) => !pipeline)) continue
    pass.setBindGroup(0, groups.of(draw, scene))
    for (const pipeline of made) {
      pass.setPipeline(pipeline!)
      pass.draw(BOX_VERTICES)
      drawn++
    }
  }
  pass.end()
  return drawn
}

/** A pass of `label` over `targets`, each loaded and stored. */
const passOver = (encoder: GPUCommandEncoder, label: string, targets: GPUTextureView[]) =>
  encoder.beginRenderPass({
    label,
    colorAttachments: targets.map((view) => ({ view, loadOp: 'load', storeOp: 'store' })),
  })

/**
 * THE DECALS ON WEBGPU (`decalWgsl.ts`): each decal's program compiled off the frame — until its
 * pipelines land it is left out, and the frame drawn again (`decalsWaiting`) —, its uniform and its
 * group, kept by its id while the scene holds it. `lay` draws the decals of an image over the
 * surfaces' base and normal targets, each faded then laid, in their order, in one render pass;
 * `emit` adds their emissions to the lit image. A pixel outside every decal's box is never drawn.
 */
export function createDecalGpu(device: GPUDevice) {
  const kit = layouts(device)
  const view = uniformBlock(device, `${LABEL} view`, DECAL_VIEW.words * 4)
  const pipelineOf = decalPipelines(device, kit)
  const groups = decalGroups(device, kit, view)
  const states = new Map<string, { given: UniformBlock; bytes: number }>()
  return {
    /** The view's uniform, which the frame writes once an image (`DECAL_VIEW`). */
    view,
    /** Whether `program`'s pipelines for `stages` are compiled, each asked where it is not: all
     *  of them at once, so that none waits for another's compile. */
    ready: (program: DecalProgram, stages: readonly DecalStage[]) =>
      stages.map((stage) => !!pipelineOf(program, stage)).every(Boolean),
    /** The uniform of decal `id`, of `bytes` bytes: made, or made again where the bytes moved. */
    given(id: string, bytes: number) {
      let state = states.get(id)
      if (state && state.bytes === bytes) return state.given
      if (state) retire(device, state.given.buffer)
      state = { given: uniformBlock(device, `${LABEL} given`, bytes), bytes }
      states.set(id, state)
      return state.given
    },
    /** Lets go of the uniforms of the decals the scene no longer holds. */
    keep(alive: ReadonlySet<string>) {
      for (const [id, state] of states)
        if (!alive.has(id)) {
          retire(device, state.given.buffer)
          states.delete(id)
          groups.forget(state.given)
        }
    },
    /** Each decal of `draws` faded then laid over the surfaces' `base` and `normal` targets. */
    lay(
      encoder: GPUCommandEncoder,
      base: GPUTextureView,
      normal: GPUTextureView,
      scene: DecalScene,
      draws: readonly DecalDraw[],
    ) {
      const pass = passOver(encoder, LABEL, [base, normal])
      return drawAll(pass, scene, draws, ['fade', 'lay'], pipelineOf, groups)
    },
    /** The emission of each of `draws` added to the lit image `lit`. */
    emit(
      encoder: GPUCommandEncoder,
      lit: GPUTextureView,
      scene: DecalScene,
      draws: readonly DecalDraw[],
    ) {
      const pass = passOver(encoder, `${LABEL} emission`, [lit])
      return drawAll(pass, scene, draws, ['emit'], pipelineOf, groups)
    },
    /** Bytes of the uniforms held. */
    get bytes() {
      let bytes = DECAL_VIEW.words * 4
      for (const { bytes: given } of states.values()) bytes += given
      return bytes
    },
  }
}

/** The decals' GPU state of a device (`createDecalGpu`). */
export type DecalGpu = ReturnType<typeof createDecalGpu>
