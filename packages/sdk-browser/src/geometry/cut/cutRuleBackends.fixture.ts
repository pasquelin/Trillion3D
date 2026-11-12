/**
 * The backends the cut rule's tests drive on one synthetic DAG (`cutRule.fixture.ts`): each takes
 * the per-page residency and returns what it draws and what it wants, as page indices of the DAG.
 */
import { packDagSelection } from '../dag/pack/pack.ts'
import { cameraSelectionUniforms } from '../../gpu/core/selection.ts'
import { createEngineCamera, writeEngineCamera } from '../../camera/engineCamera.ts'
import { ruleResidency } from '../dag/readiness.fixture.ts'
import type { RuleDag } from './cutRule.fixture.ts'
import { dagViewFrames } from '../dag/oracle/math.fixture.ts'
import { dagNodeFloor, leafOpen } from '../dag/oracle/nodeVerdict.fixture.ts'
import { DAG_SELECTION_SHADER } from '../dag/shader/selectionShader.fixture.ts'
import type { CutRuleAt } from '../dag/oracle/predicates.fixture.ts'
import type { PackedDag } from '../dag/types.ts'
import { wgslScope } from './wgslPredicate.fixture.ts'
import { infoOfPacked } from '../selection/placements.ts'
import { wgslConstants } from '../../materials/texture/shaderRule.fixture.ts'
import type { ClusterRoot, PageRec } from '../selection/types.ts'
import { packedWorldsToRenderOrigin } from '../dag/pack/pack.fixture.ts'
import { evaluateDagSelectionKernel } from '../dag/oracle/oracle.fixture.ts'
import { crossVector3 } from '../../../../math/src/vector/vector.ts'

export type CutBackend = (resident: Uint8Array) => { drawn: number[]; wanted: number[] }

/** A camera down the strip from its near end: the leaves near it want fine clusters, the far
 *  ones coarse, so one cut spans several levels. */
export function stripCamera(dag: RuleDag) {
  const eye = [-6, 4, 0],
    target = [dag.leaves / 2, 0, 0]
  const z = eye.map((v, a) => v - target[a]),
    zl = Math.hypot(...z)
  const back = z.map((v) => v / zl)
  // x = up × z, y = z × x, with up = +y.
  const xl = Math.hypot(back[2], back[0]),
    right = [back[2] / xl, 0, -back[0] / xl]
  const up = crossVector3([0, 0, 0], back, right)
  const cam = createEngineCamera()
  cam.world.set([...right, 0, ...up, 0, ...back, 0, ...eye, 1])
  return writeEngineCamera(cam, { fov: 70, aspect: 16 / 9, near: 0.1, far: 4000, zoom: 1 })
}

/** The kernel uniforms of the strip camera, the packing's worlds brought to its render frame. */
export function stripUniforms(dag: RuleDag, threshold: number) {
  const root = {
    world: dag.world,
    pages: dag.pages,
    culling: dag.culling,
    structure: dag.structure,
  }
  const packed = packDagSelection([root]),
    cam = stripCamera(dag)
  packedWorldsToRenderOrigin(packed, [root], cam.eye)
  return { packed, uniforms: cameraSelectionUniforms(cam, threshold, [1280, 720]) }
}

/** The GPU kernel's CPU model (`../dag/oracle/oracle.fixture.ts`), on the residency its host
 *  derives and uploads (`../dag/residencyUpload.ts`), deciding with `rule`. What it wants is what
 *  the rule draws with every page resident: the kernel asks for its kept leaves' pages whole
 *  (`depositLeaf`), so its requests name no wanted cluster. */
function kernelBackend(
  dag: RuleDag,
  threshold: number,
  rule?: (packed: PackedDag) => CutRuleAt,
): CutBackend {
  const { packed, uniforms } = stripUniforms(dag, threshold)
  const wanted = evaluateDagSelectionKernel(packed, uniforms, []).drawablePageIds ?? []
  const decide = rule?.(packed)
  return (resident) => {
    const residency = ruleResidency(packed, resident)
    const result = evaluateDagSelectionKernel(packed, uniforms, [], residency, decide)
    return { drawn: result.drawablePageIds ?? [], wanted }
  }
}

/** The kernel's CPU model with the TypeScript rule. */
export const oracleBackend = (dag: RuleDag, threshold: number) => kernelBackend(dag, threshold)

/**
 * The same model where the kernel's own text decides (`DAG_SELECTION_SHADER`), run in Node. Its
 * residency reads `isResident(n)` and `childResident(n)` — `n` the page's cluster record, its page
 * array's (`infoOf`) — on the bit sets the host uploaded into the cold words' record table —
 * `coldWord(r,0u).x`, word `r` of the packing, as the table's texel load returns it —, and the rule
 * itself. Only the projection and its two comparisons are the model's: they are passed where the
 * kernel makes them (`clusterRule`, `rule.x` the error the cluster replaces shows, `rule.y` its own
 * does not), and `dagWanted`'s call site, `drawsCompared(…)`, decides on them.
 */
export function wgslBackend(dag: RuleDag, threshold: number, source = DAG_SELECTION_SHADER) {
  const site = /if\(!(drawsCompared\(.+?\))\)\{return;\}/.exec(source)
  if (!site) throw new Error('WGSL_CALL_SITE_MISSING: dagWanted')
  return kernelBackend(dag, threshold, (packed) => {
    const cold = new Uint32Array(
      packed.coldWords.buffer,
      packed.coldWords.byteOffset,
      packed.coldWords.length,
    )
    // The view block the residency reads name.
    const cutView = { clusterCount: packed.pageCount }
    const scope = wgslScope(source, {
      ...wgslConstants(source),
      cutView,
      // The cold table's one-texel record `r`: its word in `x` (`../dag/cut/cutTables.ts`).
      coldWord: (r: number) => ({ x: cold[r] }),
    })
    const draw = scope.expression(site[1], ['n', 'rule'])
    return (_ready, parentPixels, ownPixels, _childReady, t, page) => {
      const within = Math.fround(t)
      const rule = { x: Math.fround(parentPixels) > within, y: Math.fround(ownPixels) <= within }
      // A page no placement holds names no record: it draws none.
      const n = infoOfPacked(packed.pageIndex, packed.infoShift, page)
      return n >= 0 && draw({ n, rule }) === true
    }
  })
}

/** A world box behind `stripCamera`: the placement that wears it leaves the view. */
export const AWAY = Float64Array.of(-1e5, -1, -1, -1e5 + 1, 1, 1)

/** `copies` placements of the DAG, each with pages of its own, `spacing` apart along -x: when
 *  they are apart, those past the first carry their world box. */
export function placements(dag: RuleDag, copies: number, spacing = 0) {
  const n = dag.pages.length
  return Array.from({ length: copies }, (_, r) => {
    const elements = Float64Array.from(dag.world.elements)
    elements[12] -= spacing * r
    const pages = dag.pages.map((page) => ({ ...page, url: `r${r}/${page.url}` }))
    const x = elements[12],
      worldBox = spacing && r ? Float64Array.of(x, -2, -2, x + dag.leaves, 2, 2) : undefined
    return {
      world: { elements },
      pages,
      culling: dag.culling,
      structure: dag.structure,
      worldBox,
      packedBase: r * n,
    }
  }) as unknown as ClusterRoot<PageRec>[]
}

/** The pages whose leaf node top-down pruning drops on its floor at full residency: none of them is
 *  a candidate unless the rule opens its node. */
export function floorPrunedPages(dag: RuleDag, threshold: number) {
  const { packed, uniforms } = stripUniforms(dag, threshold)
  // Every page resident: a leaf is open as full residency leaves it.
  const { childReady } = ruleResidency(packed, new Uint8Array(packed.pageCount).fill(1))
  const frames = dagViewFrames(packed, uniforms)
  const ints = new Uint32Array(packed.nodes.buffer)
  const open = (node: number) => leafOpen(packed, ints, node, 0, childReady)
  return dag.pages
    .map((_, page) => page)
    .filter((page) => {
      const node = dag.culling.links.leafOfPage[page]
      return node >= 0 && dagNodeFloor(frames, packed.nodes, ints, node, 0, open(node)) > threshold
    })
}
