import {
  computeBufferEntry,
  computeSamplerEntry,
  computeStorageTextureEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import { hasTextureFormatsTier2 } from '../../gpu/core/textureFormatsTier.ts'
import { startedComputeStagesOver } from '../../gpu/core/computeStages.ts'
import { oncePerDeviceKey } from '../../gpu/core/oncePerDevice.ts'
import { programSwapped, type LandingGate } from '../deferred/compileLedger.ts'
import { ProgramSet } from '../deferred/programSet.ts'
import { appendAll } from '../../../../math/src/sequence/lists.ts'
import { groupWidth, groupWidthConstants } from '../../gpu/dispatch/grid.ts'
import { ALLOCATE_ENTRIES, ALLOCATE_SHADER, LISTS_SHADER } from './allocateWgsl.ts'
import { ALLOCATE_ORDERED_SHADER, SETTLE_ENTRY } from './allocateOrderedWgsl.ts'
import { CLIP_BLOCKS_BYTES } from './clipmapBlock.ts'
import { COMPOSE_ENTRY, composeShader } from './composeWgsl.ts'
import { COVERAGE_ENTRY, coverageShader } from './coverageWgsl.ts'
import {
  CULL_BLOCK,
  CULL_CLIPMAP_SHADER,
  CULL_ENTRIES,
  CULL_GRID_SHADER,
  GRID_TILES_SHADER,
} from './cullWgsl.ts'
import { FILL_SHADER, MIP_BLOCKS_BYTES, MIP_ENTRIES, mipShader } from './mipWgsl.ts'
import { OBJECT_GRID_ENTRY, OBJECT_GRID_SHADER } from './objectGridWgsl.ts'
import { sceneLayoutEntries } from './sceneBindings.ts'

/**
 * THE LAYOUTS AND PIPELINES OF THE WORLD FIELD'S PASSES, made once, each pipeline compiled
 * off the frame and started at once; a frame updates the field only when every one is ready. A pass
 * that reads the meshes' fields has the scene's group first and its own after; the blocks of a
 * cache's clipmaps, and those of a mip step's, are read as one array at a dynamic offset, the
 * culling's block alone at its own. The page atlas is bound as a
 * storage texture (composition, coverage), a sampled texture and its sampler (the mip), where the
 * device allows (`../../gpu/core/textureFormatsTier.ts`), else as a buffer of bytes.
 */

const ro = 'read-only-storage'
const rw = 'storage'
const ATLAS_FORMAT = 'r8unorm'
const dynamic = (bytes: number) =>
  computeUniformEntry(0, { hasDynamicOffset: true, minBindingSize: bytes })

type MakeLayout = (entries: GPUBindGroupLayoutEntry[]) => GPUBindGroupLayout

/** The layouts of the scene's group and of the passes that cull. */
function cullLayouts(layout: MakeLayout, clip: number) {
  return {
    scene: layout(sceneLayoutEntries()),
    cull: layout([
      dynamic(CULL_BLOCK.words * 4),
      computeBufferEntry(1, ro),
      computeBufferEntry(2, rw),
      computeBufferEntry(3, rw),
    ]),
    tiles: layout([
      dynamic(clip),
      computeBufferEntry(1, ro),
      computeBufferEntry(2, rw),
      computeBufferEntry(3, rw),
    ]),
    grid: layout([
      dynamic(clip),
      computeBufferEntry(1, ro),
      computeBufferEntry(2, ro),
      computeBufferEntry(3, rw),
      computeBufferEntry(4, rw),
    ]),
  }
}

/** The layouts of the passes over the page tables and the atlas. */
function pageLayouts(layout: MakeLayout, clip: number, textured: boolean) {
  return {
    allocate: layout([
      dynamic(clip),
      computeBufferEntry(1, rw),
      computeStorageTextureEntry(2, 'r32uint', 'read-write', '3d'),
      computeStorageTextureEntry(3, 'r32uint', 'write-only', '3d'),
      computeTextureEntry(4, 'uint', '3d'),
      computeBufferEntry(5, rw),
      computeBufferEntry(6, rw),
      computeBufferEntry(7, ro),
    ]),
    lists: layout([
      dynamic(clip),
      computeBufferEntry(1, rw),
      computeBufferEntry(2, rw),
      computeBufferEntry(3, rw),
      computeBufferEntry(4, rw),
    ]),
    compose: layout([
      dynamic(clip),
      computeBufferEntry(1, ro),
      computeBufferEntry(2, ro),
      textured
        ? computeStorageTextureEntry(3, ATLAS_FORMAT, 'read-write', '3d')
        : computeBufferEntry(3, rw),
      computeTextureEntry(4, 'uint', '3d'),
      computeTextureEntry(5, 'uint', '3d'),
    ]),
    coverage: layout([
      dynamic(clip),
      computeBufferEntry(1, ro),
      computeBufferEntry(2, ro),
      textured
        ? computeStorageTextureEntry(3, ATLAS_FORMAT, 'read-only', '3d')
        : computeBufferEntry(3, rw),
      computeTextureEntry(4, 'uint', '3d'),
      computeStorageTextureEntry(5, 'r32uint', 'read-write', '3d'),
      ...(textured ? [computeBufferEntry(6, rw)] : []),
    ]),
    objectGrid: layout([
      dynamic(clip),
      computeBufferEntry(1, ro),
      computeBufferEntry(2, ro),
      computeBufferEntry(3, rw),
      computeTextureEntry(4, 'uint', '3d'),
      computeTextureEntry(5, 'uint', '3d'),
    ]),
  }
}

/** The layouts of the coarse mip and of the page table fill. */
function mipLayouts(layout: MakeLayout, textured: boolean) {
  return {
    mip: layout([
      dynamic(MIP_BLOCKS_BYTES),
      computeTextureEntry(1, 'uint', '3d'),
      textured ? computeTextureEntry(2, 'float', '3d') : computeBufferEntry(2, ro),
      computeTextureEntry(3, 'unfilterable-float', '3d'),
      computeStorageTextureEntry(4, 'r32float', 'write-only', '3d'),
      ...(textured ? [computeSamplerEntry(5)] : []),
    ]),
    fill: layout([computeStorageTextureEntry(0, 'r32uint', 'write-only', '3d')]),
  }
}

/** The layouts of the passes' own groups. */
function passLayouts(device: GPUDevice, textured: boolean) {
  const layout: MakeLayout = (entries) => device.createBindGroupLayout({ entries })
  const clip = CLIP_BLOCKS_BYTES
  return {
    ...cullLayouts(layout, clip),
    ...pageLayouts(layout, clip, textured),
    ...mipLayouts(layout, textured),
  }
}

/** The stages of the passes. */
export type StageKey =
  | 'cull'
  | 'tiles'
  | 'grid'
  | 'allocate'
  | 'lists'
  | 'compose'
  | 'coverage'
  | 'objectGrid'
  | 'mip'
  | 'fill'

type PassLayouts = ReturnType<typeof passLayouts>

/** The name the passes' compiles are followed under (`programSwapped`), and their labels' head. */
const LABEL = 'Trillion3D world field'

/** The compiled stages of one pass: `entries` of `code` over the groups `groups`. */
const stagesOf = (
  device: GPUDevice,
  label: string,
  groups: GPUBindGroupLayout[],
  code: string,
  entries: string[],
  constants?: Record<string, number>,
) => startedComputeStagesOver(device, `${LABEL} ${label}`, groups, code, entries, constants)

/** The stages of every pass but the object grid's; `ordered`, the pages are given in the order of their tiles. */
function passStages(device: GPUDevice, layouts: PassLayouts, textured: boolean, ordered: boolean) {
  const stages = stagesOf.bind(null, device)
  return {
    cull: stages('culling to clipmaps', [layouts.scene, layouts.cull], CULL_CLIPMAP_SHADER, [
      CULL_ENTRIES.clipmap,
    ]),
    tiles: stages('tiles', [layouts.tiles], GRID_TILES_SHADER, [CULL_ENTRIES.tiles]),
    grid: stages('culling grid', [layouts.scene, layouts.grid], CULL_GRID_SHADER, [
      CULL_ENTRIES.grid,
    ]),
    allocate: stages(
      'page allocation',
      [layouts.scene, layouts.allocate],
      ordered ? ALLOCATE_ORDERED_SHADER : ALLOCATE_SHADER,
      ordered ? [ALLOCATE_ENTRIES.allocate, SETTLE_ENTRY] : [ALLOCATE_ENTRIES.allocate],
    ),
    lists: stages(
      'page lists',
      [layouts.lists],
      LISTS_SHADER,
      [
        ALLOCATE_ENTRIES.init,
        ALLOCATE_ENTRIES.updateArgs,
        ALLOCATE_ENTRIES.composeArgs,
        ALLOCATE_ENTRIES.returnArgs,
        ALLOCATE_ENTRIES.returnPages,
      ],
      groupWidthConstants(groupWidth(device.limits)),
    ),
    compose: stages('composition', [layouts.scene, layouts.compose], composeShader(textured), [
      COMPOSE_ENTRY,
    ]),
    coverage: stages('page coverage', [layouts.scene, layouts.coverage], coverageShader(textured), [
      COVERAGE_ENTRY,
    ]),
    mip: stages('coarse mip', [layouts.mip], mipShader(textured), [MIP_ENTRIES.propagate]),
    fill: stages('page table fill', [layouts.fill], FILL_SHADER, [MIP_ENTRIES.fill]),
  }
}

/** The passes' layouts and compiled stages; every stage of every pass is one set to the ledger
 *  (`ProgramSet`, `../deferred/compileLedger.ts` `programSwapped`), so an image drawn without the
 *  field while they compile is drawn again once they all land, not once a pass (`./scene.ts`). */
function createGlobalPipelines(device: GPUDevice, ordered: boolean) {
  const textured = hasTextureFormatsTier2(device)
  const layouts = passLayouts(device, textured)
  const pipelines = passStages(device, layouts, textured, ordered)
  // Listed once, the object grid's stage added as it is made: the set walks the list at every image while a stage
  // compiles, allocating nothing.
  const programs = Object.values(pipelines).flatMap((set) => set.programs)
  const whole = new ProgramSet(LABEL, programs)
  // A compiled stage never stops being one: once all are, the answer is kept till a stage is added.
  let landed = false
  // The object grid's stage is started ahead where the session's surface atlas, which reads the grid, holds imprints
  // (`startDistanceFieldPrograms`), else from the first frame a pass reads the grid; never for a field none does.
  let grid: ReturnType<typeof stagesOf> | undefined
  const gridStage = () => {
    if (!grid) {
      grid = stagesOf(
        device,
        'object grid',
        [layouts.scene, layouts.objectGrid],
        OBJECT_GRID_SHADER,
        [OBJECT_GRID_ENTRY],
      )
      appendAll(programs, grid.programs)
      landed = false
    }
    return grid
  }
  return {
    layouts,
    pipelines,
    /** Whether `settlePages` gives the pages after `allocatePages` marked them (`allocateOrderedWgsl.ts`). */
    ordered,
    /** Starts compiling the object grid's stage, once. */
    wantObjectGrid() {
      gridStage()
    },
    /** The compiled pipeline of `entry` in the stage `key`. */
    stage: (key: StageKey, entry: string) =>
      (key === 'objectGrid' ? gridStage() : pipelines[key]).pipelineOf(entry),
    /** Whether every stage made is compiled, all swapped in as one set while one is not (`programSwapped`): the
     *  session's first image waits for them, a page's read too, and their landing tells `gate` once. The object grid's
     *  is of the set once made. */
    swapped: (gate: LandingGate) => landed || (landed = programSwapped(device, whole, gate)),
    /** Whether every stage made is compiled: a pure read, it starts nothing. */
    get ready() {
      return landed || whole.ready
    },
  }
}

const pipelinesByOrder = oncePerDeviceKey(createGlobalPipelines)

/** The passes' layouts and stages on `device`, made once a device (`oncePerDeviceKey`), those of a reference, whose pages are given
 *  in the order of their tiles (`ordered`, #1573), beside a play's: started with what no frame waits for where
 *  the session's scene will be one of fields (`./frame.ts` `startDistanceFieldPrograms`), else by its scene's
 *  making; every scene of the device's finds them, compiled or compiling. */
export const globalPipelinesOf = (device: GPUDevice, ordered = false) =>
  pipelinesByOrder(device, ordered)

export type GlobalPipelines = ReturnType<typeof createGlobalPipelines>
