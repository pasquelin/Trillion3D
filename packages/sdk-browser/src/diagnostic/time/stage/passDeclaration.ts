// How a GPU pass declares itself to the profile: its label, its stage and its block, once, in the
// label module the pass reads its label from. The pass table gathers those declarations
// (`passTable.ts`); this module imports nothing, so a label module stays as light as its words.

/** The groups the instruments read the stages in: what moves the world, what the engine chooses
 *  and brings to the GPU, the commands, the surfaces drawn, their light, the image finished, and
 *  what stands apart from the image. */
export type StageGroup = 'scene' | 'cut' | 'commands' | 'surfaces' | 'light' | 'image' | 'apart'

/** Each stage the WebGPU engine can name, in the order they occur, with its group (`StageGroup`):
 *  a stage declares both at once, so none is left ungrouped. The last two are no work of the
 *  image: `outside`, the work the engine submits outside the images (a texture tile served, a
 *  page installed, a sky captured), timed while a reader of the frame's time is open
 *  (`world.diagnostic.time`), each encoder between two empty compute passes that carry its
 *  timestamps, inside the span they measure (`../gpu/outside.ts`); `diagnostic`, what an
 *  instrument adds, so the profile separates its cost from the engine's. */
export const WEBGPU_STAGE_GROUPS = {
  physics: 'scene',
  animations: 'scene',
  lights: 'scene',
  cutAdoption: 'cut',
  selection: 'cut',
  transparents: 'surfaces',
  residency: 'cut',
  hostPages: 'cut',
  uploads: 'cut',
  textures: 'cut',
  encode: 'commands',
  submit: 'commands',
  hiZ: 'surfaces',
  geometry: 'surfaces',
  coplanar: 'surfaces',
  surfaceCache: 'light',
  shadows: 'light',
  lightLists: 'light',
  bounce: 'light',
  reflections: 'light',
  lighting: 'light',
  antialiasing: 'image',
  effects: 'image',
  present: 'image',
  outside: 'apart',
  diagnostic: 'apart',
} as const satisfies Readonly<Record<string, StageGroup>>

/** A stage of the WebGPU engine's profile. */
export type WebgpuStage = keyof typeof WEBGPU_STAGE_GROUPS

/** The stages the WebGPU engine can name, in the order they occur (`WEBGPU_STAGE_GROUPS`). */
export const WEBGPU_STAGES = /* @__PURE__ */ Object.keys(
  WEBGPU_STAGE_GROUPS,
) as readonly WebgpuStage[]

/**
 * The two blocks of a frame that can be set against a published profile, and nothing else.
 * `visibility` is building the visibility buffer: selection, Hi-Z and raster.
 * `materials` is writing surfaces from that buffer. Everything else is `other`: shadows, light
 * lists, bounce, transparents, deferred lighting and present — putting any of those in a block
 * would inflate a comparison instead of serving it, so they stay outside AND named, each pass
 * keeping its duration.
 */
export type GpuPassBlock = 'visibility' | 'materials' | 'other'

/** Where the profile files a pass's duration: its stage and its block. */
export type PassFiling = { readonly stage: WebgpuStage; readonly block: GpuPassBlock }

/** A pass the engine begins under `label`, filed on its stage and block. */
export type PassDeclaration = PassFiling & { readonly label: string }

/** A family of passes whose labels all open with `prefix`, filed on one stage and block: passes
 *  whose labels carry what they work on (a chunk, a set, a kernel) and so cannot be listed. */
type PassFamilyDeclaration = PassFiling & { readonly prefix: string }

/** Declares a pass: the one place its label meets its stage and block. */
export const definePass = (pass: PassDeclaration): PassDeclaration => Object.freeze(pass)

/** Declares a family of passes by the prefix their labels open with. */
export const definePassFamily = (family: PassFamilyDeclaration): PassFamilyDeclaration =>
  Object.freeze(family)
