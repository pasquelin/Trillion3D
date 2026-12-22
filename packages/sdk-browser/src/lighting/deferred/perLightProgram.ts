/**
 * THE LIT PROGRAM'S PER-LIGHT PASSES (`shadowOnePassProjection` or `clusteredDeferredShading` false): the batched local pass without
 * the shadowed lights (`localPassWgsl`, the loop `unbatched`) and the per-light draw, a pipeline
 * for each class of tile, made at the first frame that takes the path: the program of a scene that never
 * does compiles neither. The draw is `perLightPassWgsl` (its shadow its layer of the light's mask, its group layout the program's own,
 * `perLightLayoutEntries`), or, where the lights are projected in the one pass (`PerLightLights.mask` absent), the local lights' pass
 * for one light (the loop `one`, its shadow its lane of the packed mask, over the local pass's layout and the light's record,
 * `oneLightLayoutEntries`). The frame's entry swaps them in (`swappedIn`): asked before the session's first image, started after it,
 * no frame held, the lit image lighting every local light by the batched loop until they land (`drawLights`); a bounce program's are
 * started whenever asked, no image waiting for them, the first one included (#1677).
 */
import { wgslModule } from '../../../../math/src/wgsl/assemble.ts'
import type { WgslDecl } from '../../../../math/src/wgsl/decl.ts'
import {
  PER_LIGHT_RECORD_AT,
  recordOffset,
} from '../shadows/pagedShadow/projection/perLightRecord.ts'
import type { PerLightLights } from '../../modules/shadows/engine.ts'
import type { ContractKey } from './contractCuts.ts'
import { preparedPipeline, type PreparedPipeline } from './fullscreen.ts'
import { compiledOrStarted, compiledOrSwapped, type LandingGate } from './compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import { oneLightLayoutEntries, perLightLayoutEntries } from './layoutEntries.ts'
import { localPassWgsl } from './lightPassWgsl.ts'
import { PER_LIGHT_ENTRY, perLightPassWgsl } from './perLightPassWgsl.ts'
import { drawTileClasses, lightPipelineDescriptor } from './tilePass.ts'
import { TILE_CLASS_NAMES, TILE_CLASSES, type TileClass } from './tileClass.ts'

/** A pass's pipelines, one for each class of tile. */
type ClassPipelines = PreparedPipeline<GPURenderPipeline>[]

/** What the per-light passes are made for: the program's key, the classes it holds code for, whether its surfaces carry lobes,
 *  whether it reads the light profiles and holds contact shadow code, the program's label and its local pass's group layout. */
export interface PerLightSources {
  key: ContractKey
  classes: readonly TileClass[]
  lobes: boolean
  profiled: boolean
  contact: boolean
  /** Whether the draw reads the volumes' shadows (`ContractKey.volumeShadow`). */
  volume: boolean
  label: string
  localLayout: GPUBindGroupLayout
}

/** A pipeline for each class of tile of the pass `wgsl` writes, the entry `entry` over `groupLayout`; the
 *  classes the program holds no code for use the highest it holds (`moduleOfClass`). */
function classPipelines(
  device: GPUDevice,
  { classes, label, toon }: Pick<PerLightSources, 'classes' | 'label'> & { toon: boolean },
  wgsl: (tileClass: TileClass) => WgslDecl,
  entry: string,
  groupLayout: GPUBindGroupLayout,
  name: string,
): ClassPipelines {
  const modules = classes.map((tileClass) => {
    const named = `${label}_${name}_${TILE_CLASS_NAMES[tileClass]}`
    return device.createShaderModule({ label: named, code: wgslModule(wgsl(tileClass)) })
  })
  return TILE_CLASSES.map((tileClass) =>
    preparedPipeline(
      device,
      lightPipelineDescriptor(
        device,
        modules,
        groupLayout,
        entry,
        `${label}_${name}`,
        tileClass,
        toon ? { writes: true } : undefined,
      ),
    ),
  )
}

/** Whether every pipeline of `set` is compiled: a pure read. */
function allCompiled(set: ClassPipelines) {
  for (let k = 0; k < set.length; k++) if (!set[k].ready) return false
  return true
}

/** Whether every pipeline of `set` is compiled, each that is not swapped in (`compiledOrSwapped`) — or, `ahead`, started whether or not
 *  the session showed its first image (`compiledOrStarted`) —, the lit program's landing told once it lands: every one is walked, none
 *  left unasked behind a missing one. */
function swappedSet(device: GPUDevice, set: ClassPipelines, landing: LandingGate, ahead: boolean) {
  const swap = ahead ? compiledOrStarted : compiledOrSwapped
  let compiled = true
  for (let k = 0; k < set.length; k++)
    if (!swap(device, set[k], landing, CAUSE.litProgram)) compiled = false
  return compiled
}

/** The pipelines of `set` that are compiled, by class, in `into`: written in place, cut to the
 *  set's count — emptied by `length = 0`, it gave its store back and the next write made one, at each
 *  image. */
function compiledOf(set: ClassPipelines, into: (GPURenderPipeline | undefined)[]) {
  for (let k = 0; k < set.length; k++) into[k] = set[k].get()
  if (into.length !== set.length) into.length = set.length
  return into
}

/** Sets light `i`'s record at its offset in `group`, and the scissor to the pixels the light reaches. */
function scissorToLight(
  pass: GPURenderPassEncoder,
  group: GPUBindGroup,
  perLight: PerLightLights,
  i: number,
) {
  const { ints } = perLight
  const at = i * (perLight.stride / 4) + PER_LIGHT_RECORD_AT.rect
  pass.setBindGroup(0, group, recordOffset(perLight.offsets, i))
  pass.setScissorRect(ints[at], ints[at + 1], ints[at + 2] - ints[at], ints[at + 3] - ints[at + 1])
}

/** The group layouts of the per-light passes, made with the pipelines that use them, at the first frame that takes the path: the
 *  per-light draw's (`perLight`), and the one-light local pass's, the lights reading the packed mask (`one`). */
function perLightLayouts(device: GPUDevice, sources: PerLightSources) {
  const { key, lobes, profiled, contact, volume } = sources
  let layout: GPUBindGroupLayout | undefined, oneLayout: GPUBindGroupLayout | undefined
  return {
    perLight: () =>
      (layout ??= device.createBindGroupLayout({
        entries: perLightLayoutEntries(lobes, profiled, contact, volume),
      })),
    one: () =>
      (oneLayout ??= device.createBindGroupLayout({
        entries: oneLightLayoutEntries(lobes, profiled, contact, !!key.sampled, volume),
      })),
  }
}

/** The per-light passes' pipelines, a set by class each, made at its first ask: the batched local pass's without the shadowed lights
 *  (`unbatched`), and the draws' (`draws`), the one-light local pass's where `packed`, else the per-light draw's. `compiled` reads
 *  whether the sets the draws of `packed` need are made and compiled: a pure read, none made, asked nor started. */
function perLightSets(
  device: GPUDevice,
  sources: PerLightSources,
  layouts: ReturnType<typeof perLightLayouts>,
) {
  const { key, classes, label } = sources
  const of = (
    wgsl: (tileClass: TileClass) => WgslDecl,
    entry: string,
    groupLayout: GPUBindGroupLayout,
    name: string,
  ) =>
    classPipelines(device, { classes, label, toon: !!key.toonData }, wgsl, entry, groupLayout, name)
  let unbatched: ClassPipelines | undefined,
    lights: ClassPipelines | undefined,
    one: ClassPipelines | undefined
  return {
    unbatched: () =>
      (unbatched ??= of(
        (c) => localPassWgsl(key, c, { loop: 'unbatched' }),
        'localMain',
        sources.localLayout,
        'LOCAL_UNBATCHED',
      )),
    draws: (packed: boolean) =>
      packed
        ? (one ??= of(
            (c) => localPassWgsl(key, c, { loop: 'one' }),
            'localMain',
            layouts.one(),
            'LOCAL_ONE',
          ))
        : (lights ??= of(
            (c) => perLightPassWgsl(key, c),
            PER_LIGHT_ENTRY,
            layouts.perLight(),
            'PER_LIGHT',
          )),
    compiled(packed: boolean) {
      const draws = packed ? one : lights
      return !!unbatched && !!draws && allCompiled(unbatched) && allCompiled(draws)
    },
  }
}

/** The per-light passes of a lit program (`createLitProgram`). */
export function createPerLightProgram(device: GPUDevice, sources: PerLightSources) {
  const layouts = perLightLayouts(device, sources),
    sets = perLightSets(device, sources, layouts)
  const compiledBatched: (GPURenderPipeline | undefined)[] = [],
    compiledLights: (GPURenderPipeline | undefined)[] = [],
    compiledOne: (GPURenderPipeline | undefined)[] = []
  return {
    /** The group layout of the per-light draw. */
    get layout() {
      return layouts.perLight()
    },
    /** The group layout of the one-light local pass (the lights read the packed mask). */
    get oneLayout() {
      return layouts.one()
    },
    /** Whether the passes' pipelines are compiled — the batched local pass's and the draws', those that read the packed mask where
     *  `packed` —, a pure read: none made, asked nor started. The frame that finds them missing lights every local light by the batched
     *  loop (`drawLights`). */
    ready: sets.compiled,
    /** Whether the passes' pipelines are compiled; each that is not is swapped in (`compiledOrSwapped`): asked before the session's first
     *  image, which waits for it, started after it, no frame held, `landing` told once it lands. `ahead`, a program no image waits for
     *  (the bounce's, #1677): started before the first image too (`compiledOrStarted`). Asked by the frame's entry for the
     *  program the frame binds (`askPerLight`). */
    swappedIn(packed: boolean, landing: LandingGate, ahead = false) {
      const batch = swappedSet(device, sets.unbatched(), landing, ahead)
      return swappedSet(device, sets.draws(packed), landing, ahead) && batch
    },
    /** The compiled pipelines of the batched local pass without the per-light lights, by class. */
    unbatchedLocal: () => compiledOf(sets.unbatched(), compiledBatched),
    /** Draws light `i` of `perLight` into `pass`, over the tiles `draws` lists: the light's record at its
     *  offset in `group`, the pixels the light reaches the only ones drawn. Returns the draws made. */
    drawLight(
      pass: GPURenderPassEncoder,
      group: GPUBindGroup,
      draws: GPUBuffer,
      perLight: PerLightLights,
      i: number,
    ) {
      scissorToLight(pass, group, perLight, i)
      const packed = !perLight.mask
      return drawTileClasses(
        pass,
        compiledOf(sets.draws(packed), packed ? compiledOne : compiledLights),
        draws,
      )
    },
  }
}

/** The per-light passes of a lit program. */
export type PerLightProgram = ReturnType<typeof createPerLightProgram>
