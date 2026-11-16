import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import type { CompileOptions, CompiledGraph } from './compile.ts'
import { families } from '../../session/host/families.ts'
import { track, trackSwapped } from '../../lighting/deferred/compileLedger.ts'
import { CAUSE } from '../../diagnostic/why/names.ts'
import type { WebgpuPagesRuntime } from '../../frame/backend/runtime.ts'
import type { DrawSource } from '../../geometry/selection/drawSource.ts'

/**
 * THE ONE DOOR TO THE MATERIAL GRAPH'S COMPILER for the passes that compile a graph they draw: a
 * surface's program (`surfaceProgram.ts`), the image's pass (`postProgram.ts`), the light function's
 * atlas (`graphSlot.ts`), the fog's voxels (`voxelGraph.ts`), the heterogeneous volumes
 * (`liveShadingState.ts`) and the decals (`decalProgram.ts`). None of them imports the compiler
 * (`compile.ts`): it is the code of the `materialGraph` family (`graphCode.ts`,
 * `../../session/host/families.ts`), which a page whose scene holds no graph never downloads.
 *
 * Every compile runs inside `compileKept` (`kept.ts`), which keeps what a compile threw as the graph's
 * refusal for its shape: no compile is reached while the compiler is absent (`compilerAbsent`) — on
 * its way, or its round refused and the pause before the next running. A family's refusal is never a
 * graph's: nothing is kept nor named of the graph, drawn meanwhile as one with no graph is, and the
 * round that lands compiles it. The surfaces wait for the round under way where they are first read
 * — the preparation (`graphsArriving`, `../../frame/prepare/preparePages.ts`), an object joining
 * (`../../placement/append/webgpuAppend.ts`, `joinWebgpuSource`) —; a surface read while it is absent has no program
 * (`programOf`), its record and rows held where it wore one, written again once it arrived
 * (`../table/materialHold.ts`, `compilerHolds`); the other domains draw without their graph
 * meanwhile; its arrival draws the view again (`askGraphCompiler`). A compile reached while it is
 * absent is a defect: it throws.
 */
export function compileHeld(graph: MaterialGraph, options: CompileOptions): CompiledGraph {
  const code = families.materialGraph.held()
  if (!code) throw new Error('a material graph compiled before the material graph family arrived')
  return code.compileGraph(graph, options)
}

/** Whether a compile has been asked while the compiler was absent (`compilerAbsent`): what
 *  `askGraphCompiler` follows. */
let asked = false

/**
 * Whether the compiler is absent: on its way, or its last round refused and the pause before the next
 * still running (`resting`). What asks draws without its graph meanwhile, never reaching a compile —
 * nothing kept nor named of the graph —, and its view is drawn again once it arrived
 * (`askGraphCompiler`). Starts its round where none is under way, but none within that pause: the
 * first ask after it starts the next, as a pass slot's code is asked again.
 */
export function compilerAbsent() {
  const family = families.materialGraph
  if (family.held()) return false
  asked = true
  if (!family.resting()) family.get()
  return true
}

/** What settles once the round of the compiler under way ended — arrived or refused, never
 *  rejected —, started now, where one of `graphs` is a graph and it is absent (`compilerAbsent`); none
 *  otherwise, nor within the pause a refused round keeps (`resting`): what reads a surface then reads
 *  it with no program, written again once it arrived. A scene that holds no graph asks nothing. */
export function graphsArriving(graphs: Iterable<MaterialGraph | undefined>) {
  for (const graph of graphs)
    if (graph)
      return compilerAbsent() && !families.materialGraph.resting()
        ? families.materialGraph.settled()
        : undefined
  return undefined
}

/** The graphs the surfaces of `draws` wear, one declaration or each of a list: what a session's
 *  preparation, and a source joining it, fetch the compiler for before they read them. */
export function* drawnGraphs(draws: readonly Pick<DrawSource, 'declaration'>[]) {
  for (const { declaration } of draws)
    if (Array.isArray(declaration)) for (const surface of declaration) yield surface.graph
    else yield declaration.graph
}

/** The runtimes told of the compiler's arrival: one telling each, whatever asks it after. */
const awaiting = new WeakSet<WebgpuPagesRuntime>()

/** What tells a runtime the compiler arrived, where a pass asked it before (`asked`): its resources
 *  move, so a view at rest draws again, its graphs taken in. Captures nothing: the family holds the
 *  runtime weakly. */
const tellLanded = (rt: WebgpuPagesRuntime) => {
  if (asked) rt.run.gate.resourcesChanged(CAUSE.programLanded)
}

/**
 * At each frame's entry, while the compiler has not arrived: the runtime told of its arrival, whichever
 * round brings it (`tellLanded`), from its first frame on — a pass asks it inside a frame, after this
 * entry, and a view at rest has no entry after it —; and its round, once a pass asked it
 * (`compilerAbsent`), followed as a pass slot's code is (`../../frame/slots/run.ts`, `askPassSlots`):
 * at the preparation, tracked as a compile the frames wait for, so the first image is drawn with
 * every graph; after it, as a program swapped in, which a page's read waits for. None within the
 * pause a refused round keeps (`resting`).
 */
export function askGraphCompiler(rt: WebgpuPagesRuntime, device: GPUDevice, preparing: boolean) {
  const family = families.materialGraph
  if (family.arrived) return
  if (!awaiting.has(rt)) {
    awaiting.add(rt)
    family.waitArrival(rt, tellLanded)
  }
  if (!asked || family.resting()) return
  family.get()
  if (preparing) track(device, family.settled(), true, 'material graph compiler')
  else trackSwapped(device, family.settled(), 'material graph compiler')
}
