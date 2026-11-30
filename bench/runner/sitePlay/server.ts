// The play's own server over its page tree (`tree.ts`), on the engine's one static server
// (`scripts/check/static-server.ts`), answering as the site's does (no cache, cross-origin isolation:
// the physics' shared memory, the CPU clock's fine grid), on a port of its own; beside it a blank
// page the tab is parked on before Chrome closes, and the pictures a page sends (`PUT /upload/`).
import { createWriteStream, mkdirSync } from 'node:fs'
import type { Server } from 'node:http'
import { join } from 'node:path'
import { pipeline } from 'node:stream'
import { listen, reply, staticServer } from '../../../scripts/check/static-server.ts'

/** The page the tab is parked on: nothing drawn, no engine. */
export const BLANK_PATH = '/site-play-blank.html'
const BLANK = '<!doctype html><meta charset="utf-8"><title>site play: parked</title>'
const UPLOAD = '/upload/'

/** The file a `PUT /upload/<name>` is saved as: its name as the page sent it, encoded as a part of
 *  an address — a path's name holds what a setting does, `=`, `+`, a colour's `#` (`set:` paths) —,
 *  one file of the uploads' folder; `null` for a name that is none: empty, hidden, holding a
 *  separator, or not decodable. */
export function uploadName(pathname: string) {
  let name: string
  try {
    name = decodeURIComponent(pathname.slice(UPLOAD.length))
  } catch {
    return null
  }
  return name && !name.startsWith('.') && !/[/\\\0]/.test(name) ? name : null
}

/** The headers the site's server answers with (`scripts/docs/serve.ts` of the site): never kept,
 *  and, isolated, the shared memory its physics and its fine CPU clock need. */
const headersOf = (isolation: boolean): Record<string, string> => ({
  'Cache-Control': 'no-store',
  ...(isolation && {
    'Cross-Origin-Opener-Policy': 'same-origin',
    'Cross-Origin-Embedder-Policy': 'credentialless',
  }),
})

/** A play's server: its address and what stops it. */
interface PlayServer {
  origin: string
  close(): Promise<void>
}

/**
 * Serves `root` on `port` (0: a free one) of the loopback, `isolation` as the site does; answers
 * the blank page (`BLANK_PATH`) and saves a `PUT /upload/<name>` into `uploads` under its name
 * (`uploadName`).
 */
export async function servePages(
  root: string,
  { port, isolation, uploads }: { port: number; isolation: boolean; uploads: string },
): Promise<PlayServer> {
  const server: Server = staticServer({
    mounts: [{ prefix: '/', dir: root }],
    headers: headersOf(isolation),
    answer(request, response, url) {
      if (url.pathname === BLANK_PATH)
        return reply(response, 200, 'text/html; charset=utf-8', BLANK)
      if (request.method !== 'PUT' || !url.pathname.startsWith(UPLOAD)) return false
      const name = uploadName(url.pathname)
      if (name === null) return reply(response, 400)
      mkdirSync(uploads, { recursive: true })
      pipeline(request, createWriteStream(join(uploads, name)), (error) =>
        reply(response, error ? 500 : 200),
      )
      return true
    },
  })
  const bound = await listen(server, port)
  return {
    origin: `http://127.0.0.1:${bound}`,
    close: () =>
      new Promise((done) => {
        server.close(() => done())
        server.closeAllConnections()
      }),
  }
}
