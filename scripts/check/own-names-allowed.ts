// The few places `check:own-names` (`scripts/check/check-own-names.ts`) allows to name a product,
// each with why, and the filter that takes their hits out of the count (`allow`). The terms it
// refuses are in `own-names-terms.ts`.
import type { Hit } from './own-names-hits.ts'
import { FOREIGN_SYMBOL_TERM, THREE_JS, UNITY } from './own-names-terms.ts'

/** A place allowed to name a product: one file (`file`) or every path that opens with a prefix
 *  (`under`: a string the path starts with, not a folder — `…/scene/unity` covers `unity.rs`,
 *  `unity/…` and `unitypackage.rs`), the lines of it that may (`line`: all when none), and the
 *  terms it allows (`terms`: the names a hit reports, `'Unity'`, `'three.js'`; all when none). An
 *  entry that exists for one product names it in `terms`, so that no other term passes with it. */
type Allowed = ({ file: string } | { under: string }) & {
  line?: RegExp
  terms?: readonly string[]
}

/** The pattern each guard test below lists the products in. */
const GUARD = /unreal\|epic/i
/** The licences an asset is sold under, named by their vendor's identifiers; the public site's scan
 *  of its texts reads them too. */
export const LICENCE_IDS = /quixel-epic-engine|unity-asset-store/

export const ALLOWED: readonly Allowed[] = [
  // The rename that takes those names out spells each one it replaces: its map, its tests and its
  // replace, and the delta it writes of the public names it replaced, old beside new, for the site
  // and the editor.
  { file: 'scripts/rename/own-names-map.json' },
  { file: 'scripts/rename/public-delta.md' },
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
    terms: ['physicsBody'],
  },
  // A behaviour's option given an earlier channel's name where its list holds none: refused, no
  // rename said.
  {
    file: 'packages/sdk-browser/src/physics/ragdoll/ragdollPerformStrike.test.ts',
    line: /pawn/,
    terms: ['pawn'],
  },
  // The type checker's own field of an indexed access type (`T[K]`), which a script of the SDK's
  // names reads: the language's word, none of that engine.
  {
    file: 'scripts/sdkApi/declared-names.ts',
    line: /node\.objectType\b/,
    terms: ['objectType'],
  },
  // A licence's own identifier, which names its vendor: the audit must read it as written.
  { file: 'scripts/release/asset-license-audit.ts', line: LICENCE_IDS },
  // The same identifiers, handed to the audit by its test.
  { file: 'scripts/release/asset-license-audit.test.ts', line: LICENCE_IDS },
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
  // The compiler reads that scene library's scenes and packages: its driver and their tests are
  // named by the format they read, and each neighbour that names the driver is counted on its other
  // terms.
  { under: 'packages/asset-compiler-rust/src/plugins/scene/unity', terms: [UNITY] },
  { under: 'packages/asset-compiler-rust/src/tests/formats/unity/', terms: [UNITY] },
  { file: 'packages/asset-compiler-rust/src/plugins/scene.rs', terms: [UNITY] },
  { file: 'packages/asset-compiler-rust/src/plugins/scene/pour.rs', terms: [UNITY] },
  { file: 'packages/asset-compiler-rust/src/plugins/scene/pour/tables.rs', terms: [UNITY] },
  { file: 'packages/asset-compiler-rust/src/plugins/scene/request.rs', terms: [UNITY] },
  { file: 'packages/asset-compiler-rust/src/plugins/scene/route.rs', terms: [UNITY] },
  { file: 'packages/asset-compiler-rust/src/tests/formats/world/marks.rs', terms: [UNITY] },
  // The driver's messages to the person who loads such a scene.
  { file: 'packages/sdk-node/src/messages/messages.json', terms: [UNITY] },
  // The fixtures of that format (`unity/` and `unitypackage/`) and their guide, and the documents
  // of the formats the compiler reads.
  { under: 'tests/fixtures/formats/unity', terms: [UNITY] },
  { file: 'tests/fixtures/formats/README.md', terms: [UNITY] },
  { file: 'docs/compiler/input-formats.md', terms: [UNITY] },
  { file: 'docs/COMPILER.md', terms: [UNITY] },
  // The guide that moves a scene library's code to ours is named by it, and so is the line that
  // links it.
  { file: 'docs/sdk/migration-from-threejs.md', terms: [THREE_JS] },
  { file: 'docs/SDK.md', terms: [THREE_JS] },
  // The guard that proves the package ships none of that library names it to refuse it.
  { file: 'tests/integration/installed-package.test.ts', terms: [THREE_JS] },
  // The bench loads that library as a witness whose frames ours are compared with: its two files
  // that name it.
  { file: 'bench/perf/browser/support/scenesLoading.ts', terms: [THREE_JS] },
  { file: 'bench/runner/trajectory/poses.ts', terms: [THREE_JS] },
  // The physics module is linked to that library: its binding names the public API it calls or
  // stands in for, never the library's source files. The error bits its step returns, which the
  // binding hands up and the page's module reads.
  {
    file: 'packages/physics-jolt-wasm/src/world.cpp',
    line: /`EPhysicsUpdateError`/,
    terms: [FOREIGN_SYMBOL_TERM],
  },
  {
    file: 'packages/sdk-browser/src/physics/joltModule.ts',
    line: /`EPhysicsUpdateError`/,
    terms: [FOREIGN_SYMBOL_TERM],
  },
  // The shape's method whose submerged volume the binding's integrator measures in its place.
  {
    file: 'packages/physics-jolt-wasm/src/submerged.h',
    line: /`GetSubmergedVolume`/,
    terms: [FOREIGN_SYMBOL_TERM],
  },
  {
    file: 'packages/physics-jolt-wasm/src/submerged.cpp',
    line: /`GetSubmergedVolume`/,
    terms: [FOREIGN_SYMBOL_TERM],
  },
  // The ragdoll's motor drive, which the binding's own drive does as it does.
  {
    file: 'packages/physics-jolt-wasm/src/ragdollDrive.cpp',
    line: /`DriveToPoseUsingMotors`/,
    terms: [FOREIGN_SYMBOL_TERM],
  },
]

/** `hits` without the allowed ones, and the entries of `allowed` that allow none: a guard moved
 *  or gone takes its entry with it. */
export function allow(hits: readonly Hit[], allowed: readonly Allowed[]) {
  const used = new Set<Allowed>()
  const kept = hits.filter((hit) => {
    const entry = allowed.find(
      (place) =>
        ('file' in place ? place.file === hit.file : hit.file.startsWith(place.under)) &&
        (!place.line || place.line.test(hit.context)) &&
        (!place.terms || place.terms.includes(hit.term)),
    )
    if (entry) used.add(entry)
    return !entry
  })
  return { kept, unused: allowed.filter((entry) => !used.has(entry)) }
}
