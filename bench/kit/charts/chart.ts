/**
 * A CHART (#1598): a small world made by code for one problem, whose right image is known — what a
 * person checks by eye in the site's Debug section, and what an engine proof (`proof`) holds,
 * failing if the problem comes back. Generic by construction: no asset, no scene of the bench, the
 * world built through the public families a page imports (`ChartEngine`), handed in. A chart module
 * imports only `packages/*` and `bench/kit/*`, no Node module and no DOM global: the site's page
 * and the Node bench run it as it is (`charts.test.ts` holds it). The site reads the charts from
 * `index.ts`, in its order, never from the folder.
 */
import type * as Engine from '../../../packages/sdk-browser/src/index.ts'
import type { ControlSpec, Value } from '../controls.ts'
import { lerp } from '../../../packages/math/src/scalar/reals.ts'

/** A point, an offset or a size of the world, in metres. */
export type Vec3 = readonly [number, number, number]

/** The point the share `u` of the way from `a` to `b`: `a` at 0, `b` at 1. */
export const between = (a: Vec3, b: Vec3, u: number): Vec3 => [
  lerp(a[0], b[0], u),
  lerp(a[1], b[1], u),
  lerp(a[2], b[2], u),
]

/** The world a chart dresses. */
export type ChartWorld = Engine.World

/** What a chart builds its world with: the five families a page imports that describe a scene,
 *  whole — a page hands its own, a proof the core's, which make the same nodes —; and, beside them,
 *  what a page has and a headless world may lack, each used only where it is handed (a hard chart,
 *  `hard.ts`, says what it shows without it): vertex lists built by hand (`geometry.createBuffer`
 *  takes them), pictures made by code, and the model compiler run in the page, which gives a world
 *  made by code its levels of detail and its HLOD — `world.scene.load` loads what it answers. The
 *  materials are the core's makers: the calls a page adds on its graphs (`GraphCalls`) are a page's
 *  alone. */
export interface ChartEngine {
  readonly geometry: typeof Engine.geometry
  readonly light: typeof Engine.light
  readonly material: Omit<typeof Engine.material, keyof Engine.GraphCalls>
  readonly math: typeof Engine.math
  readonly object: typeof Engine.object
  readonly buffer?: typeof Engine.buffer
  readonly texture?: typeof Engine.texture
  readonly prepareInBrowser?: typeof Engine.prepareInBrowser
}
/** A node a chart makes in its world. */
export type ChartNode = ReturnType<ChartEngine['object']['mesh']>
/** A light a chart makes. */
type ChartLight = ReturnType<ChartEngine['light']['spot']>
/** What moves in a ghost chart: a node, or a light that sweeps (the colour bounce's lamps). */
export type ChartMover = ChartNode | ChartLight
/** A colour a chart's mover carries its hue in: a material's or a light's. */
export type ChartPaint = ChartLight['color']

/** A chart's world at one instant: where its mover stands, where its camera stands and looks at. */
export interface ChartPose {
  readonly mover: Vec3
  readonly eye: Vec3
  readonly target: Vec3
}

/** A motion: the pose `t` seconds after it began, a pure function of `t` — the same pose at every
 *  call —, still at its last pose from `seconds` on. */
export interface ChartMotion {
  readonly seconds: number
  at(t: number): ChartPose
}

/** A box of the world, by its centre and its half sizes: a part whose place on the screen a proof
 *  reads. */
export interface ChartBox {
  readonly centre: Vec3
  readonly half: Vec3
}

/** Half the way from `a` to `b`, a millimetre at least: a face's thickness. */
const halfOf = (a: number, b: number) => Math.max((b - a) / 2, 0.001)

/** The box spanning `x0` to `x1`, `y0` to `y1`, `z0` to `z1`: a face where two are one. */
export function span(
  x0: number,
  x1: number,
  y0: number,
  y1: number,
  z0: number,
  z1: number,
): ChartBox {
  return {
    centre: [(x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2],
    half: [halfOf(x0, x1), halfOf(y0, y1), halfOf(z0, z1)],
  }
}

/** What `make` makes, once a key: a chart's paint, shape or content, made the first time it is
 *  asked and the same one at every ask after. */
export function madeOnce<T>() {
  const made = new Map<string, T>()
  return (key: string, make: () => T) => {
    let held = made.get(key)
    if (held === undefined) made.set(key, (held = make()))
    return held
  }
}

/** What a chart's `dress` hands back: the listener of its controls. */
export interface Dressed {
  /** Told the controls' values, and the key that changed (none at the start: every value). */
  onChange(values: Readonly<Record<string, Value>>, key?: string): void
}

/** Whether the change `key` a chart's `onChange` was told turned one of `names`: every one at the
 *  start, where it is told none. */
export const turned = (key: string | undefined, ...names: string[]) =>
  key === undefined || names.includes(key)

/** The histories a ghost chart's world may keep, of which its isolation leaves one on: the temporal
 *  resolve's, the view probes', the reflections', the shadow maps' cache of pages, the screen-space
 *  traces' — their reflections' filter and their indirect light's accumulation, where the view's
 *  settings name the screen's method — (`room.ts`, `isolation`). */
export type History = 'temporal' | 'bounce' | 'reflections' | 'shadowMaps' | 'screenTraces'

/** What carries the mover's signature, which its mark switches: its own colour — seen, bounced or
 *  reflected —, its shadow in the maps, its contact shadow; or its presence in every pass that
 *  lights the room — its shadows, its imprints and fields, its reflections —, the carrier of a chart
 *  of every pass at once. */
export type Carrier = 'colour' | 'shadow' | 'contactShadow' | 'presence'

/** What a chart a ghost proof holds isolates: the one history that can trail, what carries the
 *  mover's signature into it, the switch of that signature, and the switch of the isolation itself.
 *  A chart of every pass at once — a street's case, where trails no chart of one pass shows can meet
 *  (`car.ts`) — isolates none: every history its world keeps (`'every'`), its mover present in
 *  each. */
export interface Isolation {
  readonly history: History | 'every'
  readonly carrier: Carrier
  /** Shows or hides the mover's signature and nothing else of it — its colour made a grey, which
   *  carries no hue (`greyOf`), its shadow not cast, or the mover drawn but kept from every pass
   *  that lights the room —, from the next frame. A proof's twin walks the motion with it hidden
   *  and shows it at the stop (`tests/gpu/ghost/ghostPlay.ts`). */
  mark(shown: boolean): void
  /** On, keeps out of the world the passes that are not under test and its nodes from those that
   *  would carry the mover into another history, so that one history alone can leave a trail: the
   *  proof's view. Off, gives every pass back to the quality preset and every node its switches as
   *  made: the whole engine, the page's view (`room.ts`, `isolation`). Off till it is told: on a
   *  page the chart's `isolated` control tells it (`GHOST_CONTROLS`), a ghost proof sets it on where
   *  it dresses the chart (`tests/gpu/ghost/ghostWorld.ts`). None for a chart of every pass at
   *  once. */
  readonly isolate?: (on: boolean) => void
}

/** What a ghost chart's `dress` hands back beside it: what a page and a proof both need to replay
 *  its motions. */
export interface GhostDressed extends Dressed {
  /** The node that moves, or the light. */
  readonly mover: ChartMover
  /** What it isolates, where a ghost proof holds it; none for a chart judged otherwise. */
  readonly isolates?: Isolation
  /** The motions, by the name the `motion` control gives; all end on one pose. */
  readonly motions: Readonly<Record<string, ChartMotion>>
  /** The camera's vertical field, in degrees, `place` sets. */
  readonly fov: number
  /** The mover's signature, a weight per display channel (red, green, blue): the measure
   *  `dot(rgb, signature)` is what the pass under test would smear of the mover and noise would
   *  not — its hue, its weights summing to zero, so zero on any grey; or its darkness. */
  readonly signature: Vec3
  /** Writes `pose` into the world: the mover's place, the camera's eye and aim. */
  place(pose: ChartPose): void
  /** The boxes whose image a motion moves at `pose` — the mover's first, then what it lights or
   *  shades, a foreground a moving camera sweeps: the wake is the screen they swept and left. */
  boxes(pose: ChartPose): readonly ChartBox[]
  /** Where the mover's signature shows at rest, which its proof finds it at (the chart's
   *  soundness); its boxes at rest where left out. */
  readonly showsAt?: readonly ChartBox[]
  /** The places of its mirror, by name, where the reflections' rays leave the screen at rest, which
   *  its proof reads for black against the engine's reference (`tests/gpu/ghost/mirrorBlack.ts`);
   *  none for a chart without a mirror. */
  readonly mirrorPlaces?: Readonly<Record<string, ChartBox>>
}

/** Whether `dressed` is a ghost chart's: it walks motions. */
export const isGhost = (dressed: Dressed): dressed is GhostDressed => 'motions' in dressed

/** A chart, as the site's Debug section lists it. Its words are English; the site translates
 *  `title`, `shows`, `right` and each control's key. `shows` and `right` reach the reader in a
 *  narrow banner over the image: two short sentences each at most, plain words, no parenthesis. */
export interface Chart<D extends Dressed = Dressed> {
  /** Kebab case, stable: the page's address and the key of its words. Its module is `<id>.ts`. */
  readonly id: string
  readonly title: string
  /** What the chart exercises. */
  readonly shows: string
  /** What a right image is, in one or two sentences a person can check by eye. */
  readonly right: string
  /** The repository path of the engine proof that holds it. */
  readonly proof: string
  /** The lot that owes the proof while its file is not yet on disk; gone once it is. */
  readonly owed?: string
  /** Its settings panel (`../controls.ts`). */
  readonly controls?: Readonly<Record<string, ControlSpec>>
  /** Whether the stats panel opens with the page. */
  readonly stats?: boolean
  /** Builds the chart's content in `world` with the families of `engine`. */
  dress(world: ChartWorld, engine: ChartEngine): D
}
