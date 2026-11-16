import type { MaterialGraph } from '../../../../sdk-core/src/world/material/graph/api.ts'
import type { CompileOptions, CompiledGraph } from './compile.ts'
import { families } from '../../session/host/families.ts'
import { track, trackSwapped } from '../../lighting/deferred/compileLedger.ts'
import { arrivalTelling } from '../../frame/slots/arrivalTelling.ts'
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
 * refusal for its shape, and which answers none, reaching no compile, while the compiler is absent
 * (`compilerAbsent`) — on its way, or its round refused and the pause before the next running: one
 * answer every domain reads as a graph with no program yet. A family's refusal is never a
 * graph's: nothing is kept nor named of the graph, drawn meanwhile as one with no graph is, and the
 * round that lands compiles it. Every domain waits for the round under way where it is first read
 * — the preparation (`graphsArriving` over `./sceneGraphs.ts`, `../../frame/prepare/preparePages.ts`),
 * an object joining (`../../placement/append/webgpuAppend.ts`, `joinWebgpuSource`) —; a surface read
 * while it is absent has no program (`programOf`): read as one with no graph, written again once it
 * arrived (`../table/materialHold.ts`, `awaitCompiler`); the other domains draw without their graph
 * meanwhile; its arrival draws the view again (`askGraphCompiler`). A compile reached while it is
 * absent is a defect: it throws.
 */
export function compileHeld(graph: MaterialGraph, options: CompileOptions): CompiledGraph {
  const code = families.materialGraph.held()
  if (!code) throw new Error('a material graph compiled before the material graph family arrived')
  return code.compileGraph(graph, options)
}

/** The runtimes that asked the compiler while it was absent — their preparation's or a source's
 *  join's wait (`graphsArriving`), a pass inside one of their frames (`compilerAbsent`) —: those whose
 *  round `askGraphCompiler` follows and which are told of its arrival. A session that holds no graph
 *  neither waits for it, nor fetches it, nor draws again for it, whatever another session asks. */
const askedBy = new WeakSet<WebgpuPagesRuntime>()

/** The runtime whose frame is under way (`enterGraphFrame`): the one a pass's ask inside it is for;
 *  none outside every frame, so nothing here holds a closed session. */
let current: WebgpuPagesRuntime | undefined

/** A frame of `rt` entered — an image, the preparation's asks —: a pass that asks the compiler until
 *  it is left (`leaveGraphFrame`) asks it for `rt` (`compilerAbsent`). Answers the runtime of the
 *  frame it was entered within, none outside every frame, which leaving it gives back. */
export function enterGraphFrame(rt: WebgpuPagesRuntime) {
  const within = current
  current = rt
  return within
}

/** The frame entered by `enterGraphFrame` left, in a `finally`: the frame it was entered `within`
 *  under way again, or none — an ask outside every frame marks no runtime. */
export function leaveGraphFrame(within: WebgpuPagesRuntime | undefined) {
  current = within
}

/** Whether the compiler is absent, asked for `rt` where given (`askedBy`): its round started where none
 *  is under way, none within the pause a refused round keeps (`resting`). */
function absentFor(rt: WebgpuPagesRuntime | undefined) {
  const family = families.materialGraph
  if (family.held()) return false
  if (rt) askedBy.add(rt)
  if (!family.resting()) family.get()
  return true
}

/**
 * Whether the compiler is absent: on its way, or its last round refused and the pause before the next
 * still running (`resting`). What asks draws without its graph meanwhile, never reaching a compile —
 * nothing kept nor named of the graph —, and the view of the frame under way (`enterGraphFrame`) is
 * drawn again once it arrived (`askGraphCompiler`). Starts its round where none is under way, but none
 * within that pause: the first ask after it starts the next, as a pass slot's code is asked again.
 */
export const compilerAbsent = () => absentFor(current)

/** What settles once the round of the compiler under way ended — arrived or refused, never
 *  rejected —, started now, where one of `graphs` is a graph and it is absent, asked for `rt` where
 *  given (`askedBy`); none otherwise, nor within the pause a refused round keeps (`resting`): what
 *  reads a surface then reads it with no program, written again once it arrived. A scene that holds
 *  no graph asks nothing. */
export function graphsArriving(
  graphs: Iterable<MaterialGraph | undefined>,
  rt?: WebgpuPagesRuntime,
) {
  for (const graph of graphs)
    if (graph)
      return absentFor(rt) && !families.materialGraph.resting()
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

/** The telling of the compiler's arrival, and of the end of a refused round's pause before
 *  (`arrivalTelling`): a runtime that asked it (`askedBy`) is drawn again, its graphs taken in or its
 *  next round asked. */
const tellArrival = arrivalTelling((rt) => askedBy.has(rt))

/**
 * At each frame's entry, while the compiler has not arrived: the runtime told of its arrival, whichever
 * round brings it, and of the end of a refused round's pause (`tellArrival`), from its first frame on
 * — a pass asks it inside a frame, after this entry, and a view at rest has no entry after it —; and
 * its round, once it asked it (`askedBy`), followed as a pass slot's code is
 * (`../../frame/slots/run.ts`, `askPassSlots`): at the preparation, tracked as a compile the frames
 * wait for, so the first image is drawn with every graph; after it, as a program swapped in, which a
 * page's read waits for. None within the pause a refused round keeps (`resting`).
 */
export function askGraphCompiler(rt: WebgpuPagesRuntime, device: GPUDevice, preparing: boolean) {
  const family = families.materialGraph
  if (family.arrived) return
  tellArrival(rt, family)
  if (!askedBy.has(rt) || family.resting()) return
  family.get()
  if (preparing) track(device, family.settled(), true, 'material graph compiler')
  else trackSwapped(device, family.settled(), 'material graph compiler')
}
