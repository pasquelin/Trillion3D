// What the on-demand loader's tests share (`onDemand.test.ts`, `onDemandJudged.test.ts`,
// `onDemandPolicy.test.ts`).

/** A chunk's import failing as a browser's fetch of it does: a `TypeError` naming its address. */
export const fetchFailed = (url: string) =>
  new TypeError(`Failed to fetch dynamically imported module: ${url}`)
