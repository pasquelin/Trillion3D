/**
 * The steps a person waits through while a world opens and loads, each by a stable id and its
 * English words (`LOADING_WORDS`): what `world.loading` says, and what the engine's indicator
 * shows in the page's words where it gives them. The opening's steps are those its world and its
 * session note (`../../openWatch.ts`): the meshes made by code read and cut before the session
 * opens (`../runtime.ts`, `worldResolution`), the session about to open (`../runtimeParts.ts`), the
 * preparation's phases, then each named step of the GPU preparation (`frame/prepare/preparePages.ts`,
 * `preparePhases.ts`, `cut.ts`), read here into their ids. Its frames then say the first view's
 * pages and the run-time fields its first image waits for (`state.ts`). Whatever the step, while a
 * read waits on the network (`../../../geometry/cluster/connectivity.ts`), the host it waits on is
 * what is waited for (`network`, `waitingFor`); while the page is hidden, the page to be shown
 * (`hidden`).
 */
export const LOADING_WORDS = {
  /** The graphics device asked of the browser, before anything is drawn. */
  device: 'Asking for the graphics device',
  /** The world's models fetched and read. */
  models: 'Loading the models',
  /** The meshes made by code read and cut before the session opens, with their count. */
  meshes: 'Preparing the meshes',
  /** The session opening the view, or a step of its preparation with no words of its own. */
  opening: 'Opening the view',
  /** The scene's cache read, its manifest first. */
  cache: 'Reading the cache',
  /** The scene and its resources read into the session. */
  scene: 'Reading the scene',
  /** The pages of the first view loaded, with their count. */
  pages: 'Loading the pages of the view',
  /** The run-time distance fields of the meshes the first image waits for, with their count. */
  fields: 'Building the distance fields of the meshes',
  /** The textures prepared on the GPU. */
  textures: 'Preparing the textures',
  /** The resources of the see-through surfaces prepared on the GPU. */
  blendResources: 'Preparing the see-through surfaces',
  /** The programs that find what the view sees compiled. */
  visibilityPrograms: 'Compiling the visibility programs',
  /** The layers of the see-through surfaces prepared on the GPU. */
  transparentCompaction: 'Preparing the see-through layers',
  /** The lighting and antialiasing programs compiled. */
  lightingPrograms: 'Compiling the lighting programs',
  /** The direct lights prepared on the GPU. */
  directLights: 'Preparing the lights',
  /** The shadow programs compiled. */
  shadowPipelines: 'Compiling the shadow programs',
  /** The programs of the light passes over the whole view compiled. */
  globalPasses: 'Compiling the light passes',
  /** The geometry cut on the GPU to what the view needs. */
  gpuCut: 'Cutting the geometry for the view',
  /** The first cut prepared from what the view covers. */
  coverageBootstrap: 'Preparing the first cut',
  /** The programs the first image draws with compiled. */
  firstImagePrograms: 'Compiling the programs of the first image',
  /** The first image drawn and presented. */
  image: 'Drawing the first image',
  /** A read waiting on the network, whatever the step: once its host is known, its words name it
   *  (`waitingFor`). */
  network: 'Waiting for the network',
  /** The page hidden — a background tab, a minimised window —, whatever the step: a hidden page
   *  opens no session and draws no image, so the image waits for the page to be shown. */
  hidden: 'Waiting for the page to be shown',
} as const

/** The words of the step `network` once the host waited on is known: the network down there, or
 *  the page's own policy (`connect-src`) blocking it, which a request cannot tell apart. */
export const waitingFor = (host: string) =>
  `Waiting for ${host} (network, or blocked by the page's policy)`

/** A step a person waits through (`LOADING_WORDS`). */
export type WorldLoadingStep = keyof typeof LOADING_WORDS

/** The named steps of the GPU preparation, by the name the engine notes each under. */
const PREPARATION_STEPS: Readonly<Record<string, WorldLoadingStep>> = {
  textures: 'textures',
  'blend resources': 'blendResources',
  'visibility programs': 'visibilityPrograms',
  'transparent compaction': 'transparentCompaction',
  'lighting and antialiasing programs': 'lightingPrograms',
  'direct lights': 'directLights',
  'shadow pipelines': 'shadowPipelines',
  'global passes': 'globalPasses',
  'GPU cut': 'gpuCut',
  'coverage bootstrap': 'coverageBootstrap',
  'programs of the first image': 'firstImagePrograms',
}

/** The preparation's phases (`session.ts`, `progress`), by the phase each is noted under. */
const PREPARATION_PHASES: Readonly<Record<string, WorldLoadingStep>> = {
  manifest: 'cache',
  scene: 'scene',
  resources: 'scene',
  pages: 'pages',
  ready: 'image',
}

/** A step as the opening noted it: its id and its count, where it has one. */
export type NotedStep = {
  step: WorldLoadingStep
  completed: number | null
  total: number | null
}

const count = (value: unknown) =>
  typeof value === 'number' && Number.isFinite(value) ? value : null

/**
 * The step a note of the opening (`phase`, `message`, `context`, as `diagnose` says it) names:
 * the world's meshes read and cut with their count (`contents`), its session about to open
 * (`opening`), a phase of the preparation with its count, or a named step of the GPU preparation
 * — a cut's sub-step (`GPU cut: pack`) is its cut's; any other step of it is the view opening.
 * `null` for a note that names no step (a capability granted, the configuration, a disposal).
 */
export function stepOfNote(
  phase: string,
  message: string,
  context: Readonly<Record<string, unknown>> = {},
): NotedStep | null {
  if (phase === 'contents')
    return { step: 'meshes', completed: count(context.completed), total: count(context.total) }
  if (phase === 'opening') return { step: 'opening', completed: null, total: null }
  if (phase === 'preparation') {
    const step = PREPARATION_PHASES[String(context.phase)] ?? 'opening'
    return { step, completed: count(context.completed), total: count(context.total) }
  }
  if (phase !== 'engine-preparation-step') return null
  const named = PREPARATION_STEPS[message] ?? PREPARATION_STEPS[message.split(':')[0]]
  return { step: named ?? 'opening', completed: null, total: null }
}
