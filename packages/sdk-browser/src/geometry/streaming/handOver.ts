/**
 * THE PAGES THAT TAKE OVER FROM A STAND-IN: the addresses of a cut that landed while its stand-in was
 * drawn (`../../session/world/cuts.ts`, `standInFor`), held while the cut is. Its rows replace the
 * stand-in's at once, so none is dithered as it arrives (`../../frame/render/arrivalDither.ts`):
 * the stand-in is gone the image they show, and a dither would open a hole where it stood.
 */
const taking = new Set<string>()

/** The pages at `urls` take over from a stand-in (`held`), or no longer do. */
export function handOver(urls: readonly string[], held: boolean) {
  for (const url of urls) {
    if (held) taking.add(url)
    else taking.delete(url)
  }
}

/** Whether the page at `url` takes over from a stand-in. */
export const handsOver = (url: string) => taking.has(url)
