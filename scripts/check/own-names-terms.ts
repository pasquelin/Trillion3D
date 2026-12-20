// The names `check:own-names` refuses (`scripts/check/check-own-names.ts`): one engine maker's
// products, its console variables, the names it gave its systems and their initials, "the
// reference" written for that engine, and the symbols of its sources our comments cite; and the
// other products named in comparison (engines, physics libraries, scene libraries); and the names
// of the libraries we read, which are none of them. The few places that must name a product, each
// with why, are in `own-names-allowed.ts`. The universal words of 3D — clipmap, froxel,
// hierarchical Z, distance field, radiosity, reservoir, final gather, bent normal, sky light, hair
// strands, light shafts, HLOD, virtual texturing, cascades — are none of them.

/** A forbidden term: its name in a report and in the baseline, and the spellings of its words.
 *  `plural`: its last word may end in `s`. `proper`: alone and in lower case it is an English word
 *  or a unit (`lumen`, `chaos`), counted only capitalised or inside an identifier. `identifier`: in
 *  any case it is English (`heterogeneous`, `short range`), counted only as a name of code — its
 *  words joined by nothing or `_` (`shortRange`, `SHORT_RANGE`), one word glued to a letter of a
 *  script with case, a digit or `_` (`heterogeneousCameraOf`). `notBefore`: the words after it that
 *  give it another meaning. */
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

/** The two products `ALLOWED` (`own-names-allowed.ts`) names by their term, written once so that a
 *  rename moves both. */
export const UNITY = 'Unity'
export const THREE_JS = 'three.js'

/** "the reference" followed by one of these is a picture or a number compared with, no engine. */
const COMPARED_WORDS = `image images picture pictures frame frames render renders capture captures
strip strips value values matrix matrices vector point points pixel pixels colour color data result
results output outputs solution file files run runs measure measurement count sample samples scene
scenes table list copy path tracer time times curve plane position direction length size
implementation set level white`
const COMPARED = new Set(COMPARED_WORDS.split(/\s+/))
/** What follows `reference` in a term of its own (`reference engine`, plural). */
const REFERENCE_NOUNS = ['engine', 'editor']
/** What "the reference" is not before: a word of `COMPARED`, or a word of `REFERENCE_NOUNS`,
 *  singular or plural, whose term counts it under its own name. */
const NOT_THE_REFERENCE = new Set([...COMPARED, ...REFERENCE_NOUNS.flatMap((w) => [w, `${w}s`])])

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
  // The other products, engines and libraries, named in comparison. `proper` where the lower-case
  // word is English (`unity`, `frostbite`); a name that is an identifier of ours in lower case
  // (`physX`), spelt with a dot (`three.js`) or of two words that are prose alone (`natural
  // motion`, `play canvas`) is in `OTHER_PRODUCTS`.
  one('Euphoria'),
  one(UNITY, { proper: true }),
  one('Godot'),
  one('Havok'),
  // A scene library spelt without its dot, one name with its dotted spelling of `OTHER_PRODUCTS`.
  { name: THREE_JS, spellings: [['threejs']] },
  { name: THREE_JS, spellings: [['three', 'js']], identifier: true },
  { name: 'Babylon.js', spellings: [['babylonjs']] },
  { name: 'Babylon.js', spellings: [['babylon', 'js']], identifier: true },
  one('Frostbite', { proper: true }),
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
  one('the reference', { notBefore: NOT_THE_REFERENCE }),
  ...REFERENCE_NOUNS.map((noun) => plural(`reference ${noun}`)),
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

/** A name of two English words, counted joined (`naturalmotion`, `naturalMotion`, `NaturalMotion`,
 *  `natural_motion`, `NATURAL_MOTION`) or with both words capitalised (`Natural Motion`), never
 *  with the second in lower case after a space: `Natural motion of the arms` and `Play canvas`
 *  may open a sentence. */
const pair = (first: string, second: string) => {
  const cap = (word: string) => word[0]!.toUpperCase() + word.slice(1)
  const [F, S] = [cap(first), cap(second)]
  const joined = `${first}_?(?:${second}|${S})|${F}(?:_?${S}|${second})|${F}[ -]${S}`
  const upper = `${first.toUpperCase()}_?${second.toUpperCase()}`
  return new RegExp(`(?<![A-Za-z])(?:${joined}|${upper})(?![a-z])|(?<=[a-z])${F}${S}(?![a-z])`, 'g')
}

/** The other products the word scanner cannot spell, counted by their pattern: `PhysX` (and the
 *  constant `PHYSX`) with that capital X, which our own field `physX` (a physical x) has not, and
 *  `physx` alone, a package name; `three.js` or `Babylon.js` with their dot or their hyphen and
 *  not another word (`three.encode()`, `three js files`, `three-jsons`), `THREE.` before a
 *  capital (`THREE.Mesh`), and `three` as a module specifier (`from 'three'`, `import("three/x.js")`,
 *  `require('three')`), never a `'three'` in a list of words; and the two-word names of `pair`.
 *  Each is tested like `INITIALS`. */
export const OTHER_PRODUCTS: readonly { name: string; pattern: RegExp }[] = [
  { name: 'PhysX', pattern: /PhysX|(?<![A-Z0-9])PHYSX(?![A-Z0-9])/g },
  { name: 'PhysX', pattern: /(?<![\w$.])physx(?![\w$])/g },
  { name: THREE_JS, pattern: /(?<![\w$.])three[.-]js(?![\w$])/gi },
  { name: THREE_JS, pattern: /(?<![\w$.])THREE\.[A-Z]/g },
  { name: THREE_JS, pattern: /\b(?:from|import|require)\s*\(?\s*(['"`])three(?:\/[^'"`]*)?\1/g },
  { name: 'Babylon.js', pattern: /(?<![\w$.])babylon[.-]js(?![\w$])/gi },
  { name: 'NaturalMotion', pattern: pair('natural', 'motion') },
  { name: 'PlayCanvas', pattern: pair('play', 'canvas') },
  { name: 'CryEngine', pattern: pair('cry', 'engine') },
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
  // A scene library's faces, which a bench oracle follows.
  'BackSide',
  'DoubleSide',
  'FrontSide',
  // The physics library's settings our vehicle reads, and the error bits its step returns to our
  // binding, which hands them up.
  'VehicleTransmissionSettings',
  'EPhysicsUpdateError',
  // Jolt Physics' classes, settings and functions our comments and docs cite.
  'CalculateTorqueRatio',
  'ConvexHullShape',
  'DisableParentChildCollisions',
  'EMotionQuality',
  'GetHeights',
  'GetMassProperties',
  'HeightFieldShape',
  'IndexedTriangle',
  'MotionProperties',
  'OnContactValidate',
  'PhysicsSettings',
  'PredictContactProperties',
  'RagdollController',
  'RestoreState',
  'ScaledShape',
  'SetHeights',
  'SetMaterials',
  'SoftBodyCreationSettings',
  'SoftBodySharedSettings',
  'SolveLongitudinalAndLateralConstraints',
  'StaticCompoundShape',
  'SwingTwistConstraint',
  'SwingTwistConstraintPart',
  'TaperedCylinderShape',
  'VehicleConstraint',
  'WheeledVehicleController',
  // The names our physics library (Trillion3D-Physics) gives its own, cited too.
  'ActBits',
  'TerrainMaterial',
  'WheelCylinder',
  'WheelRay',
  // An image container's format, the system's resident memory counter, the WebGPU
  // implementation's runner the bench drives.
  'AsyncRunner',
  'RssAnon',
  'VkFormat',
]
