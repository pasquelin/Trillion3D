import type { NotedStep, WorldLoadingStep } from './steps.ts'
import { clamp } from '../../../../../math/src/scalar/reals.ts'

/**
 * The share each step weighs in the whole opening of a world, from its creation to its first image
 * shown (`WorldLoading.progress`); they add up to one. A step that counts its work (`completed`,
 * `total`) moves its share as its count does; one that counts nothing adds its share only once it
 * ends — a later step begun —, never by the time it takes. The device, the models and the meshes
 * made by code go side by side, each its own share; the session's steps then go one after another
 * (`OPENING_ORDER`), a step left out ended as a later one begins. The first image's share is
 * added only as it is shown: the opening is whole then, and only then.
 * @internal
 */
export const LOADING_SHARES = {
  device: 0.02,
  models: 0.2,
  meshes: 0.08,
  opening: 0.02,
  cache: 0.03,
  scene: 0.05,
  textures: 0.03,
  blendResources: 0.01,
  visibilityPrograms: 0.04,
  transparentCompaction: 0.01,
  lightingPrograms: 0.04,
  directLights: 0.01,
  shadowPipelines: 0.03,
  globalPasses: 0.03,
  gpuCut: 0.03,
  coverageBootstrap: 0.02,
  firstImagePrograms: 0.04,
  pages: 0.25,
  fields: 0.04,
  image: 0.02,
} as const satisfies Partial<Record<WorldLoadingStep, number>>

/** The session's steps in the order its opening takes them, the first image last.
 *  @internal */
export const OPENING_ORDER = [
  'opening',
  'cache',
  'scene',
  'textures',
  'blendResources',
  'visibilityPrograms',
  'transparentCompaction',
  'lightingPrograms',
  'directLights',
  'shadowPipelines',
  'globalPasses',
  'gpuCut',
  'coverageBootstrap',
  'firstImagePrograms',
  'pages',
  'fields',
  'image',
] as const satisfies readonly (keyof typeof LOADING_SHARES)[]

/** Each of the session's steps: where it begins in the opening — the shares of those before it —
 *  and its own share. */
const SESSION_STEPS: ReadonlyMap<WorldLoadingStep, { start: number; share: number }> = new Map(
  OPENING_ORDER.map((step, i) => [
    step,
    {
      start: OPENING_ORDER.slice(0, i).reduce((sum, before) => sum + LOADING_SHARES[before], 0),
      share: LOADING_SHARES[step],
    },
  ]),
)

/** The share of a step done by its count; naught where it counts nothing. */
const counted = ({ completed, total }: NotedStep) =>
  completed !== null && total !== null && total > 0 ? clamp(completed / total, 0, 1) : 0

/** The opening's progress as a world holds it: each part done, one each at most, forward only. */
export type OpeningProgress = {
  device: number
  models: number
  meshes: number
  /** The session's steps done: the shares of those ended and the count of the one under way. */
  session: number
  /** The whole, as last said. */
  done: number
}

/** The opening's progress at the world's creation: naught done. */
export const progressAtStart = (): OpeningProgress => ({
  device: 0,
  models: 0,
  meshes: 0,
  session: 0,
  done: 0,
})

/** What the opening stands at now, as the world's loading reads it (`state.ts`): its device
 *  granted, its models' bytes (`null` none told), whether a load is in flight, the meshes' count
 *  noted, and the session's step under way (`null` before its session's first step). */
export type OpeningNow = {
  device: boolean
  models: { completed: number; total: number } | null
  loading: boolean
  meshes: NotedStep | null
  session: NotedStep | null
}

/**
 * Moves `progress` forward to what `now` says — never back — and returns the whole: each part as
 * its count says, the meshes whole once the session's steps begin, the models too where none is in
 * flight then; the first image's own share never (only its being shown makes the whole).
 */
export function advanceProgress(progress: OpeningProgress, now: OpeningNow) {
  const up = (key: keyof OpeningProgress, value: number) => {
    if (value > progress[key]) progress[key] = value
  }
  if (now.device) up('device', 1)
  if (now.models) up('models', counted({ step: 'models', ...now.models }))
  if (now.meshes) up('meshes', counted(now.meshes))
  const step = now.session && SESSION_STEPS.get(now.session.step)
  if (now.session && step) {
    up('meshes', 1)
    if (!now.loading) up('models', 1)
    up('session', step.start + step.share * counted(now.session))
  }
  const { device, models, meshes } = LOADING_SHARES
  // The image's share is the last and never counted: the sum stays under one till it is shown.
  up(
    'done',
    Math.min(
      1 - LOADING_SHARES.image,
      device * progress.device +
        models * progress.models +
        meshes * progress.meshes +
        progress.session,
    ),
  )
  return progress.done
}

/** The models' loads all ended: their bytes are whole. */
export const modelsEnded = (progress: OpeningProgress) => void (progress.models = 1)
