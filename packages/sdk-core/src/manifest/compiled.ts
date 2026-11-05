/**
 * The one reader of a compiled manifest, on a disk (`sdk-node`) or in a page's memory
 * (`prepareInBrowser`): its root file, then its pages (`readPagedManifest`), each beside the root.
 */
import { readPagedManifest } from './paged.ts'

/** The path `url` names beside the file `from`, both relative and `/`-separated: `from`'s folder,
 *  then `url`'s names, `.` and `..` walked. */
function besideFile(from: string, url: string) {
  const names = from.split('/').slice(0, -1)
  for (const name of url.split('/'))
    if (name === '..') names.pop()
    else if (name && name !== '.') names.push(name)
  return names.join('/')
}

/** The compiled manifest whose root is `url` in a scope's folder (a pointer's `url`), every file
 *  read through `read` by its `/`-separated path from that folder. */
export async function readCompiledManifest(
  url: string,
  read: (path: string) => Promise<Uint8Array>,
) {
  const root = JSON.parse(new TextDecoder().decode(await read(url))) as Record<string, unknown>
  return readPagedManifest(root, (page) => read(besideFile(url, page.url)))
}
