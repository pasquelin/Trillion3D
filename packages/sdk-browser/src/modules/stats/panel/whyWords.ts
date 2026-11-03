import {
  DEVICE_ANSWERS,
  EVERY_IMAGE_TERMS,
  FRAME_VERDICTS,
  UNSETTLED_REASONS,
  WHY_CAUSES,
} from '../../../diagnostic/why/names.ts'

/** @internal The engine's tables of the names of why an image was drawn or held, each by the prefix of its
 *  names' words (`<prefix>.<name>` in `words.ts`): a name these tables add has its words to find,
 *  and the words test says so. */
export const WHY_NAME_TABLES = {
  verdict: FRAME_VERDICTS,
  reason: UNSETTLED_REASONS,
  term: EVERY_IMAGE_TERMS,
  cause: WHY_CAUSES,
  answer: DEVICE_ANSWERS,
} as const satisfies Record<string, readonly string[]>
export type WhyNameKind = keyof typeof WHY_NAME_TABLES | 'because'

const has = (names: readonly string[], name: string) => names.includes(name)

/** The words key of `name`, one of `kind`'s: a reason the hold drew an image by (`because`) is a
 *  term or an unsettled reason when it is one, else its own (`because.<name>`). */
export function whyNameKey(kind: WhyNameKind, name: string) {
  if (kind !== 'because') return `${kind}.${name}`
  if (has(EVERY_IMAGE_TERMS, name)) return `term.${name}`
  return has(UNSETTLED_REASONS, name) ? `reason.${name}` : `because.${name}`
}
