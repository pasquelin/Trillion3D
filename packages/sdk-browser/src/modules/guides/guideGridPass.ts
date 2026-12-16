import { OVER } from '../../materials/surface/materialBlending.ts'
import { preparedPipeline, UNCULLED_TRIANGLES } from '../../lighting/deferred/fullscreen.ts'
import {
  askedWhileLoading,
  swappedPipeline,
  type LandingGate,
} from '../../lighting/deferred/compileLedger.ts'
import { GUIDE_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import {
  computeBufferEntry,
  computeTextureEntry,
  sequentialEntries,
} from '../../gpu/core/computeBindings.ts'
import { preparedPipelines } from '../../gpu/core/preparedPipelines.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'
import { DEPTH_FORMAT } from '../../scene/targetFormats.ts'
import { FULLSCREEN_ENTRY } from '../../gpu/shader/fullscreenTriangle.ts'
import { GRID_WGSL } from './guideGridShader.ts'
import { GRID_UNIFORM_FLOATS, writeGridView } from './guideGridView.ts'
import type { GuideSet, HeldEntry } from './guideSet.ts'

/** What a grid is drawn through: the camera's matrix, the image's size and pixel ratio, the jitter
 *  and size of the scene depth (`writeGridView`). */
export type GridViewOf = {
  camera: { viewProjection: ArrayLike<number> }
  size: readonly number[]
  pixelRatio: number
  jitter: ArrayLike<number>
  scene: ArrayLike<number> | undefined
}

/** Premultiplied, over what is drawn. */
const GRID_OVER: GPUBlendState = { color: OVER, alpha: OVER }

/**
 * The grids' programs — the scene's, tested against its depth, and the foreground's, in the pass
 * that holds the foreground's own depth, which it neither tests nor writes —, each compiled off
 * the frame and swapped in (`swappedPipeline`), and their group layout.
 */
function createGridPrograms(device: GPUDevice, gate: LandingGate) {
  const label = `${GUIDE_PASS} grid`
  const module = device.createShaderModule({ label, code: GRID_WGSL })
  const layout = device.createBindGroupLayout({
    label,
    entries: [
      computeBufferEntry(0, 'uniform', GPUShaderStage.FRAGMENT),
      computeTextureEntry(1, 'depth', '2d', GPUShaderStage.FRAGMENT),
    ],
  })
  const pipelineLayout = device.createPipelineLayout({ bindGroupLayouts: [layout] })
  const made = preparedPipelines(
    (front: boolean) =>
      preparedPipeline(device, {
        label: `${label}${front ? ' foreground' : ''}`,
        layout: pipelineLayout,
        vertex: { module, entryPoint: FULLSCREEN_ENTRY },
        fragment: {
          module,
          entryPoint: front ? 'gridForeground' : 'gridMain',
          targets: [{ format: 'rgba8unorm', blend: GRID_OVER }],
        },
        primitive: UNCULLED_TRIANGLES,
        depthStencil: front
          ? { format: DEPTH_FORMAT, depthWriteEnabled: false, depthCompare: 'always' }
          : undefined,
      }),
    Number,
  )
  return {
    layout,
    /** The program of the scene's grids, or the foreground's, none while it compiles. */
    program: (front: boolean) => swappedPipeline(device, made.of(front), gate),
    /** The scene's program started once a grid is held; asked, where one is `shown`, for the
     *  session's first image, which waits for it (`askedWhileLoading`). */
    ask: (shown: boolean) => {
      const scene = made.of(false)
      if (scene.ready) return
      if (shown) askedWhileLoading(device, scene)
      else scene.start()
    },
  }
}

/** One grid's uniform, written each image it is drawn, and its group for each scene depth. */
function createGridBuffers(device: GPUDevice, layout: GPUBindGroupLayout) {
  const uniform = uniformBuffer(device, `${GUIDE_PASS} grid`, GRID_UNIFORM_FLOATS * 4)
  const view = new Float32Array(GRID_UNIFORM_FLOATS)
  const groups = new WeakMap<GPUTextureView, GPUBindGroup>()
  return {
    /** `grid` written for the view `of`, and its group over `depth`. */
    prepare(grid: HeldEntry, depth: GPUTextureView, of: GridViewOf) {
      let group = groups.get(depth)
      if (!group) {
        group = device.createBindGroup({
          layout,
          entries: sequentialEntries([{ buffer: uniform }, depth]),
        })
        groups.set(depth, group)
      }
      writeGridView(
        view,
        of.camera.viewProjection,
        grid.matrix,
        of.size,
        of.pixelRatio,
        grid.grid!,
        of.jitter,
        of.scene,
      )
      device.queue.writeBuffer(uniform, 0, view)
      return group
    },
    bytes: uniform.size,
    dispose: () => uniform.destroy(),
  }
}

/** Each grid's buffers, made at its first image and given back once no set holds it (`sweep`). */
function createGridBuffersByGrid(device: GPUDevice, layout: GPUBindGroupLayout) {
  const buffers = new Map<HeldEntry, ReturnType<typeof createGridBuffers>>()
  return {
    of(grid: HeldEntry) {
      let made = buffers.get(grid)
      if (!made) buffers.set(grid, (made = createGridBuffers(device, layout)))
      return made
    },
    sweep() {
      for (const [grid, made] of buffers)
        if (!grid.group.grids.has(grid)) {
          made.dispose()
          buffers.delete(grid)
        }
    },
    get bytes() {
      let bytes = 0
      for (const made of buffers.values()) bytes += made.bytes
      return bytes
    },
    dispose() {
      for (const made of buffers.values()) made.dispose()
      buffers.clear()
    },
  }
}

/** The grids a pass draws: their programs and their buffers (`createGridBuffersByGrid`). */
export function createGridLayer(device: GPUDevice, gate: LandingGate) {
  const programs = createGridPrograms(device, gate)
  const buffers = createGridBuffersByGrid(device, programs.layout)
  /** Each shown grid's group this image, in order: nothing allocated past the first. */
  const groups: GPUBindGroup[] = []
  let count = 0,
    front = false
  /** The grid `grid` prepared for the view `of` over `depth`, where it is shown. */
  const prepare = (grid: HeldEntry, depth: GPUTextureView, of: GridViewOf) => {
    if (grid.visible) groups[count++] = buffers.of(grid).prepare(grid, depth, of)
  }
  /** The grids prepared last, drawn into `pass` with the program of their layer. */
  const draw = (pass: GPURenderPassEncoder) => {
    pass.setPipeline(programs.program(front)!)
    for (let k = 0; k < count; k++) {
      pass.setBindGroup(0, groups[k]!)
      pass.draw(3)
    }
  }
  return {
    ask: programs.ask,
    /**
     * The shown grids of the layer `layer` of `guides` — every view's, then those of `camera` —
     * prepared for the view `of` over `depth`: how many are shown, and what draws them into the
     * layer's pass, none while their program compiles.
     */
    prepare(
      guides: GuideSet,
      camera: object | undefined,
      layer: boolean,
      depth: GPUTextureView,
      of: GridViewOf,
    ) {
      count = 0
      front = layer
      for (const grid of guides.grids(layer) ?? []) prepare(grid, depth, of)
      if (camera) for (const grid of guides.grids(layer, camera) ?? []) prepare(grid, depth, of)
      return { shown: count, draw: count && programs.program(layer) ? draw : undefined }
    },
    /** The buffers of the grids no set holds any more given back. */
    sweep: buffers.sweep,
    get bytes() {
      return buffers.bytes
    },
    dispose: buffers.dispose,
  }
}
