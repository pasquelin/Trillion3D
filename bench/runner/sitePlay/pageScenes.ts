// Which scenes of the site's recipe (`COOKED_SCENES` of `scripts/site-caches.ts`) a page loads the
// compiled caches of (`caches.ts`): every path to a cache the page writes, whole or built from its
// constants and words, matched against each scene's served cache. A path no scene explains is
// refused by name: the built site's cache, another engine's, would be served without a word.

/** What a refusal of the play's caches is named. */
export const REFUSED = 'SITE_PLAY_CACHES'

/** A scene of the site's recipe (`CookedScene`): its folder under the site's root, its source
 *  from there, the folder of its cache (`cache` when unnamed), a download for a source too heavy
 *  for git, and the compile's own options, passed through as the site passes them. */
export interface SiteScene {
  directory: string
  source: string
  cache?: string
  download?: { file: string; sha256: string }
  [option: string]: unknown
}

/** The cache folder of `scene` as the built site serves it: its folder under `site/`, then its
 *  cache's. */
export const servedCache = ({ directory, cache = 'cache' }: SiteScene) =>
  `${directory.replace(/^site\//, '')}/${cache}`

/** What may open a path the page writes. */
const QUOTES = `'"\``
/** What the page writes before a served path: none, or the folders it climbs from. */
const LEADS = ['', '/', './', '../', '../../', '../../../']

/**
 * Every path to a compiled cache the page `text` writes: the string before each `/native/`, back to
 * the quote that opens it, a template's `${…}` kept whole. A path the line does not open with a
 * quote comes back as it is written, so it explains no scene.
 */
function cachePaths(text: string) {
  const paths: string[] = []
  for (let at = text.indexOf('/native/'); at >= 0; at = text.indexOf('/native/', at + 1)) {
    let depth = 0
    let start = at - 1
    for (; start >= 0 && text[start] !== '\n'; start--) {
      const char = text[start]!
      if (char === '}') depth++
      else if (char === '{') depth--
      else if (depth === 0 && QUOTES.includes(char)) break
    }
    paths.push(text.slice(start + 1, at))
  }
  return paths
}

/** The path `path` as written parts and the `${…}` between them: `parts` has one more entry. */
function templateParts(path: string) {
  const parts = ['']
  for (let at = 0; at < path.length; at++) {
    if (!path.startsWith('${', at)) {
      parts[parts.length - 1] += path[at]
      continue
    }
    let depth = 0
    for (; at < path.length; at++) {
      if (path[at] === '{') depth++
      else if (path[at] === '}' && --depth === 0) break
    }
    parts.push('')
  }
  return parts
}

/**
 * Whether the page `text` writes `word` between two quotes of a kind. A word with no quote is one
 * only between two quotes of that kind in a row: every such string is read once, into a set, and
 * not searched for again in the whole page for each word asked.
 */
function quotedIn(text: string) {
  const words = new Set<string>()
  for (const quote of QUOTES)
    for (let at = text.indexOf(quote); at >= 0;) {
      const end = text.indexOf(quote, at + 1)
      if (end < 0) break
      words.add(quote + text.slice(at + 1, end) + quote)
      at = end
    }
  return (word: string) =>
    [...QUOTES].some((quote) =>
      word.includes(quote) ? text.includes(quote + word + quote) : words.has(quote + word + quote),
    )
}

/**
 * Whether the path `parts` (`templateParts`) the page writes may be `served`: its written parts in
 * their places, each `${…}` a string the page writes between quotes (`quoted`, of `quotedIn`) — a
 * constant it joins (`${SCENE}cache`), a word of a list or a map (`interchange-${format}`,
 * `${BAKES[bake]}`).
 */
function mayBe(parts: readonly string[], served: string, quoted: (word: string) => boolean) {
  const matches = (whole: string) => {
    const from = (k: number, at: number): boolean => {
      if (!whole.startsWith(parts[k]!, at)) return false
      const next = at + parts[k]!.length
      if (k === parts.length - 1) return next === whole.length
      for (let end = next + 1; end <= whole.length; end++)
        if (quoted(whole.slice(next, end)) && from(k + 1, end)) return true
      return false
    }
    return from(0, 0)
  }
  return LEADS.some((lead) => matches(lead + served))
}

/**
 * The scenes of `scenes` whose cache the page `text` loads: every path to a cache it writes
 * (`cachePaths`) may be the served cache of each scene it names (`mayBe`), whole
 * (`…/long-district/cache/native/…`) or built (`${SCENE}cache/native/…`,
 * `interchange-${format}/cache/native/…`). Refused, by name, where a path names no scene of the
 * recipe: the built site's cache, another engine's, would be served without a word.
 */
export function pageScenes(text: string, scenes: Readonly<Record<string, SiteScene>>) {
  const loaded = new Set<SiteScene>()
  const quoted = quotedIn(text)
  for (const path of cachePaths(text)) {
    const parts = templateParts(path)
    const named = Object.values(scenes).filter((scene) => mayBe(parts, servedCache(scene), quoted))
    if (!named.length)
      throw new Error(
        `${REFUSED}: the page loads ${path}/native/…, which names no scene of the site's recipe ` +
          `(COOKED_SCENES): the built site's cache, compiled by another engine, would be served`,
      )
    for (const scene of named) loaded.add(scene)
  }
  return Object.values(scenes).filter((scene) => loaded.has(scene))
}
