import type { Object3D } from '../../../sdk-core/src/world/object/object3d.ts'
import type { AlphaMode } from '../../../sdk-core/src/contracts/material.ts'
import type { PlacementRows } from './rows/rows.ts'
import type { PlacementLink } from './compose/gpuCompose.ts'
import type { ParentsOnGpu } from './compose/gpuParents.ts'
import type { DrawSource } from '../geometry/selection/drawSource.ts'
import type { ClusterManifest, Primitive } from '../../../sdk-core/src/contracts/geometry.ts'
import type { WorldCells } from '../geometry/dag/worlds/worldCells.ts'
import type { MeshFile } from '../lighting/meshFiles.ts'
import type { TextureCache } from '../materials/texture/textureCaches.ts'
import type { Geometry } from '../../../sdk-core/src/world/geometry/geometry.ts'
import type { PageMaterials } from '../geometry/pages/pageMesh.ts'
import type { ViewOriginCast } from '../physics/engine.ts'

/** A range of one vertex list a dynamic geometry rewrote (#573): vertices `from` to
 *  `from + count - 1` of the host geometry's list `name`. */
export type VertexRange = {
  name: 'position' | 'normal' | 'uv' | 'color'
  from: number
  count: number
}

/** How a material's alpha moved (`api/materialApi.ts`, #846): the host surfaces written,
 *  and the modes before and after — equal when only a cutout's cutoff moved. */
export type AlphaChange = { surfaces: readonly object[]; from: AlphaMode; to: AlphaMode }

/** A created material given to drawables (`assignMaterial`, #847): each source mesh and the
 *  surface it wears from now on — the material's variant its geometry asks for —, `surfaces`
 *  those variants, `from` a mode one of them leaves whose blended-or-not differs from `to`, if
 *  any does. */
export type SurfaceAssignment = AlphaChange & { meshes: ReadonlyMap<object, object> }

/** Whether a change assigns a surface rather than rewrites one. */
export const isAssignment = (alpha: AlphaChange): alpha is SurfaceAssignment => 'meshes' in alpha

/** A change into or out of blended: the one that moves drawables between draw families. */
export const blendMoves = ({ from, to }: AlphaChange) =>
  from !== to && (from === 'blend' || to === 'blend')

/** Whether a surface's alpha moved from `from` to `to`: another mode, or a cutout whose cutoff
 *  moved — what the shadow of a cutout reads. */
export const alphaMoves = (from: AlphaMode, to: AlphaMode, cutoffMoved: boolean) =>
  to !== from || (to === 'mask' && cutoffMoved)

/** What a join answers once its session closed meanwhile — released, closing, its device lost —,
 *  the one value a join reports a close by (`append/webgpuAppend.ts`, `closed`): no refusal, the
 *  next opening takes what it held. */
export const SESSION_CLOSED = 'the session is closing or its device is lost'

/** What `session` refused of what joined it, `reason` said by name; none where the session closed
 *  meanwhile — the join answered `SESSION_CLOSED`, or answered or threw once the session stopped
 *  (`PlacementGrowth.stopped`) —: a close refuses nothing, the next opening takes what it held. */
export const refusalOf = (session: Pick<PlacementGrowth, 'stopped'>, reason: string | undefined) =>
  reason && reason !== SESSION_CLOSED && !session.stopped?.() ? reason : undefined

/** How a source's row draws (`EngineSceneUpdates.sourcePages`): with every page resident, with
 *  every page it misses given up for good — none of them ever lands —, or with a page missing
 *  still. */
export type SourcePages = 'resident' | 'given-up' | 'missing'

/** How a row hidden while a mesh waits on its hand-over to it draws under the camera's last
 *  readback (`EngineSceneUpdates.sourceAsked`): with every page that readback — cut after its pages
 *  last landed — asks of it resident, under the view in place — or the budget holding the cut
 *  coarser —; under a view the camera has left since; or not yet. */
export type SourceAsked = 'asked' | 'moved' | 'waiting'

/** What an owner hands a session that grows its instance buffers in place (`growth/growth.ts`). */
export type PlacementGrowth = {
  /** Whether the session takes nothing any more — released, closing, or its device lost —: what a
   *  join answers or throws then is no refusal (`refusalOf`); none for one that never stops. */
  stopped?(): boolean
  /** An instance buffer the session holds was replaced by a larger one, `from`'s rows first and
   *  the rest parked: the session reads `to` from now on and holds its new rows, no table rebuilt
   *  (`growth/growth.ts`). */
  growPlacements(from: PlacementRows, to: PlacementRows): void
  /** Whether `growPlacements` takes each of `from` grown to `capacity` rows, asked before the
   *  owner replaces any: false leaves them as they are, the rows past them wait, and the owner says
   *  it by name. */
  growsInPlace(from: readonly PlacementRows[], capacity: number): boolean
  /** A source the session was not opened with — its rows, its surface — draws a primitive the
   *  session holds: its records and roots join the cut, the surface's textures taken into the
   *  atlas, no table rebuilt. `undefined` once joined; else the refusal, by name — a catalogue
   *  past its keys, a device that refuses the pool or a pass —, nothing joined: the owner says it. */
  addPlacements?(source: DrawSource, primitive: Primitive): Promise<string | undefined>
  /** `source` — opened with or joined (`addPlacements`) — draws no more, every row of it parked for
   *  good: its roots kept parked, its records and the classes they wore let go; the last the
   *  session draws its primitive from lets the pages its roots read leave the cover, the catalogue
   *  and the pool with their bytes (`append/webgpuRelease.ts`). */
  releasePlacements?(source: DrawSource): void
  /** A model's manifest was read, its sources to join later (`addPlacements`): what its content
   *  will draw with is asked now, nothing awaiting it — the join finds it ready or on its way. */
  foreseeManifest?(metadata: Pick<ClusterManifest, 'primitives'>): void
  /** The caches a model joining brings — its textures' chains and the folder their levels are
   *  read from —, handed before its sources: each texture it draws reads its own cache's levels,
   *  as the open's do (`materials/texture/textureCaches.ts`). */
  addTextureCaches?(caches: readonly TextureCache[]): void
  /** The scene draws the meshes of `files` and no other cache's: the distance fields and imprints
   *  of a new one are read beside its pages, waited for by nothing, those of one gone let go
   *  (`lighting/meshFiles.ts`). */
  followMeshFiles?(files: readonly MeshFile[]): void
  /** The world DAG a model joined with (a `WorldRootsHold`, its sources handed to `addPlacements`
   *  first) is drawn from now on, its cells held far where the cut says: its root joins the cut
   *  made over every root. `undefined` once it waits to join, or when there is nothing to draw —
   *  the session draws one world DAG, another's —; else the refusal, by name. */
  addWorldRoots?(roots: object): Promise<string | undefined>
  /** Whether row `row` of `rows`, joined (`addPlacements`), draws now with every page of its
   *  source resident in what the cut reads — what a run-time assembly waits on before its
   *  instances give way to it (`session/world/assemblies`) —; the pages missing are asked for
   *  meanwhile, whether the cut sees them or not. */
  sourceResident?(rows: PlacementRows, row: number): boolean
  /** The sources whose join landed since the last image (`addPlacements`) join the cut now, as the
   *  next image's entry would join them: asked before an owner reads `sourceResident` to hand a
   *  placement over to a row that joined, so that the image that follows draws it. */
  joinLanded?(): void
}

/** What an engine lets a host change in the scene it prepared, without preparing it again. */
export interface EngineSceneUpdates extends PlacementGrowth {
  /** How row `row` of `rows`, joined (`addPlacements`), draws now, in one walk of its pages, as
   *  `sourceResident` tells and asks: every page resident, every page it misses given up for good —
   *  a wait for it to draw whole ends (`session/world/models/modelArrivalCode.ts`) —, or missing
   *  (`SourcePages`). The world's read alone, kept off `PlacementGrowth`, which a partition's
   *  public frame reaches. */
  sourcePages?(rows: PlacementRows, row: number): SourcePages
  /** How row `row` of `rows`, joined (`addPlacements`) and hidden while a mesh waits on its
   *  hand-over to it, draws under the camera's last readback (`SourceAsked`): the camera's cut walks
   *  it for the pages its view reads, never drawing it, and nothing else of it is asked for
   *  (`append/webgpuAppend.ts`, `webgpuSourceAsked`). The world's seats' read alone
   *  (`session/world/seats.ts`): an assembly and a model's placement wait on every page
   *  (`sourceResident`). */
  sourceAsked?(rows: PlacementRows, row: number): SourceAsked
  /** Row `row` of `rows`, which `sourceAsked` read while a mesh waited on its hand-over to it, is let
   *  go before that hand-over — the mesh went back, left, or was handed over to a newer row
   *  (`session/world/seats.ts`, `letGo`) —: the camera's cut walks it for no page any more, and a
   *  mesh that takes it again is asked for anew (`append/webgpuAppend.ts`, `webgpuSourceLetGo`). */
  sourceLetGo?(rows: PlacementRows, row: number): void
  /** The packed pages row `row` of `rows` draws from, its first and how many; none for a row no
   *  root reads (`append/webgpuAppend.ts`, `webgpuSourceSpan`): what the world's proofs find a mesh
   *  by among the pages an image drew from. */
  sourceSpan?(rows: PlacementRows, row: number): { base: number; count: number } | undefined
  /** Moves a named node of the prepared scene; applied to the next frame, without allocation (R8). */
  setTransform(nodeName: string, matrix: Float32Array): void
  /** `setTransform` on nodes of the prepared scene the host holds, sixteen floats each, one pass. */
  setTransforms(nodes: readonly Object3D[], matrices: Float32Array): void
  /** Rows `from` to `to` of an instance buffer the session was opened with were written — a pose,
   *  a row taken or parked: the roots that read them follow at the next frame, no table rebuilt. */
  updatePlacements(rows: PlacementRows, from: number, to: number): void
  /** `updatePlacements` of the `runs` runs of rows `pairs` holds as `[first, last]`, increasing:
   *  the roots of them all follow before their cells are linked, the scene moved once. */
  updatePlacementRuns(rows: PlacementRows, pairs: ArrayLike<number>, runs: number): void
  /** Rows `moves[2i]` of `rows` hold, since the last send, the instance row `moves[2i + 1]` of
   *  `from` held — `rows` by default; -1, one new to its slot —, `count` pairs: the motion of each
   *  is measured from the pose the other had at the last drawn frame, a newcomer's from its own
   *  (`placement/webgpuPlacements.ts`, `followWebgpuPlacements`). None where the engine measures no
   *  motion. */
  followPlacements?(
    rows: PlacementRows,
    moves: ArrayLike<number>,
    count: number,
    from?: PlacementRows,
  ): void
  /** Rows `links` follow `parent`, whose world is `world`; the engine composes them on the
   *  GPU. `whole`: they are every row that follows it, none unlinks it; otherwise rows it holds,
   *  at a new local matrix. False where it took none: a parent holding none yet, while the kernels
   *  that compose them compile, before the session's first image too — started, no frame held
   *  (`placement/compose/gpuComposeFrame.ts`, `takesLinks`) —; its rows are then the caller's to
   *  write, as with no composition, and a later call links them. */
  composePlacements(
    parent: object,
    world: ArrayLike<number>,
    links: readonly PlacementLink[],
    whole: boolean,
  ): boolean
  /** The composition for parents whose world the GPU alone holds — the physics' debris
   *  (`placement/compose/gpuParents.ts`) —; none while the engine draws on no device. */
  parentsOnGpu?(): ParentsOnGpu | undefined
  /** The cut's world cells while it packs the world DAG of `roots` (`GpuSelection.world`), which a
   *  partition's plan tells what each HLOD 0 cell wants; `undefined` while none packs it, or it
   *  packs another's: the cut draws one. */
  worldCells(roots?: object): WorldCells | undefined
  /** The lists `ranges` name of the host geometry whose attributes are `attributes` — a dynamic
   *  geometry's (#573) — were rewritten in place, its moved vertices within `box` (local, where
   *  they were and where they go), each vertex at most `reach` from where its page is bounded on
   *  an axis (`geometry/runtime/runtimePrimitive.ts`), each page's vertices within its box of `boxes`
   *  (`session/world/pageMotion.ts`), when given: the engine writes those vertices into the buffers
   *  it holds, grows every cut of their roots by `reach` as a deformation's, bounds each page's
   *  row by its box, and stales what they shadowed, no table rebuilt. True when taken; false, the
   *  owner says it by name: those vertices are not drawn. */
  updateVertices(
    attributes: Geometry['attributes'],
    ranges: readonly VertexRange[],
    box: Float64Array,
    reach: number,
    boxes?: Float64Array,
  ): boolean
  /** The bytes `updateVertices` sends the GPU for `ranges` (#573). */
  vertexBytes(attributes: Geometry['attributes'], ranges: readonly VertexRange[]): number
  /** The clear colour behind the scene, `0xrrggbb` (`EngineContext.clearColor`), read by the
   *  next frame: the held frame broken, nothing else walked. */
  setClearColor(hex: number): void
  /** Bounced light on or off in place (`EngineContext.bounce`). */
  setBounce(on: boolean): void
  /** Temporal antialiasing's level in place, `'off'` none (`EngineContext.temporalAntialiasing`);
   *  whether the image carries it is the `'temporal antialiasing'` capability. */
  setTemporalAntialiasing(
    level: import('../../../sdk-core/src/contracts/compilerAbi.ts').TemporalAntialiasingLevel,
  ): void
  /** The render scale asked in place (`EngineContext.renderScale`), drawn from the next frame, and
   *  the scale of the last image drawn. */
  setRenderScale(scale: import('../frame/scale/renderScaleOption.ts').RenderScale | undefined): void
  renderScale(): number
  /** The interactive loop's frame cap asked in place (`EngineContext.maxFrameRate`). */
  setMaxFrameRate(rate: number): void
  /** The host surfaces the session was opened with had their values rewritten in place, their
   *  version bumped (`session/world/materials/surface.ts`, `repaintHostSurface`): what reads them is read
   *  again at the next frame, no table rebuilt.
   *  `values` false when only their textures moved — a picture, a sampling, a placement —: the
   *  frame follows those itself, and nothing a value feeds, a page-table row, is written again.
   *  `alpha` when surfaces changed alpha mode or cutoff, a class change the engine said it takes
   *  (`materialClassRefusal`): their drawables go to the family the open would give them — one
   *  moved into or out of the blended pass joins the session again in it, drawn in its old one
   *  until it has joined (`append/classMove.ts`) —, and what their cutout shadowed is drawn
   *  again. */
  refreshMaterials(values?: boolean, alpha?: AlphaChange): void
  /** Why the engine cannot move these surfaces from `from` to `to` inside the session, `undefined`
   *  when it can; asked before any write. A refusal the engine meets only as the drawables join
   *  their new pass is said on its diagnostic channel, the old pass kept. */
  materialClassRefusal(alpha: AlphaChange): string | undefined
  /** The source meshes of `assignment` wear its surface from now on, one their owner keeps
   *  (#847): their records follow it, before `refreshMaterials(true, assignment)`; a mesh no
   *  page draws was refused before (`materialClassRefusal`). */
  wearSurface(assignment: SurfaceAssignment): void
  /** Admit a runtime surface's maps through the engine's existing texture path. */
  admitMaterial(surface: PageMaterials): Promise<void>
  /** Release an admitted material after its last assignment leaves. */
  releaseMaterial(surface: PageMaterials): void
  /** The cast of the view origin into the world's physics (`modules/shadows/pagedShadow/viewOrigin.ts`),
   *  handed while a physics session runs and `null` otherwise. */
  setViewOriginCast(cast: ViewOriginCast | null): void
}
