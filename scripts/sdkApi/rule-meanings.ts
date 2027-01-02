// The comment above each rule entry (`rule-tables.ts`) is the mirror of the setting's meaning — the
// sentence the LLM kit publishes for it (`packages/sdk-core/src/llm/`), written once there — so that
// every type built from the table reads it (`SettingOptions`, `SettingValues`, a family's values)
// and no comment on a rule is ever written by hand. The one source of a rule's sentence is its
// meaning where the kit pairs the rule with one (`rule-pairings.ts`), read at run time — a constant
// its module does not export is exposed for this reading alone —; else, where the kit publishes
// the rule as a field of one of its objects (`objectMakers.ts`), that field's declaration's comment
// — the one in the rule's own file where several fields publish it —; else the comment of its
// field in the options interface written beside its table, which mirrors the rule's sentence where
// it comes from a meaning or a published field. `rule-comments.ts` makes the comment.
//
//   node scripts/sdkApi/rule-meanings.ts           writes the comments
//   node scripts/sdkApi/rule-meanings.ts --check   fails where one differs, or one is by hand, or a
//                                                  rule of a table the kit publishes in part is not
//                                                  published and its table gives no @unpublished reason
//   … --report <file>                              also writes the rules with no meaning, as JSON
//   … --show <file>                                writes nothing: prints, for each rule entry of
//                                                  the tables of <file>, the comment its sentence
//                                                  makes, or that it has none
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
  declaredSentences,
  withComments,
  type CommentEdit,
} from './rule-comments.ts'
import { entries, exposed, mirrors, rel, type Reading } from './rule-pairings.ts'
import {
  besideTables,
  declarationOf,
  renames,
  tableReadings,
  unpublishedReasons,
} from './rule-sources.ts'
import { MATERIAL_PARAMETERS, objectFields } from './object-fields.ts'
import type { Maker } from '../build/shared-rules/objectMakerShapes.ts'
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
    disagree: string[] = [],
    publishing = new Set<string>()
  for (const [entry, found] of mirrors) {
    const made = new Set<string>()
    for (const { table, field, meaning, key, published } of found) {
      const words = (await valueOf(meaning))[key]
      if (typeof words !== 'string') continue
      made.add(commentText(words, (await valueOf(table))[field] as SettingRule))
      if (published) publishing.add(entry)
    }
    if (made.size === 1) text.set(entry, [...made][0]!)
    else if (made.size > 1)
      disagree.push(`${entry} ${entries.get(entry)!.field}: ${made.size} meanings`)
  }
  return { text, disagree, publishing }
}

/** The fields the kit publishes of its objects whose rule an entry no meaning pairs holds, by
 *  entry: each field's declaration, its comment on one line (what the kit publishes,
 *  `object-fields.ts`) and its rule — the one its type's maker holds it to (`objectMakers.ts`: the
 *  first of its tables that holds the field, or a member's of a set of named numbers). */
async function publishedFields(meant: ReadonlyMap<string, string>) {
  const ofRule = new Map<unknown, string[]>()
  for (const [key, { file, table, field }] of entries) {
    const reading = table !== null && !meant.has(key) && tableReadings.get(`${file}#${table}`)
    const rule = reading ? (await valueOf(reading))?.[field] : undefined
    if (rule) ofRule.set(rule, [...(ofRule.get(rule) ?? []), key])
  }
  const [{ MAKERS }, { mergedRules }, { materialDrawn }] = await Promise.all([
    import('../build/shared-rules/objectMakers.ts'),
    import('../../packages/sdk-core/src/world/fields/fieldRanges.ts'),
    import('../build/shared-rules/fieldTables.ts'),
  ])
  const drawn = objectFields()
  const found = new Map<string, { at: string; description: string; rule: SettingRule }[]>()
  const publish = (
    rule: SettingRule | undefined,
    description: string,
    type: string,
    path: string[],
  ) => {
    const at = rule && ofRule.has(rule) ? declarationOf(type, path) : null
    if (at)
      for (const key of ofRule.get(rule)!)
        found.set(key, [...(found.get(key) ?? []), { at, description, rule: rule! }])
  }
  for (const [type, maker] of Object.entries(MAKERS) as [keyof typeof drawn, Maker][]) {
    const own = new Set(drawn[type].map(({ name }) => name))
    const ranges = mergedRules(maker.ranges ?? [])
    for (const field of type === 'Material' ? materialDrawn(drawn.Material) : drawn[type]) {
      const owner = own.has(field.name) ? type : MATERIAL_PARAMETERS.name
      publish(ranges[field.name], field.description, owner, [field.name])
      for (const member of field.members ?? [])
        publish(maker.members?.[field.name]?.[member.name], member.description, owner, [
          field.name,
          member.name,
        ])
    }
  }
  return found
}

const { text, disagree, publishing } = await texts()
const meanings = text.size
/** The entries whose sentence is a meaning. */
const meant = new Set(text.keys())
const published = await publishedFields(text)
for (const [key, fields] of published) {
  const made = declaredSentences(fields, entries.get(key)!.file).map((one) =>
    commentText(one, fields[0]!.rule),
  )
  if (made.length === 1) text.set(key, made[0]!)
  else if (made.length > 1)
    disagree.push(
      `${key} ${entries.get(key)!.field}: ${made.length} declarations (${fields.map(({ at }) => at).join(', ')})`,
    )
}
// A rule still undescribed takes the sentence of the options interface written beside its table.
const fromFields = text.size - meanings
/** The entries whose sentence is a published field's declaration. */
const fielded = new Set([...text.keys()].filter((key) => !meant.has(key)))
for (const [key, { description }] of besideTables) {
  const { file, table, field } = entries.get(key)!
  const reading =
    !text.has(key) && description && table !== null && tableReadings.get(`${file}#${table}`)
  if (reading)
    text.set(key, commentText(description, (await valueOf(reading))[field] as SettingRule))
}

// A rule of a table the kit publishes in part is published, or its table says why not
// (`@unpublished`): what a form or an agent cannot reach is never left out unsaid.
for (const key of published.keys()) publishing.add(key)
const unsaid: string[] = []
let unpublished = 0
const tablesPublished = new Set(
  [...publishing].map((key) => `${entries.get(key)!.file}#${entries.get(key)!.table}`),
)
for (const id of tablesPublished) {
  const reasons = unpublishedReasons.get(id) ?? []
  const own = [...entries].filter(([, { file, table }]) => `${file}#${table}` === id)
  for (const [key, { source, node, field }] of own) {
    const reason = reasons.find(({ fields }) => !fields || fields.includes(field))
    const at = `${id.split('#')[0]}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1} ${field}`
    if (publishing.has(key)) {
      if (reason?.fields) unsaid.push(`${at}: published, yet its table's @unpublished names it`)
    } else if (reason) unpublished++
    else unsaid.push(`${at}: no schema of the kit publishes it and its table says no reason`)
  }
  for (const { fields } of reasons)
    for (const field of fields ?? [])
      if (!own.some(([, one]) => one.field === field))
        unsaid.push(`${id}: @unpublished names ${field}, no rule of the table`)
}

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
// The options interface beside a table mirrors each rule's sentence on its field where the
// sentence is a meaning or a published field's declaration: one sentence, one source, the
// interface's comment never a second copy by hand.
for (const [key, { node, source, at }] of besideTables)
  if (meant.has(key) || fielded.has(key))
    place(at.split(':')[0]!, source, node, text.get(key), node.name.getText(source))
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
          declared: published.get(key)?.map(({ at }) => at) ?? [],
        })),
      null,
      1,
    ),
  )
const show = process.argv.indexOf('--show')
if (show > 0) {
  const file = rel(join(process.cwd(), process.argv[show + 1]!))
  for (const [key, { file: at, source, node, field }] of entries)
    if (at === file)
      console.log(
        `${at}:${source.getLineAndCharacterOfPosition(node.getStart(source)).line + 1} ${field}: ${
          text.get(key) ??
          `NO SENTENCE${
            published.has(key)
              ? ` (published at ${published
                  .get(key)!
                  .map(({ at }) => at)
                  .join(', ')}, its comment empty)`
              : ''
          }`
        }`,
      )
  process.exit(disagree.length ? 1 : 0)
}
const stale: string[] = []
for (const [file, list] of edits) {
  const before = readFileSync(join(REPOSITORY_ROOT, file), 'utf8')
  const after = withComments(before, list)
  if (after !== before || process.argv.includes('--check'))
    await writeGenerated(file, after).catch((error: Error) => stale.push(error.message))
}
console.log(
  `${meanings} rule entries mirror their meaning, ${fromFields} their published field's declaration, ${text.size - meanings - fromFields} the options interface beside their table, ${entries.size - text.size} have none; ${renames.size} renamed entries; ${unpublished} rules of published tables unpublished, each with its table's reason`,
)
if (disagree.length || handwritten.length || stale.length || unsaid.length) {
  for (const line of stale) console.error(line)
  for (const line of unsaid) console.error(`unpublished: ${line}`)
  for (const line of disagree) console.error(`two meanings: ${line}`)
  for (const line of handwritten)
    console.error(`a comment written by hand on a rule with no meaning: ${line}`)
  process.exitCode = 1
}
