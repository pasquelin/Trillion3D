import type { LoadingWords } from './state.ts'

/** The words the page gave the engine's loading indicator of all its worlds (`setLoadingWords`). */
let page: LoadingWords | undefined

/**
 * Gives the engine's loading indicator its words in the page's language, once, for every world
 * the page makes — before or after they are made: an indicator standing takes them at its next
 * change. By step id (`LOADING_WORDS`) and `fault` (`{message} ({code})`); a world's own
 * `loadingIndicator: { words }` wins over them key by key, and English stands for a word neither
 * gives. Kept as given then (a copy): words changed later are given again. Nothing — `undefined`
 * or no argument — takes them back, every world's indicator in English again.
 * @param words - The words by step id and `fault`, or nothing.
 * @example setLoadingWords({ fields: 'Construction des champs de distance des maillages' })
 */
export function setLoadingWords(words?: LoadingWords | null) {
  page = words ? Object.freeze({ ...words }) : undefined
}

/** The word of `key` for a world whose own words are `own`: its own, else the page's, else none
 *  — read as the indicator writes, so the page's words given late are taken. */
export const loadingWord = (own: LoadingWords | undefined, key: keyof LoadingWords) =>
  own?.[key] ?? page?.[key]
