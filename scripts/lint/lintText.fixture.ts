// What the repository's own ESLint configuration says of a module planted as text at a path of
// the tree.
import { ESLint } from 'eslint'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'

const eslint = new ESLint({ cwd: REPOSITORY_ROOT })

/** The findings of `rule` (`no-restricted-syntax` by default) of `code` linted as the file `path`. */
export async function findings(code: string, path: string, rule = 'no-restricted-syntax') {
  const [result] = await eslint.lintText(code, { filePath: path })
  return (result?.messages ?? []).filter((message) => message.ruleId === rule)
}
