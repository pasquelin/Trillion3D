// The path tracer is a live setting of the world, as Unreal's Path Tracing view mode: a member of its image settings and a writer of
// the session, typed and documented as every family's are, switched in the open session in place, no session made again.
import test from 'node:test'
import assert from 'node:assert/strict'
import { fileURLToPath } from 'node:url'
import ts from 'typescript'
import {
  memberOf,
  setterOf,
  SETTING_FAMILIES,
  type FamilyTable,
} from '../../../../sdk-core/src/runtime/settingFamilies.ts'
import { worldSwitches } from './switches.ts'
import { countingRuntime, openOnce, recording } from './switches.fixture.ts'

/** The members, each with its documentation, of the interface `name` declared in the module `file` beside this test. */
function membersOf(file: string, name: string) {
  const path = fileURLToPath(new URL(file, import.meta.url))
  const program = ts.createProgram([path], {
    allowImportingTsExtensions: true,
    noEmit: true,
    skipLibCheck: true,
    target: ts.ScriptTarget.ESNext,
    module: ts.ModuleKind.ESNext,
    moduleResolution: ts.ModuleResolutionKind.Bundler,
  })
  const checker = program.getTypeChecker()
  const source = program.getSourceFile(path)!
  const declared = source.statements.find(
    (node): node is ts.InterfaceDeclaration =>
      ts.isInterfaceDeclaration(node) && node.name.text === name,
  )!
  const members = checker.getTypeAtLocation(declared.name).getProperties()
  return new Map(
    members.map((symbol) => [
      symbol.name,
      ts.displayPartsToString(symbol.getDocumentationComment(checker)),
    ]),
  )
}

test('every family the world carries is a documented member of its interface, the path tracer among them', () => {
  const typed = {
    image: membersOf('./worldImageTypes.ts', 'WorldImageSettings'),
    scene: membersOf('./worldSceneTypes.ts', 'WorldSceneSettings'),
  }
  const missing = Object.entries(SETTING_FAMILIES as FamilyTable)
    .filter(([name, { world }]) => world && !typed[world].get(memberOf(name)))
    .map(([name, { world }]) => `${world} ${memberOf(name)}`)
  assert.deepEqual(missing, [])
  assert.match(typed.image.get('pathTracing')!, /Path Tracing view mode/)
})

test("every family a session writes has a documented writer, the path tracer's among them", () => {
  const writers = membersOf('../../api/ruleApi.ts', 'ExplorerRuleApi')
  const missing = Object.entries(SETTING_FAMILIES as FamilyTable)
    .filter(([name, { named }]) => !named && !writers.get(setterOf(name)))
    .map(([name]) => setterOf(name))
  assert.deepEqual(missing, [])
})

test('the path tracer switched on and off is written into the open session in place, never reopening it', () => {
  const rec = recording('setPathTracing')
  const { runtime, counts } = countingRuntime()
  const switches = worldSwitches({}, () => runtime, { last: null })
  openOnce(switches, rec, 'pathTracing', false)
  runtime.explorer = rec.explorer
  switches.pathTracing = { pathTracing: true }
  switches.pathTracing = { pathTracing: true }
  assert.equal(switches.pathTracing.pathTracing, true)
  switches.pathTracing = { pathTracing: null }
  assert.deepEqual(
    rec.written,
    [
      ['pathTracing', true],
      ['pathTracing', false],
    ],
    'once each, in place',
  )
  assert.deepEqual([counts.renewed, counts.invalidated], [0, 2], 'a frame asked, no session made')
})
