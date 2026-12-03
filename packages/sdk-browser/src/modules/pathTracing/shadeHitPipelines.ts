import { SHADE_BINDINGS, atlasLayoutEntries } from '../../gpu/bind/bindLayout.ts'
import {
  COMPUTE,
  computeBufferEntry,
  computeSamplerEntry,
  computeTextureEntry,
  computeUniformEntry,
} from '../../gpu/core/computeBindings.ts'
import { preparedPipelines } from '../../gpu/core/preparedPipelines.ts'
import {
  censusGate,
  classIdentity,
  classStands,
  graphClassOf,
  keepPrograms,
  programTextsOf,
} from '../../materials/graph/surfaceClasses.ts'
import { entryOf } from '../../../../math/src/sequence/counts.ts'
import { SHADE_UNIFORM_BYTES } from '../../visibility/shader/request.ts'
import { pipelineLayoutOf, preparedComputePipeline } from '../../lighting/deferred/fullscreen.ts'
import { PT_SHADE_ENTRY, PT_SHADE_PATHS, shadeHitProgram } from './shadeHitWgsl.ts'
import { PT_VIEW } from './viewWgsl.ts'

/** The bindings of the resolve's group 0 the hits' shade keeps: the maps' pools and page tables, their sampler, the image's uniform and the surfaces' records. */
export const PT_SHADE_RESOURCE_BINDINGS: ReadonlySet<number> = new Set([
  ...SHADE_BINDINGS.color.lanes,
  SHADE_BINDINGS.color.pages,
  SHADE_BINDINGS.sampler,
  SHADE_BINDINGS.uniform,
  ...SHADE_BINDINGS.data.lanes,
  SHADE_BINDINGS.data.pages,
  SHADE_BINDINGS.material,
])

/** The layouts of the shade's two groups: the resolve's resources it keeps (group 0, the entries of the resolve's own group of the same bindings) and the paths' (group 1: the parameters,
 *  the queue, the hits and the materials, and where the view's pixels hold several closures, `weighted`, the paths' states and the lights). */
function shadeLayouts(device: GPUDevice, weighted: boolean) {
  const b = SHADE_BINDINGS
  const resources = device.createBindGroupLayout({
    label: 'Trillion3D path tracer hit shade resources',
    entries: [
      ...atlasLayoutEntries(b.color, COMPUTE),
      computeSamplerEntry(b.sampler, 'filtering'),
      computeUniformEntry(b.uniform, { minBindingSize: SHADE_UNIFORM_BYTES }),
      ...atlasLayoutEntries(b.data, COMPUTE),
      computeTextureEntry(b.material, 'uint', '2d-array'),
    ],
  })
  const paths = device.createBindGroupLayout({
    label: 'Trillion3D path tracer hit shade paths',
    entries: [
      computeUniformEntry(PT_SHADE_PATHS.view, {
        hasDynamicOffset: true,
        minBindingSize: PT_VIEW.words * 4,
      }),
      computeBufferEntry(PT_SHADE_PATHS.queue, 'storage'),
      computeBufferEntry(PT_SHADE_PATHS.hits, 'read-only-storage'),
      computeBufferEntry(PT_SHADE_PATHS.materials, 'storage'),
      // The choice among closures reads the ray's direction and the lights' energy table.
      ...(weighted
        ? [
            computeBufferEntry(PT_SHADE_PATHS.states, 'read-only-storage'),
            computeBufferEntry(PT_SHADE_PATHS.lights, 'read-only-storage'),
          ]
        : []),
    ],
  })
  return [resources, paths] as const
}

/**
 * THE PIPELINES OF THE SHADE OF THE HITS, one for each class of surfaces (`shadeHitProgram`): the layouts of the two groups (`shadeLayouts`), and for a class key the pipeline that shades
 * the hits of that class, its features the resolve's overrides, the module of a graph's program shared by every class of the program, each prepared off the frame. A class let go,
 * or whose key another class took, leaves the set at its next prune, and the module of its program with the last class of it (`prune`).
 */
const hitShadePipelinesMade = (device: GPUDevice, weighted: boolean, copies = false) => {
  const layouts = shadeLayouts(device, weighted)
  const layout = pipelineLayoutOf(device, layouts)
  const plain = device.createShaderModule({
    label: 'Trillion3D path tracer hit shade',
    code: shadeHitProgram(undefined, weighted),
  })
  // By the graph program's text: every class of the program shares its module.
  const graphModules = new Map<string, GPUShaderModule>()
  const moduleOf = (key: number) => {
    const graph = graphClassOf(key)
    if (!graph) return plain
    const { compiled } = graph.program
    let module = graphModules.get(compiled.key)
    if (!module)
      graphModules.set(
        compiled.key,
        (module = device.createShaderModule({
          label: 'Trillion3D path tracer hit shade graph',
          code: shadeHitProgram(compiled, weighted, copies),
        })),
      )
    return module
  }
  const classes = preparedPipelines((key: number) => {
    const graph = graphClassOf(key)
    const constants: Record<string, number> = {
      CLASS_KEY: graph?.features ?? key,
      HIT_CLASS: key,
      FEEDBACK: 0,
      EMISSIVE_AO: 0,
    }
    if (graph) constants.CLASS_BIN = key
    return preparedComputePipeline(
      device,
      { layout, compute: { module: moduleOf(key), entryPoint: PT_SHADE_ENTRY, constants } },
      graph,
    )
  }, classIdentity)
  const prune = () => {
    classes.prune(classStands)
    keepPrograms(graphModules, programTextsOf(classes.keys(), new Set()))
  }
  return { layouts, weighted, of: classes.of, prune }
}

type HitShades = ReturnType<typeof hitShadePipelinesMade>
/** The sets of the shade each device made (`shadePipelinesFor`), by the view's closures and its
 *  hits' copies, and the gate they are pruned behind (`censusGate`). */
const madeOn = new WeakMap<GPUDevice, { sets: Map<number, HitShades>; due: () => boolean }>()
const noShades = () => ({ sets: new Map<number, HitShades>(), due: censusGate() })

/** The shade's pipelines for a view whose pixels hold several closures or not (`weighted`) — the
 *  shade of a hit then chooses one closure of its material and writes the weight of the choice
 *  beside the record (`ptHitMaterialStride`) —, its hits carrying a copy's words or not (`copies`,
 *  `ptHitBytes`) — a graph that reads what a copy carries reads them (`shadeHitProgram`'s
 *  `copies`), every other the same program as the plain set's —: four sets, each made once a
 *  device. */
export function shadePipelinesFor(device: GPUDevice, weighted: boolean, copies: boolean) {
  const { sets } = entryOf(madeOn, device, noShades)
  const variant = Number(weighted) | (Number(copies) << 1)
  let set = sets.get(variant)
  if (!set) sets.set(variant, (set = hitShadePipelinesMade(device, weighted, copies)))
  return set
}

/** The plain set: a view of one closure a pixel, its hits carrying no copy's words. */
export const hitShadePipelinesOf = (device: GPUDevice) => shadePipelinesFor(device, false, false)

/** The classes let go since the sets `device` made were last pruned leave them, the modules of
 *  their programs with the last class of each: asked at each frame entry
 *  (`../../frame/loop/framePipelines.ts`), whether the tracer runs or not, read only once a census
 *  was taken since. */
export function pruneHitShades(device: GPUDevice) {
  const made = madeOn.get(device)
  if (made?.due()) for (const set of made.sets.values()) set.prune()
}

/** The path tracing module stopped (`passSlot.release`): every set of the shade `device` made let
 *  go, made again by the first image that traces once it starts. */
export const forgetHitShades = (device: GPUDevice) => void madeOn.delete(device)
