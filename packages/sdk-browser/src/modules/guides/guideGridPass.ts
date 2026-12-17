import { OVER } from '../../materials/surface/materialBlending.ts'
import { preparedPipeline, UNCULLED_TRIANGLES } from '../../lighting/deferred/fullscreen.ts'
import {
  askedWhileLoading,
  swappedPipeline,
  type LandingGate,
} from '../../lighting/deferred/compileLedger.ts'
import { GUIDE_GRID_PASS } from '../../diagnostic/time/stage/passLabels.ts'
import {
  computeBufferEntry,
  computeTextureEntry,
  sequentialEntries,
} from '../../gpu/core/computeBindings.ts'
import { preparedPipelines } from '../../gpu/core/preparedPipelines.ts'
import { uniformBuffer } from '../../gpu/core/uniformBlock.ts'
import { DISPLAY_LIGHT_FORMAT } from '../../scene/targetFormats.ts'
import { loadedColourTarget } from '../../gpu/core/passTargets.ts'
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
 * The grids' programs — the scene's, tested against its depth, and the foreground's, hidden by
 * nothing —, each drawn over the display seen as light (`DISPLAY_LIGHT_FORMAT`), so that a line's
 * share of a pixel is a share of its light, compiled off the frame and swapped in
 * (`swappedPipeline`), and their group layout.
 */
function createGridPrograms(device: GPUDevice, gate: LandingGate) {
  const label = GUIDE_GRID_PASS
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
          targets: [{ format: DISPLAY_LIGHT_FORMAT, blend: GRID_OVER }],
        },
        primitive: UNCULLED_TRIANGLES,
      }),
    Number,
  )
  return {
    layout,
    /** The program of the scene's grids, or the foreground's, none while it compiles. */
    program: (front: boolean) => swappedPipeline(device, made.of(front), gate),
    /** The program of the layer `front` started once it holds a grid; asked, where one is
     *  `shown`, for the session's first image, which waits for it (`askedWhileLoading`). */
    ask: (front: boolean, shown: boolean) => {
      const program = made.of(front)
      if (program.ready) return
      if (shown) askedWhileLoading(device, program)
      else program.start()
    },
  }
}

/** One grid's uniform, written each image it is drawn, and its group for each scene depth. */
function createGridBuffers(device: GPUDevice, layout: GPUBindGroupLayout) {
  const uniform = uniformBuffer(device, GUIDE_GRID_PASS, GRID_UNIFORM_FLOATS * 4)
  const view = new Float32Array(GRID_UNIFORM_FLOATS)
  const groups = new WeakMap<GPUTextureView, GPUBindGroup>()
  return {
    /** `grid` written for the view `of`, and its group over `depth`; none where the view has no
     *  map onto its plane (seen edge on, or posed flat). */
    prepare(grid: HeldEntry, depth: GPUTextureView, of: GridViewOf) {
      const drawn = writeGridView(
        view,
        of.camera.viewProjection,
        grid.matrix,
        of.size,
        of.pixelRatio,
        grid.grid!,
        of.jitter,
        of.scene,
      )
      if (!drawn) return undefined
      let group = groups.get(depth)
      if (!group) {
        group = device.createBindGroup({
          layout,
          entries: sequentialEntries([{ buffer: uniform }, depth]),
        })
        groups.set(depth, group)
      }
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

const { target: gridTarget, descriptor: GRID } = loadedColourTarget(GUIDE_GRID_PASS)
/** A layer's grids where it has no group: none, allocated once. */
const NO_GRIDS: readonly HeldEntry[] = []

/** The grids a pass draws, each layer's in a pass of its own over the display seen as light, before
 *  the layer's other guides: their programs and their buffers (`createGridBuffersByGrid`). */
export function createGridLayer(device: GPUDevice, gate: LandingGate) {
  const programs = createGridPrograms(device, gate)
  const buffers = createGridBuffersByGrid(device, programs.layout)
  /** Each shown grid's group this image, in order: nothing allocated past the first. */
  const groups: GPUBindGroup[] = []
  const drew = { shown: false, drawn: false }
  let count = 0
  /** The grid `grid` prepared for the view `of` over `depth`, where it is shown and seen. */
  const prepare = (grid: HeldEntry, depth: GPUTextureView, of: GridViewOf) => {
    if (!grid.visible) return
    const group = buffers.of(grid).prepare(grid, depth, of)
    if (group) groups[count++] = group
  }
  return {
    ask: programs.ask,
    /**
     * The shown grids of the layer `front` of `guides` — every view's, then those of `camera` —
     * drawn for the view `of` over the scene `depth`, in a pass of their own: whether any is shown,
     * and whether they were drawn, none while their program compiles.
     */
    encode(
      encoder: GPUCommandEncoder,
      guides: GuideSet,
      camera: object | undefined,
      front: boolean,
      [depth, of]: readonly [GPUTextureView, GridViewOf, ...unknown[]],
    ) {
      count = 0
      for (const grid of guides.grids(front) ?? NO_GRIDS) prepare(grid, depth, of)
      if (camera)
        for (const grid of guides.grids(front, camera) ?? NO_GRIDS) prepare(grid, depth, of)
      // No group of a grid gone kept past this image.
      groups.length = count
      const program = count ? programs.program(front) : undefined
      drew.shown = count > 0
      drew.drawn = !!program
      if (!program) return drew
      const pass = encoder.beginRenderPass(GRID)
      pass.setPipeline(program)
      for (let k = 0; k < count; k++) {
        pass.setBindGroup(0, groups[k]!)
        pass.draw(3)
      }
      pass.end()
      return drew
    },
    /** An image begun over the display seen as light, `light`: the buffers of the grids no set
     *  holds any more given back. */
    begin(light: GPUTextureView) {
      gridTarget.view = light
      buffers.sweep()
    },
    /** The buffers of the grids no set holds any more given back. */
    sweep: buffers.sweep,
    /** The image's layers encoded: the display's view let go of, until the next image's. */
    end() {
      gridTarget.view = undefined as never
    },
    get bytes() {
      return buffers.bytes
    },
    dispose: buffers.dispose,
  }
}
