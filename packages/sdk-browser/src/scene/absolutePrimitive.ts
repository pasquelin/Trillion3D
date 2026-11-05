import type { Primitive } from '../../../sdk-core/src/contracts/geometry.ts'

/** A file name a URL's parser leaves as it is. */
const PLAIN_FILE = /^(?!\.{1,2}$)[\w.-]+$/
/** A folder the parser cannot read alone: another host or a scheme, whose own name may lie past its last slash. */
const NOT_A_FOLDER = /^\/\/|:/

/**
 * Addresses made absolute against `base`: each folder goes through the URL parser once, and a file name in it joins it as it stands, what
 * the parser would have written. A model makes tens of thousands of its pages' addresses, in a few folders, on the main thread.
 */
export function absoluteAddresses(base: string) {
  const folders = new Map<string, string>()
  return (url: string) => {
    const cut = url.lastIndexOf('/') + 1
    const folder = url.slice(0, cut),
      file = url.slice(cut)
    let held = folders.get(folder)
    if (held === undefined) {
      if (NOT_A_FOLDER.test(folder)) return new URL(url, base).href
      folders.set(folder, (held = new URL(folder || '.', base).href))
    }
    return PLAIN_FILE.test(file) ? held + file : new URL(url, base).href
  }
}

/** A primitive's page addresses made absolute (`absoluteAddresses`, against the folder its manifest was read from): what a session merging
 *  several models, or mounting one's primitive later, reads. */
export function absolutePrimitive(
  primitive: Primitive,
  at: ReturnType<typeof absoluteAddresses>,
): Primitive {
  return {
    ...primitive,
    pages: primitive.pages.map((page) => ({
      ...page,
      url: at(page.url),
      ...(page.geometry && {
        geometry: {
          ...page.geometry,
          url: at(page.geometry.url),
          ...(page.geometry.bundle && {
            bundle: { ...page.geometry.bundle, url: at(page.geometry.bundle.url) },
          }),
        },
      }),
    })),
    streams: primitive.streams
      ? {
          ...primitive.streams,
          pages: primitive.streams.pages.map((b) => ({
            ...b,
            url: at(b.url),
            ...(b.range && { range: { ...b.range, file: at(b.range.file) } }),
          })),
        }
      : primitive.streams,
  }
}
