// The parts of a field a form draws that its declaration's symbol gives (`object-fields.ts`): its
// meaning on one line, the unit its `@unit` tag names (`SettingUnit`, Unreal's `meta=(Units=…)`),
// whether a page writes it, a set's switches or named numbers, and the brand of the object its
// setter takes beside its word.
import ts from 'typescript'
import { SETTING_UNITS, type SettingUnit } from '../../packages/sdk-core/src/llm/fieldUnits.ts'

/** Modifiers that close a field to a page's writes. */
const CLOSED = [
  ts.SyntaxKind.ReadonlyKeyword,
  ts.SyntaxKind.PrivateKeyword,
  ts.SyntaxKind.ProtectedKeyword,
]

/** Whether a page writes the field `declaration` declares: no modifier closes it (`CLOSED`). */
export function writable(declaration: ts.Declaration | undefined) {
  const modifiers =
    declaration && ts.canHaveModifiers(declaration) ? ts.getModifiers(declaration) : []
  return !modifiers?.some((m) => CLOSED.includes(m.kind))
}

/** The members of `type` where it is a plain object (no list, nothing callable); none otherwise. */
function plainMembers(checker: ts.TypeChecker, type: ts.Type) {
  const object = type.flags & ts.TypeFlags.Object && !checker.isArrayLikeType(type)
  return object && !type.getCallSignatures().length ? type.getProperties() : []
}

/** The documentation of `symbol`, on one line. */
export const meaningOf = (checker: ts.TypeChecker, symbol: ts.Symbol) =>
  ts.displayPartsToString(symbol.getDocumentationComment(checker)).replace(/\s+/g, ' ').trim()

/** The unit `symbol`'s `@unit` tag names, as Unreal's `meta=(Units=…)`; none without one; one
 *  that is no `SettingUnit` refused by name. */
export function unitOf(checker: ts.TypeChecker, symbol: ts.Symbol): SettingUnit | undefined {
  const tag = symbol.getJsDocTags(checker).find((t) => t.name === 'unit')
  if (!tag) return undefined
  const unit = ts.displayPartsToString(tag.text).trim()
  if (!(SETTING_UNITS as readonly string[]).includes(unit))
    throw new Error(`${symbol.name}: @unit ${unit} is none of ${SETTING_UNITS.join(', ')}`)
  return unit as SettingUnit
}

/** One named number of a set of them (`DrawnField.members`): its name, its documentation on one
 *  line, and the unit its `@unit` tag names, where it has one. */
export interface DrawnMember {
  readonly name: string
  readonly description: string
  readonly unit?: SettingUnit
}

/** `type`'s switches, each its name and meaning, by name — a mapped type's keys come in the order
 *  the checker met them —, where it is an object of required switches and nothing else. */
export function switchesOf(checker: ts.TypeChecker, type: ts.Type) {
  const members = plainMembers(checker, type)
  const isSwitch = (member: ts.Symbol) =>
    !(member.flags & ts.SymbolFlags.Optional) &&
    checker.isTypeAssignableTo(checker.getTypeOfSymbol(member), checker.getBooleanType())
  if (!members.length || !members.every(isSwitch)) return undefined
  const switches = members.map((one) => ({ name: one.name, description: meaningOf(checker, one) }))
  return switches.sort((a, b) => a.name.localeCompare(b.name))
}

/** The interface that declares `member`, where one does: a struct's name. */
const structOf = (member: ts.Symbol) => {
  const parent = member.declarations?.[0]?.parent
  return parent && ts.isInterfaceDeclaration(parent) ? parent.name.text : undefined
}

/** `type`'s named numbers, each its name, meaning and unit, in the order its declaration writes
 *  them, where it is a struct of numbers as Unreal's details panel draws a `USTRUCT`'s members: an
 *  object whose every member is a number a page writes (given or left out), declared by a named
 *  interface that no form draws on its own (`published`) — the physics' `budget`
 *  (`PhysicsBudget`); not a buffer's facts (`readonly duration`), an inline object of numbers, nor
 *  an ambient zone, drawn as its own type. */
export function membersOf(
  checker: ts.TypeChecker,
  type: ts.Type,
  published: ReadonlySet<string>,
): DrawnMember[] | undefined {
  const members = plainMembers(checker, type)
  const isNumber = (member: ts.Symbol) =>
    checker.getNonNullableType(checker.getTypeOfSymbol(member)).flags & ts.TypeFlags.NumberLike
  const written = (member: ts.Symbol) => writable(member.declarations?.[0])
  const struct = (member: ts.Symbol) => {
    const name = structOf(member)
    return name !== undefined && !published.has(name)
  }
  if (!members.length || !members.every((m) => isNumber(m) && written(m) && struct(m)))
    return undefined
  return members.map((one) => {
    const unit = unitOf(checker, one)
    return { name: one.name, description: meaningOf(checker, one), ...(unit && { unit }) }
  })
}

/** The brand of the object the setter of `symbol` takes beside the word its getter gives — an
 *  object type of a member `is…` always `true`, as a light profile's `isLightProfile` —; none where
 *  it takes no such object. */
export function brandOf(checker: ts.TypeChecker, symbol: ts.Symbol) {
  const parameter = symbol.declarations?.find(ts.isSetAccessor)?.parameters[0]
  if (!parameter) return undefined
  const taken = checker.getTypeAtLocation(parameter)
  for (const part of taken.isUnion() ? taken.types : [taken]) {
    if (!(part.flags & ts.TypeFlags.Object)) continue
    const brand = part
      .getProperties()
      .find(
        (member) =>
          /^is[A-Z]/.test(member.name) &&
          checker.typeToString(checker.getTypeOfSymbol(member)) === 'true',
      )
    if (brand) return brand.name
  }
  return undefined
}
