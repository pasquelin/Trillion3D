import { createWebgpuBindIdentity } from '../../gpu/bind/bindIdentity.ts'
import { atlasLayoutEntries } from '../../gpu/bind/bindLayout.ts'
import {
  computeSamplerEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import { retire } from '../../gpu/core/frameRetire.ts'
import { oncePerDevice } from '../../gpu/core/oncePerDevice.ts'
import { releasePipelines } from '../../gpu/core/pipelineCache.ts'
import { uniformBlock, type UniformBlock } from '../../gpu/core/uniformBlock.ts'
import { pipelineLayoutOf, preparedPipeline } from '../../lighting/deferred/fullscreen.ts'
import {
  askedWhileLoading,
  programSwapped,
  type LandingGate,
} from '../../lighting/deferred/compileLedger.ts'
import { SURFACE_COLOURS_FORMAT } from '../../materials/surface/surfaceOutputs.ts'
import { HDR_FORMAT } from '../../scene/targetFormats.ts'
import { DECAL_BINDINGS, DECAL_MAPS, DECAL_SAMPLER, DECAL_VIEW } from './decalWgsl.ts'
import { decalMasks, type DecalProgram } from './decalProgram.ts'
import { frameRecord } from '../../frame/frameRecord.ts'

/** The label of the decals' passes. */
const LABEL = 'Trillion3D decals'
/** The vertices of a box's faces: six faces of two triangles. */
const BOX_VERTICES = 36
/** No decal, no program: what a release keeps, and a scene emptied of decals (`encodeDecals`). */
export const NOTHING: ReadonlySet<string> = new Set()

/** The stages of a decal (`decalWgsl.ts`): the fade and the lay over the surfaces, the emission. */
export type DecalStage = 'fade' | 'lay' | 'emit'
/** The stages a decal draws, held once — a frame makes no list of them: the lay's (the fade then
 *  the lay), the emission's, both, and none. */
export const LAID: readonly DecalStage[] = ['fade', 'lay'],
  EMITTED: readonly DecalStage[] = ['emit'],
  LAID_EMITTED: readonly DecalStage[] = ['fade', 'lay', 'emit'],
  NO_STAGE: readonly DecalStage[] = []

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

/** A resource of the colour atlas a textured decal binds, in its bindings' order (`DECAL_MAPS`,
 *  `DECAL_SAMPLER`): a lane's view, the page table's buffer, the sampler — each itself, so that its
 *  group's identity moves only where one of them did (`decalGroups`). */
export type DecalMap = GPUTextureView | GPUBuffer | GPUSampler

/** What a decal draws with this image: its program, its uniform and the resources of its group —
 *  the colour atlas and its sampler where its graph reads a texture. */
export interface DecalDraw {
  readonly program: DecalProgram
  readonly given: UniformBlock
  readonly maps?: readonly DecalMap[]
}

/** The resources every decal of an image reads: the view's uniform and the scene's depth. */
export interface DecalScene {
  readonly depth: GPUTextureView
  readonly size: readonly [number, number]
}

/** The device's two layouts (`layouts`). */
type DecalLayouts = ReturnType<typeof layouts>

/** A program's module and the pipelines of the stages asked of it. The record owns them on the
 *  device's cache, which lets them go with it (`releasePipelines`). */
type ProgramPipelines = {
  readonly module: GPUShaderModule
  readonly stages: Partial<Record<DecalStage, ReturnType<typeof preparedPipeline>>>
}

/** The pipelines of the decals' programs on `device`, by program and stage: `of` the one of a stage,
 *  prepared off the frame, made at its first call and asked by none; `keep` lets go of every program
 *  no decal wears, its module and pipelines, here and on the device — a decal that wears it again
 *  compiles it again. */
function decalPipelines(device: GPUDevice, kit: DecalLayouts) {
  const programs = new Map<string, ProgramPipelines>()
  return {
    of(program: DecalProgram, stage: DecalStage) {
      let held = programs.get(program.key)
      if (!held) {
        const module = device.createShaderModule({ label: LABEL, code: program.wgsl })
        programs.set(program.key, (held = { module, stages: {} }))
      }
      let made = held.stages[stage]
      if (!made) {
        const { module } = held
        const layout = program.textured ? kit.textured : kit.plain
        const descriptor: GPURenderPipelineDescriptor = {
          label: `${LABEL} ${stage}`,
          layout: pipelineLayoutOf(device, [layout]),
          vertex: { module, entryPoint: 'decalVs' },
          fragment: { module, entryPoint: ENTRIES[stage], targets: decalTargets(program, stage) },
          primitive: { topology: 'triangle-list' },
        }
        held.stages[stage] = made = preparedPipeline(device, descriptor, held)
      }
      return made
    },
    keep(worn: ReadonlySet<string>) {
      for (const [key, held] of programs)
        if (!worn.has(key)) {
          programs.delete(key)
          releasePipelines(held)
        }
    },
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
        ...(draw.maps ?? []).map((resource, at) => {
          const binding = DECAL_BINDINGS.depth + 1 + at
          // The page table is bound by its buffer, the views and the sampler as they are.
          return binding === DECAL_MAPS.pages
            ? { binding, resource: { buffer: resource as GPUBuffer } }
            : { binding, resource: resource as GPUTextureView | GPUSampler }
        }),
      ],
    })
  return {
    of(draw: DecalDraw, scene: DecalScene) {
      let identity = identities.get(draw.given)
      if (!identity) identities.set(draw.given, (identity = createWebgpuBindIdentity()))
      // Written in place by index, never emptied by `length = 0`, which gives the list's store
      // back, made again by the next push.
      const { next } = identity
      next[0] = view.buffer
      next[1] = draw.given.buffer
      next[2] = scene.depth
      let at = 3
      if (draw.maps) for (let k = 0; k < draw.maps.length; k++) next[at++] = draw.maps[k]
      next.length = at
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

/** `program`'s pipelines for `stages`, known ahead of any image that draws them: each asked while
 *  `device`'s session has not shown its first image, which waits for it, started after it, no frame
 *  held (`askedWhileLoading`) — all of them at once, so that none waits for another's compile. */
function stagesAhead(
  device: GPUDevice,
  pipelines: ReturnType<typeof decalPipelines>,
  program: DecalProgram,
  stages: readonly DecalStage[],
) {
  for (let at = 0; at < stages.length; at++) {
    const made = pipelines.of(program, stages[at])
    if (!made.ready) askedWhileLoading(device, made)
  }
}

/** Whether `program`'s pipelines for `stages` are compiled, each missing one swapped in
 *  (`programSwapped`): asked for the session's first image, which waits for it; started after it, no
 *  frame held — the decal left out of the image —, a page's read waiting for it and its landing
 *  telling `gate`, so a view at rest is drawn again with it. Every one followed, whatever the others
 *  answer; compiled ones are only read. */
function stagesSwapped(
  device: GPUDevice,
  pipelines: ReturnType<typeof decalPipelines>,
  program: DecalProgram,
  stages: readonly DecalStage[],
  gate: LandingGate,
) {
  let ready = true
  for (let at = 0; at < stages.length; at++)
    ready = programSwapped(device, pipelines.of(program, stages[at]), gate) && ready
  return ready
}

/** Draws `stages` of each of `draws` into `pass`, then ends it: the draws encoded. A draw is made
 *  only of a decal whose pipelines for every stage it draws are compiled (`DecalGpu.swapped`). */
function drawAll(
  pass: GPURenderPassEncoder,
  scene: DecalScene,
  draws: readonly DecalDraw[],
  stages: readonly DecalStage[],
  pipelines: ReturnType<typeof decalPipelines>,
  groups: ReturnType<typeof decalGroups>,
) {
  const width = scene.size[0],
    height = scene.size[1]
  pass.setViewport(0, 0, width, height, 0, 1)
  pass.setScissorRect(0, 0, width, height)
  let drawn = 0
  for (let at = 0; at < draws.length; at++) {
    const draw = draws[at]
    pass.setBindGroup(0, groups.of(draw, scene))
    for (let k = 0; k < stages.length; k++) {
      pass.setPipeline(pipelines.of(draw.program, stages[k]).get()!)
      pass.draw(BOX_VERTICES)
      drawn++
    }
  }
  pass.end()
  return drawn
}

/** The view of a pass's target no image named yet, or let go (`DecalGpu.release`). */
const NO_VIEW = undefined as unknown as GPUTextureView

/** A target of a decals' pass, loaded and stored, its view set by the image that begins it. */
const loaded = (): GPURenderPassColorAttachment => ({
  view: NO_VIEW,
  loadOp: 'load',
  storeOp: 'store',
})

/** The decals' two passes, their views refilled in place for each image (`frameRecord`): the lay's
 *  over the surfaces' base and normal targets, the emission's over the lit image. */
const layPass = frameRecord({ label: LABEL, colorAttachments: [loaded(), loaded()] }),
  emitPass = frameRecord({ label: `${LABEL} emission`, colorAttachments: [loaded()] })

/** The uniforms of the decals on `device`, by decal id: `given` the one of a decal of `bytes` bytes,
 *  made, or made again where its bytes moved — the old one let go with its group —; `keep` lets go
 *  of those of the decals no longer held (`alive`). Each let go is retired with the image that may
 *  still name it. */
function decalUniforms(device: GPUDevice, groups: ReturnType<typeof decalGroups>) {
  const states = new Map<string, { given: UniformBlock; bytes: number }>()
  /** Lets go of a uniform and of its group. */
  const drop = (given: UniformBlock) => {
    retire(device, given.buffer)
    groups.forget(given)
  }
  return {
    given(id: string, bytes: number) {
      let state = states.get(id)
      if (state && state.bytes === bytes) return state.given
      if (state) drop(state.given)
      state = { given: uniformBlock(device, `${LABEL} given`, bytes), bytes }
      states.set(id, state)
      return state.given
    },
    keep(alive: ReadonlySet<string>) {
      for (const [id, state] of states)
        if (!alive.has(id)) {
          drop(state.given)
          states.delete(id)
        }
    },
  }
}

/**
 * THE DECALS ON WEBGPU (`decalWgsl.ts`): each decal's program compiled off the frame — until its
 * pipelines land it is left out, their landing drawing the view again (`swapped`) —, kept while a decal
 * of the scene wears it; its uniform and its group, kept by its id while the scene holds it and
 * made again where its bytes moved (`decalUniforms`). `lay` draws the decals of an image over the
 * surfaces' base and normal targets, each faded then laid, in their order, in one render pass;
 * `emit` adds their emissions to the lit image. A pixel outside every decal's box is never drawn.
 * `release` lets all of it go: the decals module stopped.
 */
export function createDecalGpu(device: GPUDevice) {
  const kit = layouts(device)
  const view = uniformBlock(device, `${LABEL} view`, DECAL_VIEW.words * 4)
  const pipelines = decalPipelines(device, kit)
  const groups = decalGroups(device, kit, view)
  const uniforms = decalUniforms(device, groups)
  /** Lets go of the uniforms of the decals the scene no longer holds (`alive`), and of the
   *  programs none of its decals wears (`worn`, by their keys). */
  const keep = (alive: ReadonlySet<string>, worn: ReadonlySet<string>) => {
    uniforms.keep(alive)
    pipelines.keep(worn)
  }
  return {
    /** The view's uniform, which the frame writes once an image (`DECAL_VIEW`). */
    view,
    /** `program`'s pipelines for `stages`, known ahead of the image that draws them (`stagesAhead`). */
    ahead: (program: DecalProgram, stages: readonly DecalStage[]) =>
      stagesAhead(device, pipelines, program, stages),
    /** Whether `program`'s pipelines for `stages` are compiled, each missing one swapped in
     *  (`stagesSwapped`). */
    swapped: (program: DecalProgram, stages: readonly DecalStage[], gate: LandingGate) =>
      stagesSwapped(device, pipelines, program, stages, gate),
    /** The uniform of decal `id`, of `bytes` bytes (`decalUniforms`). */
    given: uniforms.given,
    keep,
    /** Lets go of all it holds — every uniform and its group, every program and its pipelines, the
     *  view's uniform —, each buffer retired with the image that may still name it, and the targets
     *  the passes' records last named (`layPass`, `emitPass`), which each image writes again. */
    release() {
      keep(NOTHING, NOTHING)
      retire(device, view.buffer)
      for (const target of layPass.colorAttachments) target.view = NO_VIEW
      emitPass.colorAttachments[0].view = NO_VIEW
    },
    /** Each decal of `draws` faded then laid over the surfaces' `base` and `normal` targets. */
    lay(
      encoder: GPUCommandEncoder,
      base: GPUTextureView,
      normal: GPUTextureView,
      scene: DecalScene,
      draws: readonly DecalDraw[],
    ) {
      layPass.colorAttachments[0].view = base
      layPass.colorAttachments[1].view = normal
      return drawAll(encoder.beginRenderPass(layPass), scene, draws, LAID, pipelines, groups)
    },
    /** The emission of each of `draws` added to the lit image `lit`. */
    emit(
      encoder: GPUCommandEncoder,
      lit: GPUTextureView,
      scene: DecalScene,
      draws: readonly DecalDraw[],
    ) {
      emitPass.colorAttachments[0].view = lit
      return drawAll(encoder.beginRenderPass(emitPass), scene, draws, EMITTED, pipelines, groups)
    },
  }
}

/** The decals' GPU state of a device (`createDecalGpu`). */
export type DecalGpu = ReturnType<typeof createDecalGpu>
