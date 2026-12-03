// A file a module fetches by its own URL, `new URL('./x.wasm', import.meta.url)`, is emitted by a
// bundler that follows that form (Vite, webpack, Parcel) only when its first argument is a string
// literal: an expression, such as a choice between two names, leaves the file out of the
// application's build, and the page fails to fetch it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import ts from 'typescript'
import { REPOSITORY_ROOT, filesUnder, isTestModule, underFolder } from '../git/repository-files.ts'

/** Whether `node` is `import.meta.url`. */
const isImportMetaUrl = (node: ts.Node) =>
  ts.isPropertyAccessExpression(node) &&
  ts.isMetaProperty(node.expression) &&
  node.expression.keywordToken === ts.SyntaxKind.ImportKeyword &&
  node.name.text === 'url'

/** Each `new URL(<first>, import.meta.url)` of `source` whose first argument is no string
 *  literal, as `<file>:<line>`. */
export function unfollowedUrls(file: string, source: string): string[] {
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true)
  const found: string[] = []
  const visit = (node: ts.Node) => {
    if (
      ts.isNewExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'URL' &&
      node.arguments?.length === 2 &&
      isImportMetaUrl(node.arguments[1]!) &&
      !ts.isStringLiteralLike(node.arguments[0]!)
    ) {
      const { line } = parsed.getLineAndCharacterOfPosition(node.getStart())
      found.push(`${file}:${line + 1}`)
    }
    ts.forEachChild(node, visit)
  }
  visit(parsed)
  return found
}

test('a URL named beside its module is a string literal', () => {
  assert.deepEqual(
    unfollowedUrls('a.ts', "new URL(t > 1 ? './a.wasm' : './b.wasm', import.meta.url)"),
    ['a.ts:1'],
  )
  assert.deepEqual(unfollowedUrls('a.ts', "new URL('./a.wasm', import.meta.url)"), [])
  assert.deepEqual(unfollowedUrls('a.ts', 'new URL(name, base)'), [])
})

test("the engine's modules name every file beside them by a literal a bundler follows", () => {
  const packages = join(REPOSITORY_ROOT, 'packages')
  const sources = filesUnder(
    packages,
    (_path, name) => name === 'node_modules' || name === 'target',
  )
    .filter((path) => /\.m?ts$/.test(path) && !path.endsWith('.d.ts') && !isTestModule(path))
    .flatMap((path) =>
      unfollowedUrls(underFolder(REPOSITORY_ROOT, path), readFileSync(path, 'utf8')),
    )
  assert.deepEqual(sources, [])
})
