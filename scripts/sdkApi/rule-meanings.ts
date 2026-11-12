// The comment above each rule entry (`rule-tables.ts`) is the mirror of the setting's meaning — the
// sentence the LLM kit publishes for it (`packages/sdk-core/src/llm/`), written once there — so that
// every type built from the table reads it (`SettingOptions`, `SettingValues`, a family's values)
// and no comment on a rule is ever written by hand: a meaning is found where the kit pairs the
// rule with it (`rule-pairings.ts`), read at run time — a constant its module does not export is
// exposed for this reading alone —, and mirrored by `rule-comments.ts`.
//
//   node scripts/sdkApi/rule-meanings.ts           writes the comments
//   node scripts/sdkApi/rule-meanings.ts --check   fails where one differs, or one is by hand
//   … --report <file>                              also writes the rules with no meaning, as JSON
import { readFileSync, writeFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import type ts from 'typescript'
import { REPOSITORY_ROOT } from '../git/repository-files.ts'
import {
  commentAbove,
  commentEdit,
  commentText,
  withComments,
  type CommentEdit,
} from './rule-comments.ts'
import { entries, exposed, mirrors, rel, renames, type Reading } from './rule-pairings.ts'
import { writeGenerated } from './sdk-api-model.ts'
import type { SettingRule } from '../../packages/sdk-core/src/contracts/settingRules.ts'

registerHooks({
  load(url, context, nextLoad) {
    const loaded = nextLoad(url, context)
    const names = exposed.get(rel(new URL(url).pathname))
    if (!names || !url.startsWith('file:')) return loaded
    const source =
      typeof loaded.source === 'string'
        ? loaded.source
        : new TextDecoder().decode(loaded.source as Uint8Array)
    return { ...loaded, source: `${source}\nexport { ${[...names].join(', ')} }\n` }
  },
})

/** The value of `reading`, at run time. */
async function valueOf(reading: Reading): Promise<Record<string, unknown>> {
  if (reading.kind === 'member')
    return (await valueOf(reading.of))[reading.key] as Record<string, unknown>
  if (reading.kind === 'call')
    return (valueOf(reading.of) as unknown as Promise<() => Record<string, unknown>>).then((f) =>
      f(),
    )
  if (reading.kind === 'merge')
    return Object.assign({}, ...(await Promise.all(reading.parts.map(valueOf))))
  const module = (await import(pathToFileURL(join(REPOSITORY_ROOT, reading.file)).href)) as Record<
    string,
    unknown
  >
  return module[reading.name] as Record<string, unknown>
}

/** The comment text each mirrored entry takes, by entry; the entries two meanings disagree on. */
async function texts() {
  const text = new Map<string, string>(),
    disagree: string[] = []
  for (const [entry, found] of mirrors) {
    const made = new Set<string>()
    for (const { table, field, meaning, key } of found) {
      const words = (await valueOf(meaning))[key]
      if (typeof words === 'string')
        made.add(commentText(words, (await valueOf(table))[field] as SettingRule))
    }
    if (made.size === 1) text.set(entry, [...made][0]!)
    else if (made.size > 1)
      disagree.push(`${entry} ${entries.get(entry)!.field}: ${made.size} meanings`)
  }
  return { text, disagree }
}

const { text, disagree } = await texts()
const edits = new Map<string, CommentEdit[]>()
const handwritten: string[] = []
/** Puts the comment `comment` (or none) above `node` of `file`. */
function place(
  file: string,
  source: ts.SourceFile,
  node: ts.Node,
  comment: string | undefined,
  name: string,
) {
  const start = node.getStart(source)
  if (comment !== undefined)
    edits.set(file, [...(edits.get(file) ?? []), commentEdit(source.text, start, comment)])
  else if (commentAbove(source.text, source.text.lastIndexOf('\n', start - 1) + 1))
    handwritten.push(`${file}:${source.getLineAndCharacterOfPosition(start).line + 1} ${name}`)
}
for (const [key, { file, source, node, field }] of entries)
  place(file, source, node, text.get(key), field)
for (const [property, key] of renames) {
  const source = property.getSourceFile()
  place(rel(source.fileName), source, property, text.get(key), property.name.getText())
}

const report = process.argv.indexOf('--report')
if (report > 0)
  writeFileSync(
    process.argv[report + 1]!,
    JSON.stringify(
      [...entries]
        .filter(([key]) => !text.has(key))
        .map(([key, { file, source, node, field, table }]) => ({
          field,
          file,
          line: source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1,
          table,
          paired: mirrors.has(key),
        })),
      null,
      1,
    ),
  )
for (const [file, list] of edits) {
  const before = readFileSync(join(REPOSITORY_ROOT, file), 'utf8')
  const after = withComments(before, list)
  if (after !== before || process.argv.includes('--check')) await writeGenerated(file, after)
}
console.log(
  `${text.size} rule entries mirror their meaning, ${entries.size - text.size} have none; ${renames.size} renamed entries`,
)
if (disagree.length || handwritten.length) {
  for (const line of disagree) console.error(`two meanings: ${line}`)
  for (const line of handwritten)
    console.error(`a comment written by hand on a rule with no meaning: ${line}`)
  process.exitCode = 1
}
