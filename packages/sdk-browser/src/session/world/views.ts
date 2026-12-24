import { Camera } from '../../../../sdk-core/src/world/camera/camera.ts'
import { EngineError } from '../../../../sdk-core/src/contracts/cache.ts'
import type { ViewFrameMetrics } from '../../../../sdk-core/src/contracts/metrics.ts'
import type { ViewCamera } from '../../camera/world.ts'
import type { EngineView } from '../engine/types.ts'
import type { TemporalAntialiasingLevel } from '../../../../sdk-core/src/contracts/compilerAbi.ts'
import {
  temporalAntialiasingLevel,
  type TemporalAntialiasingOption,
} from '../../../../sdk-core/src/contracts/materialOptions.ts'
import type { RenderScale } from '../../frame/scale/renderScaleOption.ts'
import { capSkips } from '../../frame/capRule.ts'
import { frameStart } from '../../frame/scheduling.ts'
import { SECOND_MS } from '../../frame/scale/scaleTargets.ts'
import type { MeasuredWorld } from '../explorer.ts'
import { copyWorldCamera } from './camera.ts'
import { cameraAdopter } from './link.ts'
import { resolveWorldTarget, type WorldTarget } from './target.ts'
import { joined, type JoinedObject } from '../../../../sdk-core/src/runtime/joined.ts'
import { drawingSize } from '../../gpu/core/drawingSize.ts'
import type { Guides } from '../../modules/guides/engine.ts'
import { drawnRect } from './viewRect.ts'
import { measureView, sameRect, shapeOf } from './viewShape.ts'

/** A rectangle of the world's canvas, CSS pixels from its top left. */
export interface ViewRect {
  /** The left edge, in CSS pixels from the world canvas's left. */
  x: number
  /** The top edge, in CSS pixels from the world canvas's top. */
  y: number
  /** The width, in CSS pixels. */
  width: number
  /** The height, in CSS pixels. */
  height: number
}

/** What a page may set when it adds a view (`world.addView`); saying nothing but where it draws is
 *  the normal case. */
export interface ViewOptions {
  /** The canvas the view draws into: a canvas, an element to draw inside, or the ID of either. */
  canvas?: WorldTarget
  /** Without `canvas`: the rectangle of the world's own canvas the view is drawn over. */
  viewport?: ViewRect
  /** The camera it looks through; a perspective camera of its own by default. */
  camera?: Camera
  /** Its render scale, as `WorldOptions.renderScale`; `'auto'` follows the world's one budget,
   *  which the whole frame — every view in it — is fitted to. @defaultValue "auto" */
  renderScale?: RenderScale
  /** Its own temporal antialiasing's level, as `WorldOptions.temporalAntialiasing`.
   *  @defaultValue "max" */
  temporalAntialiasing?: TemporalAntialiasingOption
  /** The most frames a second it is drawn, as `WorldOptions.maxFrameRate`: a frame of the world it
   *  is not due in leaves it out. Left out, every frame of the world. Its bounced light settles at
   *  its own images: 12 to 32 of them after a move, at the default quality. */
  maxFrameRate?: number
}

/** What a view's frame hook receives: the seconds since the view was last drawn, and what its
 *  image cost and drew. The view's one object, rewritten each frame it is drawn. */
export interface ViewFrameInfo {
  /** Seconds since the view's previous image; 0 on its first. */
  delta: number
  /** What its image cost and drew (`FrameMetrics.views`). */
  metrics: ViewFrameMetrics
}

/** What the world's views read of it: its canvas, its pixel ratio option, a frame asked, its
 *  guides (`world.guides`), which a control on a view draws its handles with, and its camera, whose
 *  shape places its main view (`Camera.constrainAspectRatio`). */
type WorldOfViews = {
  canvas: HTMLCanvasElement
  pixelRatio: number | undefined
  invalidate: () => void
  guides: () => Guides
  camera: () => Camera
}

/** What a view draws from, as its record holds it: its camera, its canvas, and the rectangle of
 *  the world's canvas it is drawn over (none for a canvas of its own). */
export type ViewSight = {
  readonly camera: Camera
  readonly canvas: HTMLCanvasElement
  readonly viewport: ViewRect | undefined
}

/** One view's state across the world's sessions: the page's settings, and the engine's view in the
 *  open session, made again by each session that opens (`attach`). */
type ViewRecord = {
  options: Required<Pick<ViewOptions, 'renderScale' | 'maxFrameRate'>> & {
    temporalAntialiasing: TemporalAntialiasingLevel
  }
  canvas: HTMLCanvasElement
  release: () => void
  viewport: ViewRect | undefined
  camera: Camera
  handle: EngineView | undefined
  /** The camera of the session the handle was made in, the view's copied onto it. */
  host: ViewCamera | undefined
  size: [number, number]
  /** The world's canvas buffer size a rectangle view was last measured over. */
  measuredOver: [number, number]
  /** The display frame it was last drawn at, ms; `-Infinity` before. */
  drawnAt: number
  /** The shape its camera kept at its last measure (`shapeOf`), and whether its own canvas's size
   *  is asked (`viewShape.ts`). */
  shapedAt: number
  asksSize: boolean
  hooks: Set<(info: ViewFrameInfo) => void>
  info: ViewFrameInfo | undefined
  observer: ResizeObserver | undefined
  disposed: boolean
  /** What the page holds of it (`worldView`), made once. */
  view: WorldView | undefined
}

/** What the world's views keep: the world, the records in the order they were added, the camera
 *  adopter, the session in place, and the views drawn in the frame under way. */
type ViewsState = {
  world: WorldOfViews
  records: ViewRecord[]
  adopt: ReturnType<typeof cameraAdopter>
  explorer: MeasuredWorld | null
  /** The views drawn in the frame under way, the main view's metrics carry
   *  (`FrameMetrics.views`). */
  drawn: ViewFrameMetrics[]
  /** Their records, beside: a view removed before the hooks run keeps its place. */
  drawnRecords: ViewRecord[]
  /** The rectangle of the world's canvas its main view is drawn over (`world.viewport`), CSS
   *  pixels; none for the whole canvas. */
  main: ViewRect | undefined
  /** Where the main view's picture was last placed in the open session (`placeMain`), and the
   *  rectangle its camera's shape is worked out in (`drawnRect`). */
  placed: ViewRect | undefined
  drawnMain: ViewRect
}

/** The view's picture measured and handed to its engine view (`measureView`). */
const measure = ({ world }: ViewsState, record: ViewRecord) => measureView(world, record)

/** The main view placed in the open session where its picture is drawn now: `world.viewport`, at
 *  the world camera's own shape inside it, or inside the canvas, where the camera keeps one
 *  (`drawnRect`); nothing asked while that place stands. */
function placeMain(state: ViewsState) {
  const { world } = state
  const rect = drawnRect(world.canvas, state.main, world.camera(), state.drawnMain)
  if (sameRect(rect, state.placed)) return
  state.placed = rect && { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
  state.explorer?.placeMain(state.placed)
}

/** The engine's view of `record` in `session`, once made: drawn from the next frame. */
async function open(state: ViewsState, record: ViewRecord, session: MeasuredWorld) {
  const rect = measure(state, record)
  const { renderScale, temporalAntialiasing } = record.options
  const made = await session.engine.addView({
    ...(rect ? { rect } : { canvas: record.canvas }),
    renderScale,
    temporalAntialiasing,
    // Drawn at every turn it is due in (`drawDue`), till it is released.
    scheduled: true,
  })
  // Closed, or the view removed, while it was made: it leaves.
  if (state.explorer !== session || record.disposed) return void made.release()
  record.handle = made
  record.host = session.camera.clone()
  measure(state, record)
  state.world.invalidate()
}

/** `open`: refused by a session closed meanwhile, the view waits for the next one, which makes
 *  it again (`attach`); refused by the open one, it is said on the console, and drawn by none. */
const opening = (state: ViewsState, record: ViewRecord, session: MeasuredWorld) =>
  open(state, record, session).catch((error: unknown) => {
    if (state.explorer === session && !record.disposed)
      console.error('[trillion3d] A view could not be made', error)
  })

/** Whether `record` is drawn in the frame that began at `now`, its cap kept on the display's
 *  grid (`capSkips`, `refreshMs` the display's refresh once measured). */
const due = (record: ViewRecord, now: number, refreshMs: number | null) =>
  !capSkips(record.options.maxFrameRate, refreshMs, now - record.drawnAt)

/** The record of a view added with `options`, over the canvas it names or the world's. */
function newViewRecord({ world, adopt }: ViewsState, options: ViewOptions): ViewRecord {
  const target = options.canvas ? resolveWorldTarget(options.canvas) : undefined
  return {
    options: {
      renderScale: options.renderScale ?? 'auto',
      temporalAntialiasing: temporalAntialiasingLevel(options.temporalAntialiasing),
      maxFrameRate: options.maxFrameRate ?? Infinity,
    },
    canvas: target?.canvas ?? world.canvas,
    release: target?.release ?? (() => {}),
    viewport: options.viewport && { ...options.viewport },
    camera: adopt(options.camera ?? new Camera('perspective')),
    handle: undefined,
    host: undefined,
    size: [1, 1],
    measuredOver: [0, 0],
    shapedAt: Number.NaN,
    asksSize: false,
    drawnAt: -Infinity,
    hooks: new Set(),
    info: undefined,
    observer: undefined,
    disposed: false,
    view: undefined,
  }
}

function addView(state: ViewsState, options: ViewOptions) {
  if (!options.canvas === !options.viewport)
    throw new EngineError(
      'INVALID_VIEW',
      'A view draws into a canvas or over a viewport, one of them',
    )
  const { world, records } = state
  const record = newViewRecord(state, options)
  if (options.canvas && typeof ResizeObserver !== 'undefined') {
    record.observer = new ResizeObserver(() => (measure(state, record), world.invalidate()))
    record.observer.observe(record.canvas)
  }
  records.push(record)
  if (state.explorer) void opening(state, record, state.explorer)
  return (record.view = worldView(state, record))
}

/** What the page holds of a view: its canvas, camera and rectangle. */
function viewPlacement(state: ViewsState, record: ViewRecord) {
  const { world, adopt } = state
  return {
    /** The canvas the view draws into: its own, or the world's for a view over a viewport. */
    canvas: record.canvas,
    /** The world's guides (`world.guides`): one given this view's `camera` is drawn in it alone,
     *  as a control on the view draws its handles (`controls.transform(view)`). */
    get guides() {
      return world.guides()
    },
    /** The camera it looks through; set another to switch. */
    get camera() {
      return record.camera
    },
    set camera(next: Camera) {
      record.camera = adopt(next)
      world.invalidate()
    },
    /** The rectangle of the world's canvas it is drawn over, CSS pixels; undefined for a view
     *  on a canvas of its own. Set, it moves from the next frame. */
    get viewport(): ViewRect | undefined {
      return record.viewport && { ...record.viewport }
    },
    set viewport(rect: ViewRect | undefined) {
      if (!record.viewport || !rect) return
      record.viewport = { ...rect }
      measure(state, record)
      world.invalidate()
    },
  }
}

/** What the page holds of a view: its render scale, antialiasing, frame cap, hook and removal. */
function viewSettings({ world, records }: ViewsState, record: ViewRecord) {
  return {
    /** Its render scale, from the next frame; read, the scale of its last image. */
    get renderScale(): number {
      return record.info?.metrics.renderScale ?? 1
    },
    set renderScale(scale: RenderScale) {
      record.options.renderScale = scale
      record.handle?.setRenderScale(scale)
      world.invalidate()
    },
    /** Its own temporal antialiasing's level, from the next frame; `true` or none the default
     *  level, `false` off. Read, the level asked, as the world's. */
    get temporalAntialiasing(): TemporalAntialiasingLevel {
      return record.options.temporalAntialiasing
    },
    set temporalAntialiasing(option: TemporalAntialiasingOption | null | undefined) {
      const level = temporalAntialiasingLevel(option)
      record.options.temporalAntialiasing = level
      record.handle?.setTemporalAntialiasing(level)
      world.invalidate()
    },
    /** The most frames a second it is drawn, from the next frame. */
    get maxFrameRate() {
      return record.options.maxFrameRate
    },
    set maxFrameRate(rate: number) {
      record.options.maxFrameRate = rate
    },
    /** Runs a function after every frame that drew the view, with `{ delta, metrics }`;
     *  returns its remover. */
    onFrame(hook: (info: ViewFrameInfo) => void) {
      record.hooks.add(hook)
      return () => void record.hooks.delete(hook)
    },
    /** Takes the view out of the world: its GPU resources go, a canvas the world made for it
     *  too; the page's own canvas is kept. */
    dispose() {
      if (record.disposed) return
      record.disposed = true
      records.splice(records.indexOf(record), 1)
      record.observer?.disconnect()
      void record.handle?.release()
      record.handle = undefined
      record.release()
      world.invalidate()
    },
  }
}

/** What the page holds of a view. */
const worldView = (state: ViewsState, record: ViewRecord): WorldView =>
  joined(viewPlacement(state, record), viewSettings(state, record))

/** Whether the world's canvas, `drawn` at that size (`drawingSize`), is no longer drawn at the
 *  `size` a view was measured at. */
const resized = (
  drawn: Readonly<{ width: number; height: number }>,
  size: readonly [number, number],
) => drawn.width !== size[0] || drawn.height !== size[1]

/** Draws every view due in the frame under way, after its main image (`createDrawFrame`). */
function drawDue(state: ViewsState, refreshMs: number | null) {
  const { records, drawn, drawnRecords } = state
  // Written in place, cut to their count: emptied by `length = 0`, each gave its store back and the
  // next write made one, at each frame.
  let n = 0
  const now = frameStart()
  // The world canvas's drawing size, read at the first view over a rectangle of it.
  let over: Readonly<{ width: number; height: number }> | undefined
  for (let index = 0; index < records.length; index++) {
    const record = records[index]
    if (!record.handle || !record.host || !due(record, now, refreshMs)) continue
    // A view over a rectangle of the world's canvas follows that canvas's size, which no observer
    // of its own watches: measured again before it is drawn once that size moved; so is a view
    // whose camera keeps another shape (`shapeOf`).
    if (
      (record.viewport &&
        resized((over ??= drawingSize(state.world.canvas)), record.measuredOver)) ||
      !Object.is(shapeOf(record.camera), record.shapedAt)
    )
      measure(state, record)
    copyWorldCamera(record.camera, record.host, record.size[0] / record.size[1])
    const metrics = record.handle.render(record.host, index)
    const info = (record.info ??= { delta: 0, metrics })
    info.delta = record.drawnAt === -Infinity ? 0 : (now - record.drawnAt) / SECOND_MS
    info.metrics = metrics
    record.drawnAt = now
    drawn[n] = metrics
    drawnRecords[n++] = record
  }
  if (drawn.length !== n) drawn.length = drawnRecords.length = n
}

/** What the views of `world` keep, before any is added. */
const viewsState = (world: WorldOfViews): ViewsState => ({
  world,
  records: [],
  adopt: cameraAdopter(world.invalidate),
  explorer: null,
  drawn: [],
  drawnRecords: [],
  main: undefined,
  placed: undefined,
  drawnMain: { x: 0, y: 0, width: 0, height: 0 },
})

/**
 * THE WORLD'S VIEWS (`world.addView`): one scene drawn by several cameras, each into a canvas of
 * its own or over a rectangle of the world's. A view shares everything that does not depend on a
 * camera — the scene and its placements, the pages and their pools, the materials, the shadow
 * pool and the pages it renders, the physics, the clips — and owns what does: its cut, its
 * visibility and occlusion, its lighting resolve, its temporal history and its effects
 * (`../../frame/backend/state/persistentView.ts`). Each frame of the world draws the main view, then
 * every view due, in the order they were added, in one loop and on one budget.
 */
export function createWorldViews(world: WorldOfViews) {
  const state = viewsState(world)
  const { records, drawn, drawnRecords } = state
  return joined({
    addView: (options: ViewOptions) => addView(state, options),
    /** The page's views, in the order they were added. */
    get list() {
      return records.map((record) => record.view!)
    },
    /** The rectangle of the world's canvas its main view is drawn over, as held: what each frame
     *  reads, never copied. */
    mainRect: () => state.main,
    /** What each view draws from, in the order they were added, as held: what each frame reads,
     *  never copied (a terrain's levels, `../../modules/terrain/terrainCode.ts`). */
    sights: (): readonly ViewSight[] => records,
    /** The main view's rectangle (`world.viewport`), a copy; set, the open session draws the main
     *  view there from its next frame, and every session opened after. */
    get viewport(): ViewRect | undefined {
      return state.main && { ...state.main }
    },
    set viewport(rect: ViewRect | undefined) {
      state.main = rect && { x: rect.x, y: rect.y, width: rect.width, height: rect.height }
      placeMain(state)
      world.invalidate()
    },
    /** Before each frame: the main view placed where its picture is drawn now, its camera's shape
     *  followed (`placeMain`). */
    follow: () => placeMain(state),
    /** `session` opened: the main view is placed in it, every view is made in it, drawn once
     *  made; a session that closed takes its views with it. */
    attach(session: MeasuredWorld | null) {
      state.explorer = session
      state.placed = undefined
      placeMain(state)
      for (const record of records) {
        record.handle = undefined
        if (session) void opening(state, record, session)
      }
    },
    draw: (refreshMs: number | null) => drawDue(state, refreshMs),
    /** The frame's metrics carry the views it drew, whose hooks then run, after the world's. */
    drawnIn(metrics: { views?: readonly ViewFrameMetrics[] }) {
      metrics.views = drawn
    },
    dispatch() {
      for (const record of drawnRecords)
        if (!record.disposed) for (const hook of record.hooks) hook(record.info!)
    },
    /** The views leave with the world. */
    dispose() {
      for (const record of [...records]) record.view!.dispose()
    },
  })
}

/** A view of the world (`world.addView`): its own camera, canvas or rectangle, render scale,
 *  temporal antialiasing and frame cap, over the world's one scene. */
export interface WorldView extends JoinedObject {
  /** The canvas the view draws into. */
  readonly canvas: HTMLCanvasElement
  /** The world's guides (`world.guides`): a guide given this view's `camera` (`GuideLayer.camera`)
   *  is drawn in it alone — what makes a view a host of `controls.transform`, its handles sized for
   *  it and drawn in it alone. */
  readonly guides: Guides
  /** The camera the view looks through. */
  camera: Camera
  /** The rectangle of the world canvas the view is drawn over; `undefined` when the view has its
   *  own canvas. */
  viewport: ViewRect | undefined
  /** The render scale the view draws at, as `ViewOptions.renderScale`; set it to change it. */
  get renderScale(): number
  set renderScale(scale: RenderScale)
  /** The temporal antialiasing level of the view, as `ViewOptions.temporalAntialiasing`. */
  get temporalAntialiasing(): TemporalAntialiasingLevel
  set temporalAntialiasing(option: TemporalAntialiasingOption | null | undefined)
  /** The most frames a second the view is drawn, as `ViewOptions.maxFrameRate`; `Infinity`
   *  where no cap is set. */
  maxFrameRate: number
  /** Runs `hook` after each frame the view draws, with its frame info; returns a function that
   *  removes the hook. */
  onFrame(hook: (info: ViewFrameInfo) => void): () => void
  /** Removes the view from the world. */
  dispose(): void
}
