import { createDiagnosticChannel } from '../events/channel.ts'
import { createListeners } from '../../../../sdk-core/src/runtime/listeners.ts'
import type { EngineDiagnostic } from '../events/types.ts'
import { effectTargetExcess, type BudgetCanvas } from '../../session/memory/memoryBudget.ts'
import type { Object3D } from '../../../../sdk-core/src/world/object/object3d.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { missingVertices } from '../../../../sdk-core/src/world/geometry/corners.ts'
import type { GraphSaid } from '../../materials/graph/graphSaid.ts'
import { MIB } from '../../../../math/src/constants.ts'

/** The page channels open now (`diagnostic.createChannel`): every world notice reaches each,
 *  until the function `subscribe` returned is called. */
export const worldNoticeListeners = createListeners<[notice: EngineDiagnostic]>()

/** A world's channel (`createWorldNotices`): what its tables folded is said there once. */
export type WorldNotices = ReturnType<typeof createWorldNotices>

/** The refusals a world keeps in its census (`createWorldNotices`, `refused`): a content refused
 *  again at every read is not kept without end. */
const REFUSED_KEPT = 256

/** How a notice names `mesh`: its name, or its type where it has none. */
export const noticeName = (mesh: Object3D) => mesh.name || `(unnamed ${mesh.type})`

/**
 * A world's diagnostic channel (`createDiagnosticChannel`): what the world itself has to say of
 * the scene a page built, delivered off the frame to the page channels open at the time. A
 * notice is said once per world and kind, or item, never per frame.
 */
export function createWorldNotices() {
  const channel = createDiagnosticChannel((notice) => worldNoticeListeners.emit(notice), {
    enabled: true,
    detail: 'summary',
  })
  const said = new Set<string>()
  const saidOf = new WeakSet<object>()
  const refused: { what: string; reason: string }[] = []
  const say = (kind: string, message: string, context: Record<string, unknown> = {}) => {
    if (kind === 'content-refused' && refused.length < REFUSED_KEPT)
      refused.push({ what: String(context.what), reason: String(context.reason) })
    channel.emit({ phase: kind, message, context })
  }
  return {
    /** Says `message` under `kind`: an event the world lives through, each time. */
    say,
    /** What the world could not take, in the order it said so on `content-refused`
     *  (`noticeRefused`): the census of what it does not draw — the first `REFUSED_KEPT` —, read
     *  on `world.diagnostic.refused`. */
    refused,
    /** Says `message` under `kind`, unless this world already said something of that kind. */
    once(kind: string, message: string, context: Record<string, unknown> = {}) {
      if (said.has(kind)) return
      said.add(kind)
      say(kind, message, context)
    },
    /** Whether this world says something of `item` now: true the first time it is asked, false
     *  ever after. */
    onceOf(item: object) {
      if (saidOf.has(item)) return false
      saidOf.add(item)
      return true
    },
    close: () => channel.close(),
  }
}

/**
 * The tables' notice: `folded` geometry objects or materials of a content another had already
 * brought, each created on its own where one could have been shared. Said once, at the end of the
 * burst that folded them, with the count of that moment.
 */
export function noticeFolds(
  notices: WorldNotices,
  folded: { geometries: number; materials: number },
) {
  for (const [kind, count] of Object.entries(folded))
    if (count > 0)
      notices.once(
        `world-duplicate-${kind}`,
        `${count} ${kind} were created with the content of another — share one: create it ` +
          `once and give it to every mesh that wears it`,
        { kind, count },
      )
}

/**
 * A mesh whose geometry's index names a vertex it does not hold (`missingVertices`), said by name on
 * `geometry-missing-vertices` with `leftOut`, how many corners of the whole index name none,
 * whatever the mesh's primitive and draw range: the points, segments or triangles holding one are
 * left out. Said once per world and spell of the index naming one (the verdict object). `geometry`,
 * the one read — the mesh's own where none is said.
 */
export function noticeMissingVertices(
  notices: Pick<WorldNotices, 'onceOf' | 'say'>,
  mesh: Mesh,
  geometry = mesh.geometry,
) {
  const verdict = missingVertices(geometry)
  if (!verdict || !notices.onceOf(verdict)) return
  const name = noticeName(mesh),
    leftOut = verdict.missing,
    vertices = geometry.attributes.position?.count ?? 0
  notices.say(
    'geometry-missing-vertices',
    `Mesh "${name}": ${leftOut} corners of its index name no vertex of its ${vertices} positions: the points, segments or triangles holding one are left out`,
    { kind: 'warning', mesh: name, leftOut },
  )
}

/**
 * Mesh `mesh`, whose vertices weigh joints past the `joints` of the skeleton it is drawn through:
 * its cut left those weights out, each vertex weighed by the joints it has, as the compiler leaves
 * them out of a model (`SKIN_JOINT_UNKNOWN`), `unknown` saying the highest such joint and how many
 * weights went. Said once a cut, on `skin-joint-unknown`.
 */
export function noticeUnknownJoints(
  notices: Pick<WorldNotices, 'say'>,
  mesh: Mesh,
  joints: number,
  unknown: { joint: number; weights: number },
) {
  const name = noticeName(mesh)
  notices.say(
    'skin-joint-unknown',
    `Mesh "${name}": its vertices weigh joints up to ${unknown.joint}, past the ${joints} of its skeleton: those ${unknown.weights} weights are left out`,
    { kind: 'warning', code: 'SKIN_JOINT_UNKNOWN', mesh: name, joints, ...unknown },
  )
}

/**
 * Mesh `mesh`, whose deformation would take `refused.bytes` — its words in the scene trace's table and its nodes' sets —, past the
 * `refused.budget` a mesh has (`RAY_TRACING_DEFORMATION_BUDGET`): its cut gave it no ray tree, so that it never takes the rays from the
 * whole scene; reflections and the indirect light do not see it. Said once a cut, on `deformed-tree-refused`.
 */
export function noticeDeformedTreeRefused(
  notices: Pick<WorldNotices, 'say'>,
  mesh: Mesh,
  refused: { bytes: number; budget: number },
) {
  const name = noticeName(mesh)
  const mib = (bytes: number) => (bytes / MIB).toFixed(1)
  notices.say(
    'deformed-tree-refused',
    `Mesh "${name}": its deformation would take ${mib(refused.bytes)} MiB for the rays, past the ${mib(refused.budget)} MiB a mesh has: rays do not see it`,
    { kind: 'warning', code: 'RAY_TRACING_DEFORMATION_BUDGET', mesh: name, ...refused },
  )
}

/**
 * Mesh `mesh`, whose triangles' cut failed (`../../session/world/cuts.ts`): refused or thrown by the
 * SDK module, or by the task that ran it. Said on `content-refused` (`noticeRefused`) by the mesh's
 * name, once a failed cut: the mesh draws nothing until a later read cuts it, never in silence.
 */
export function noticeCutFailed(notices: Pick<WorldNotices, 'say'>, mesh: Mesh, error: unknown) {
  const reason = error instanceof Error ? error.message : String(error)
  noticeRefused(notices, `the geometry of mesh "${noticeName(mesh)}"`, `its cut failed: ${reason}`)
}

/**
 * What the session running cannot take in place, said by name on `content-refused`: `what` is the
 * content (a batch, a model, a partition's rows, a picture), `reason` the limit it met — the
 * catalogue's keys, a pool the device refuses, a pass it refuses. The session goes on drawing what
 * it holds; the content is not drawn until the cause is lifted. It never opens the session again.
 */
export function noticeRefused(notices: Pick<WorldNotices, 'say'>, what: string, reason: string) {
  notices.say('content-refused', `The session did not take ${what}: ${reason}`, {
    kind: 'error',
    what,
    reason,
  })
}

/**
 * A material parameter no surface draws (`../../session/world/materials/notDrawn.ts`), said by name
 * on `material-not-drawn` the first time a material of the world holds it: `parameter` and the
 * `reason` the engine cannot draw it. Its surfaces are drawn without it.
 */
export function noticeNotDrawn(
  notices: Pick<WorldNotices, 'say'>,
  parameter: string,
  reason: string,
) {
  notices.say(
    'material-not-drawn',
    `A material holds ${parameter}, which no surface draws (${reason}): drawn without it`,
    { kind: 'warning', parameter, reason },
  )
}

/**
 * A material of a domain a mesh's surface does not draw
 * (`../../session/world/materials/domainNotDrawn.ts`), said by name on `material-domain-not-drawn`
 * the first time the world draws a surface with one: its `domain` and the `reason`, what draws that
 * domain instead. The surface is drawn as the default material.
 */
export function noticeDomainNotDrawn(
  notices: Pick<WorldNotices, 'say'>,
  domain: string,
  reason: string,
) {
  notices.say(
    'material-domain-not-drawn',
    `A material of the ${domain} domain is worn by a mesh's surface, which draws the surface domain alone (${reason}): drawn as the default material`,
    { kind: 'warning', domain, reason },
  )
}

/**
 * What the engine says of a material's graph (`../../materials/graph/graphSaid.ts`), by name: on
 * `material-graph-refused` its refusal, with the node refused (`null` where none is), the checker's
 * words and the output a raster dropped (`null`: the graph refused whole, the surface drawn from the
 * material's parameters); on `material-graph-compiled`, that another program of it compiles again.
 * Once a world, material, program and words.
 */
export function noticeGraph(notices: Pick<WorldNotices, 'say'>, said: GraphSaid) {
  const { material, message, reason, node, output } = said
  if (reason === null) notices.say('material-graph-compiled', message, { kind: 'info', material })
  else
    notices.say('material-graph-refused', message, {
      kind: 'error',
      material,
      node,
      reason,
      output,
    })
}

/**
 * A material a placement of a compiled model wears in a slot (`LoadedModel.setMaterial`) that some
 * of its meshes are not drawn in, said by name on `material-override-not-drawn`: `what` names the
 * placement's model and slot, `reason` what draws those meshes in the file's material instead — a
 * partition's cells, the compile's flattened HLOD actors. Its other meshes wear it.
 */
export function noticeOverrideNotDrawn(
  notices: Pick<WorldNotices, 'say'>,
  what: string,
  reason: string,
) {
  notices.say(
    'material-override-not-drawn',
    `${what} is not worn where ${reason}: drawn there in the file's material`,
    { kind: 'warning', what, reason },
  )
}

/**
 * Says on the world's channel by how many bytes the effect chain's targets on the `drawn` canvas
 * pass the reserve of the declared one (`effectTargetExcess`), each time that excess grows. The
 * chain still draws the whole image, at full resolution: nothing is shrunk to fit the budget.
 */
export function noticeEffectBudget(
  budget: { readonly canvas: BudgetCanvas },
  drawn: { readonly width: number; readonly height: number },
  chain: { readonly size: number },
  notices: Pick<WorldNotices, 'say'>,
) {
  let said = 0
  // The excess of the last sizes read: a frame whose sizes did not move recomputes nothing.
  let read: { width: number; height: number; canvas: BudgetCanvas; excess: number } | undefined
  return () => {
    const { canvas } = budget,
      { width, height } = drawn
    if (read?.width !== width || read.height !== height || read.canvas !== canvas)
      read = { width, height, canvas, excess: effectTargetExcess(width, height, canvas) }
    const excess = chain.size ? read.excess : 0
    if (excess <= said) {
      if (!excess) said = 0
      return
    }
    said = excess
    notices.say(
      'effect-targets-over-budget',
      `effect targets over budget: ${excess} bytes past the reserve of the declared ` +
        `${canvas.width} × ${canvas.height} canvas, drawn at ${width} × ${height}`,
      { excess, width, height, declared: canvas },
    )
  }
}
