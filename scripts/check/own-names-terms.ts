// The names `check:own-names` refuses (`scripts/check/check-own-names.ts`): the products of another
// engine's maker, its console variables, the names it gave its systems and their initials, "the
// reference" written for that engine, and the symbols of its sources our comments cite; the names
// of the libraries we read, which are none of them; and the few places that must name a product,
// each with why. The universal words of 3D — clipmap, froxel, hierarchical Z, distance field,
// radiosity, reservoir, final gather, bent normal, sky light, hair strands, light shafts, HLOD,
// virtual texturing, cascades — are none of them.

/** A forbidden term: its name in a report and in the baseline, and the spellings of its words.
 *  `plural`: its last word may end in `s`. `proper`: alone and in lower case it is an English word
 *  or a unit (`lumen`, `chaos`), counted only capitalised or inside an identifier. `identifier`: in
 *  any case it is English (`heterogeneous`, `short range`), counted only as a name of code — its
 *  words joined by nothing or `_` (`shortRange`, `SHORT_RANGE`), one word glued to a letter, a digit
 *  or `_` (`heterogeneousCameraOf`). `notBefore`: the words after it that give it another
 *  meaning. */
export type Term = {
  name: string
  spellings: readonly (readonly string[])[]
  plural?: boolean
  proper?: boolean
  identifier?: boolean
  notBefore?: ReadonlySet<string>
}

const one = (name: string, extra: Omit<Term, 'name' | 'spellings'> = {}): Term => ({
  name,
  spellings: [name.toLowerCase().split(' ')],
  ...extra,
})
const plural = (name: string) => one(name, { plural: true })

/** "the reference" followed by one of these is a picture or a number compared with, no engine. */
const COMPARED_WORDS = `image images picture pictures frame frames render renders capture captures
strip strips value values matrix matrices vector point points pixel pixels colour color data result
results output outputs solution file files run runs measure measurement count sample samples scene
scenes table list copy path tracer time times curve plane position direction length size
implementation set level white`
const COMPARED = new Set(COMPARED_WORDS.split(/\s+/))

export const TERMS: readonly Term[] = [
  // Products and their maker.
  one('Unreal'),
  one('UE'),
  one('Epic Games'),
  one('Epic', { proper: true }),
  one('Lumen', { proper: true }),
  one('Nanite'),
  { name: 'MegaLights', spellings: [['megalights'], ['mega', 'lights']] },
  one('Substrate', { proper: true }),
  one('Niagara'),
  one('Chaos', { proper: true }),
  { name: 'Metahuman', spellings: [['metahuman'], ['meta', 'human']], plural: true },
  // The names its systems were given.
  plural('virtual shadow map'),
  plural('virtual shadow'),
  plural('VSM'),
  one('SMRT'),
  plural('screen probe'),
  plural('surface cache'),
  plural('mesh card'),
  plural('card atlas'),
  one('short range AO'),
  one('short range GI'),
  one('short range occlusion'),
  one('short range', { identifier: true }),
  one('hit lighting'),
  plural('translucency lighting volume'),
  plural('translucency volume'),
  one('translucency lighting'),
  one('translucency GI'),
  plural('global distance field'),
  plural('mesh distance field'),
  plural('capsule shadow'),
  plural('light function'),
  {
    name: 'volumetric lightmap',
    spellings: [
      ['volumetric', 'lightmap'],
      ['volumetric', 'light', 'map'],
    ],
    plural: true,
  },
  plural('lighting channel'),
  one('single layer water'),
  plural('heterogeneous volume'),
  one('heterogeneous', { identifier: true }),
  plural('local fog volume'),
  plural('local fog'),
  plural('HDRI backdrop'),
  one('world partition'),
  plural('pawn'),
  { name: 'spring arm', spellings: [['spring', 'arm'], ['springarm']], plural: true },
  one('custom depth'),
  plural('reflection capture'),
  plural('sequencer'),
  plural('cine camera'),
  { name: 'physics asset', spellings: [['physics', 'asset'], ['physicsasset']], plural: true },
  { name: 'anim graph', spellings: [['anim', 'graph'], ['animgraph']], plural: true },
  { name: 'blend space', spellings: [['blend', 'space'], ['blendspace']], plural: true },
  plural('material function'),
  plural('radiance cache'),
  // The engine named without its name.
  one('the reference', { notBefore: COMPARED }),
  plural('reference engine'),
]

/** A console variable of that engine (`r.Lumen.*`, `r.Shadow.Virtual.Cache`): `r.` and
 *  capitalised segments, or one segment opened by a quote or a backtick — never a field read
 *  (`r.P`, `r.NoV`). */
const DOTTED = /(?<![\w$.])r\.[A-Z][A-Za-z0-9]*(?:\.(?:[A-Z][A-Za-z0-9]*|\*))+/
const QUOTED = /(?<=[`'"])r\.[A-Z][A-Za-z0-9]+/
export const CONSOLE_VARIABLE = new RegExp(`${DOTTED.source}|${QUOTED.source}`, 'g')
export const CONSOLE_TERM = 'r.* console variable'

/** The initials that engine's names give two of its systems, opening a name of code before a
 *  capital: `hv`, `Hv` or `HV_` for its heterogeneous volume, our density volume (`hvView`,
 *  `HV_BINDING`), and `tv`, `Tv` or `TV_` for its translucency volume, our translucent light volume
 *  (`tvSlab`, `TvTexel`, `TV_SH_WGSL`). Before a small letter or `_`, or alone, the letters are
 *  another word (`tv_sec`, a triangle's `tv`). */
export const INITIALS: readonly { name: string; pattern: RegExp }[] = [
  { name: 'HV initials', pattern: /(?<![\w$])(?:[hH]v[A-Z]|HV_[A-Z0-9])/g },
  { name: 'TV initials', pattern: /(?<![\w$])(?:[tT]v[A-Z]|TV_[A-Z0-9])/g },
]

/** The names of code another engine gave its collision words — its channels, its profiles, the
 *  switches of what a body takes part in, the field of the channel a body is on —, which ours
 *  replaced (`collisionChannels.ts`; the old ones read in `renamedNames.ts`). Each is counted only
 *  spelt as that engine's code spells it, or as a constant (`physicsBody`, `PHYSICS_BODY`), glued
 *  to no letter before it nor a small letter after it, its last word a plural where `plural`: in
 *  another case or glued so, the same words are ours, English or a library's —
 *  `PhysicsBodyOptions`, a script's `ObjectType`, `createWorldDynamic`, `createBlockAllocator`, a
 *  saved model's `noCollision` list, the physics library's `cNoCollisionValue`. */
export const FOREIGN_CODE_NAMES: readonly { name: string; plural?: boolean }[] = [
  { name: 'worldStatic' },
  { name: 'worldDynamic' },
  { name: 'physicsBody' },
  { name: 'engineTrace' },
  { name: 'gameTrace' },
  { name: 'NoCollision' },
  { name: 'BlockAll' },
  { name: 'BlockAllDynamic' },
  { name: 'OverlapAll' },
  { name: 'OverlapAllDynamic' },
  { name: 'IgnoreOnlyAvatar' },
  { name: 'OverlapOnlyAvatar' },
  { name: 'CharacterMesh' },
  { name: 'PhysicsActor' },
  { name: 'InvisibleWall' },
  { name: 'InvisibleWallDynamic' },
  { name: 'queryOnly' },
  { name: 'physicsOnly' },
  { name: 'queryAndPhysics' },
  { name: 'objectType', plural: true },
]

/** A backticked word of a comment or a doc citing a symbol of another engine's sources
 *  (`cited-symbols.ts`). */
export const FOREIGN_SYMBOL_TERM = 'foreign symbol'

/** Names of camel words our comments and docs cite from the libraries and formats we read, which
 *  our code neither declares nor uses: no other engine's symbols. */
export const LIBRARY_NAMES: readonly string[] = [
  // The browser's exceptions, by their names.
  'AbortError',
  'DataCloneError',
  'InvalidStateError',
  'NotAllowedError',
  'NotFoundError',
  'NotSupportedError',
  'OperationError',
  'QuotaExceededError',
  'SecurityError',
  'TimeoutError',
  'VersionError',
  // The scene formats' schemas, records and properties the compiler reads.
  'CustomData',
  'CylinderLight',
  'DomeLight',
  'FaceSet',
  'GeometryLight',
  'PolyMesh',
  'PortalLight',
  'ShadowAPI',
  'ShapingAPI',
  'TransparencyFactor',
  'TransparentColor',
  'UsdLux',
  // A scene library's faces and geometry, which a bench oracle and the sphere's parts follow.
  'BackSide',
  'DoubleSide',
  'FrontSide',
  'SphereGeometry',
  // The physics library's settings our vehicle reads.
  'VehicleTransmissionSettings',
  // An image container's format, the system's resident memory counter, the WebGPU
  // implementation's runner the bench drives.
  'AsyncRunner',
  'RssAnon',
  'VkFormat',
]

/** A place allowed to name a product: a file, and the lines of it that may (all when none). */
export type Allowed = { file: string; line?: RegExp }

/** The pattern each guard test below lists the products in. */
const GUARD = /unreal\|epic/i

export const ALLOWED: readonly Allowed[] = [
  // The rename that takes those names out spells each one it replaces: its map, its tests and its
  // replace, and the delta it writes of the public names it replaced, old beside new, for the site
  // and the editor.
  { file: 'scripts/rename/own-names-map.json' },
  { file: 'scripts/rename/public-delta.md' },
  // The pass census records each part as a hash of base64 letters, which may happen to hold two
  // capitals the gate reads as a product's initials: a recorded value, no word.
  {
    file: 'packages/sdk-browser/src/frame/slots/census.golden.json',
    line: /^\s*"\w+": "[\w-]{12} \d+",?$/,
  },
  // The delta's writer, whose lists of the names only written and of the SDK exports spell the old
  // names it writes beside the new.
  { file: 'scripts/rename/rename-delta-names.ts' },
  { file: 'scripts/rename/rename-own-names.test.ts' },
  { file: 'scripts/rename/rename-own-names-plan.test.ts' },
  { file: 'scripts/rename/rename-text.ts' },
  { file: 'scripts/rename/rename-article.ts' },
  // The engine reads what a page or a saved file still writes under a name the rename replaced: its
  // table spells each old name beside the new one it is read as.
  { file: 'packages/sdk-core/src/contracts/renamedNames.ts' },
  // Its tests write old names as a page writes them, to prove they are read as the new ones.
  { file: 'packages/sdk-core/src/contracts/renamedNames.test.ts' },
  { file: 'packages/sdk-browser/src/api/renamedFields.test.ts' },
  // A body's collision and a physics query written under their old names, to prove they are read
  // as the new ones; a ragdoll's behaviour asked under an old channel name, likewise.
  { file: 'packages/sdk-core/src/physics/renamedCollision.test.ts' },
  { file: 'packages/sdk-browser/src/physics/renamedQuery.test.ts' },
  {
    file: 'packages/sdk-browser/src/physics/ragdoll/ragdollBehaviourActsHits.test.ts',
    line: /channel: 'physicsBody'/,
  },
  // A behaviour's option given an earlier channel's name where its list holds none: refused, no
  // rename said.
  {
    file: 'packages/sdk-browser/src/physics/ragdoll/ragdollPerformStrike.test.ts',
    line: /pawn/,
  },
  // The type checker's own field of an indexed access type (`T[K]`), which a script of the SDK's
  // names reads: the language's word, none of that engine.
  { file: 'scripts/sdkApi/declared-names.ts', line: /node\.objectType\b/ },
  // A licence's own identifier, which names its vendor: the audit must read it as written.
  { file: 'scripts/release/asset-license-audit.ts', line: /quixel-epic-engine/ },
  // Each test below asserts that no product name reaches the text of a generated shader, so its
  // pattern lists the names it refuses; its other lines are counted.
  // The object shadow pass's program.
  { file: 'packages/sdk-browser/src/blend/objectShadow/objectShadow.test.ts', line: GUARD },
  // The shadow casters' debug colouring program.
  {
    file: 'packages/sdk-browser/src/lighting/shadows/pagedShadow/debug/casterColor.test.ts',
    line: GUARD,
  },
  // The resampled bounce gather's programs.
  {
    file: 'packages/sdk-browser/src/modules/bounce/resampledGather/resampledGather.test.ts',
    line: GUARD,
  },
  // The path tracer's cloud program.
  { file: 'packages/sdk-browser/src/modules/pathTracing/cloudWgsl.test.ts', line: GUARD },
  // The path tracer's programs.
  { file: 'packages/sdk-browser/src/modules/pathTracing/programs.test.ts', line: GUARD },
  // The path tracer's hit shading program.
  { file: 'packages/sdk-browser/src/modules/pathTracing/shadeHitWgsl.test.ts', line: GUARD },
  // The cube captures' programs.
  { file: 'packages/sdk-browser/src/modules/cubeCaptures/wgsl.test.ts', line: GUARD },
  // The per-object shadow projection's local and sun programs.
  {
    file: 'packages/sdk-browser/src/modules/shadows/perObject/objectShadowProject.test.ts',
    line: GUARD,
  },
  // The paged shadows' debug view program.
  {
    file: 'packages/sdk-browser/src/modules/shadows/pagedShadow/projection/visualize.test.ts',
    line: GUARD,
  },
]
