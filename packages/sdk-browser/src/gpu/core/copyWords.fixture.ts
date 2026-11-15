// The proof that the programs of a session that draws no copy of a model's instances pay nothing
// for them (`../../visibility/programIdentity.test.ts` and its kin): their texts name no word of a
// copy, each word proven named by a program of a session that draws copies, so the proof follows
// the feature and no edit of the rest of a program moves it.
import assert from 'node:assert/strict'

/** A word of a copy: a text a program holds whole (a record's struct), or a pattern. */
export type CopyWord = string | RegExp

const names = (text: string, word: CopyWord) =>
  typeof word === 'string' ? text.includes(word) : word.test(text)

/** Fails unless each of `words` is named by one of `copies` at least, and by no program of
 *  `plain`, by family. */
export function assertNoCopyWords(
  plain: Record<string, readonly string[]>,
  copies: readonly string[],
  words: readonly CopyWord[],
) {
  for (const word of words) {
    const said = String(word).slice(0, 48)
    assert.ok(
      copies.some((text) => names(text, word)),
      `${said}, named by a copies’ program`,
    )
    for (const [family, texts] of Object.entries(plain))
      for (const text of texts)
        assert.ok(!names(text, word), `${said} in the ${family} of a session that draws no copy`)
  }
}
