import type { MeasuredWorld } from '../explorer.ts'
import type { Mesh } from '../../../../sdk-core/src/world/object/mesh.ts'
import { cpuNow } from '../../diagnostic/time/stopwatch.ts'
import { pageHidden } from './pageLeave.ts'
import { LIVE_MS } from './residentWait.ts'
import { LOADING_WORDS } from './loading/steps.ts'
import type { Waited } from '../openWatch.ts'
import type { WorldReopens, WorldRuntimeParts } from './runtimeParts.ts'

/** What one wait for the world's image (`world.awaitPages`) keeps across its passes: the meshes
 *  whose hand-over it waits for — those waiting on one at its first look (`handingOf`) —, and when
 *  it first found one waiting. */
export type ImageWait = { moving?: Mesh[]; since?: number }

/** What is on its way to the session first: an opening, else a pass of the scene's resolution,
 *  else what `then` names — none when nothing is. Every wait of the world reads it, each naming
 *  what it waits for past those two. */
const ahead = <T>(
  { resolves }: Pick<WorldRuntimeParts, 'resolves'>,
  reopens: Pick<WorldReopens, 'running'>,
  then: () => T,
) => reopens.running ?? resolves.running ?? then()

/**
 * Whether the world holds a live session once its opening is through: waited for while one is on
 * its way — a model asked before it opens loading, the scene resolving, the session opening —,
 * never failing (an opening that throws ends the wait), answered at once when the world holds one,
 * has none on its way, is disposed, or its page is hidden (it opens none until shown). What a ray
 * cast before the world opens waits for (`world.raycast`): never the families a frame draws with,
 * nor the joins of a session closed, and it asks no opening.
 */
export async function openedOf(
  parts: Pick<WorldRuntimeParts, 'resolves' | 'state' | 'inputs'>,
  reopens: Pick<WorldReopens, 'running'>,
) {
  const { state, inputs } = parts
  for (;;) {
    if (state.disposed) return false
    if (state.explorer) return true
    if (pageHidden()) return false
    // Each step clears itself once through (`requestLoop.ts`, `loader.ts`): none left, none on
    // its way.
    const under = ahead(parts, reopens, () => inputs.loading?.())
    if (!under) return false
    await under.catch(() => {})
  }
}

/** Settles once the session reflects every change made so far. */
export async function settledOf(parts: WorldRuntimeParts, reopens: WorldReopens) {
  const { state, contents } = parts
  const next = () => ahead(parts, reopens, () => contents.joining)
  for (let under = next(); under; under = next()) await under
  await state.explorer?.frameWaits() // what the frame waits for: a change not drawn yet
}

/**
 * The opening a frame the page asks starts (`world.invalidate`, `world.render`) where the world
 * holds no session and opens none: its first alone, on whatever its scene holds — nothing included,
 * whose session draws the background and the sky. One that failed is asked again by a change of
 * the scene or a wait for the image (`drawableOf`), never by a frame: a page that leads asks one
 * every display frame. A frame the world asks itself — a camera that moves, a light — opens
 * nothing: a model loaded right after would join a session opened without it. Returns the opening
 * on its way, if any.
 */
export function firstOpening({ state }: WorldRuntimeParts, reopens: WorldReopens) {
  if (!state.explorer && !reopens.running && !state.asked && !state.disposed) reopens.request()
  return reopens.running
}

/** What the world's scene still has on its way to its session: an opening, a pass of its
 *  resolution — a mesh's cut among it, with its levels where it has some (`cuts.ts`) —, a model
 *  joining it, a model loading; none when nothing is. */
const onItsWay = (parts: WorldRuntimeParts, reopens: WorldReopens) =>
  ahead(parts, reopens, () => parts.contents.joining ?? parts.inputs.flying?.())

/** What the world has on its way to its first frame, empty with nothing (`../openWatch.ts`): the
 *  step its loading says (`world.loading`) — of an open session, never the image itself, which is no
 *  proof that one comes —, the meshes and objects that join it, then what its open session says
 *  (`MeasuredWorld.onItsWay`): one that opens is watched apart (`watchOpening`). A pure read. */
export function worldOnItsWay(
  { resolves, contents, inputs, state }: WorldRuntimeParts,
  reopens: Pick<WorldReopens, 'running'>,
) {
  const waits: Waited[] = [],
    { explorer } = state,
    said = inputs.loadingNow?.(),
    under = reopens.running ?? resolves.running ?? inputs.flying?.()
  if (explorer ? said?.step && said.step !== 'image' : under)
    waits.push({ what: said?.words || state.closed, done: said?.completed ?? 0 })
  if (explorer && resolves.running) waits.push({ what: LOADING_WORDS.meshes, done: state.prepared })
  if (contents.joining) waits.push({ what: 'objects joining the session', done: contents.joined })
  return waits.concat(explorer?.onItsWay() ?? [])
}

/**
 * THE WORLD'S READINESS, which every wait for its image goes through (`world.awaitPages`, and
 * `capture` by it): settles on the session once it reflects every change made so far; null when
 * none can open — the world disposed, its opening failed. What is on its way is waited for first —
 * the opening, the scene's resolution, the joins, every model load in flight (`onItsWay`) —, again while one starts another. A world left with no session then is asked one, once a wait: a scene that holds
 * nothing opens on its emptiness and draws its background and sky; an opening that fails is said
 * (`diagnostic.failed`) and ends the wait. Then what its frame waits for arrives — the families it
 * draws with, another wait drawing its images —, and `apply` — the frame's prologue, nothing
 * stepped — hands the session the world's change list: the wait reads the scene and the camera as
 * they stand, not as the last frame left them. A hidden page opens no session until it is shown:
 * the wait lasts until then.
 */
export async function drawableOf(
  parts: WorldRuntimeParts,
  reopens: WorldReopens,
  apply: () => void,
): Promise<MeasuredWorld | null> {
  const { state } = parts
  let asked = false
  for (;;) {
    if (state.disposed) return null
    const under = onItsWay(parts, reopens)
    if (under) {
      await under.catch(() => {})
      continue
    }
    const session = state.explorer
    if (!session) {
      if (asked) return null
      asked = true
      reopens.request()
      continue
    }
    await session.frameWaits()
    if (state.explorer !== session) continue
    apply()
    // What the change list started — a model joining, a resource read again — is waited for too.
    if (!onItsWay(parts, reopens)) return session
  }
}

/**
 * Whether `wait`, a wait for the world's image whose session has drawn the view's pages, still waits
 * on a hand-over: a mesh given another row — another geometry, another material — draws from the
 * one it holds until the new one draws whole (`seats.ts`, `handOver`). The
 * wait's own passes step it (`drawableOf`'s `apply`) and its images land the new row's pages, so no
 * frame needs drawing: a world its page leads, which draws none while its page awaits, ends its wait
 * too. Only the meshes waiting at its first look are waited for — a page that keeps giving meshes new
 * rows ends its wait all the same —, `LIVE_MS` of the wait's own time at most: a wait steps no clock,
 * and a row whose pages the pool never holds whole is handed over by the frames' alone.
 */
export function handingOf({ state, contents }: WorldRuntimeParts, wait: ImageWait) {
  if (state.disposed) return false
  const moving = (wait.moving ??= contents.handing())
  if (!moving.some(contents.waitsOnHandOver)) return false
  wait.since ??= cpuNow()
  return cpuNow() - wait.since < LIVE_MS
}
