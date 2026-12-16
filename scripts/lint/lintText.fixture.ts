// What the repository's own ESLint configuration says of a module planted as text at a path of
// the tree, and that each planted form is refused, or passes, at every path asked.
import assert from 'node:assert/strict'
import { ESLint } from 'eslint'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'

const eslint = new ESLint({ cwd: REPOSITORY_ROOT })

/** The findings of `rule` (`no-restricted-syntax` by default) of `code` linted as the file `path`. */
export async function findings(code: string, path: string, rule = 'no-restricted-syntax') {
  const [result] = await eslint.lintText(code, { filePath: path })
  return (result?.messages ?? []).filter((message) => message.ruleId === rule)
}

/** That each module of `forms` (its name: its text) linted at each of `paths` is refused once by
 *  `rule` where `refused`, and passes with no finding of it otherwise. */
export async function assertFound(
  forms: Readonly<Record<string, string>>,
  paths: readonly string[],
  refused: boolean,
  rule?: string,
) {
  for (const [form, code] of Object.entries(forms))
    for (const path of paths) {
      const found = await findings(code, path, rule)
      if (refused) assert.equal(found.length, 1, `${form} in ${path}`)
      else assert.deepEqual(found, [], `${form} in ${path}`)
    }
}
