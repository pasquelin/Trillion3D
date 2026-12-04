// The server under the chunk gate proof's hand (`chunkGate.ts`): the built CDN bundle under
// `/dist/`, a blank page at `/` sent with the policy the case sets, and the faults it lays on a
// path — absent, unavailable, its socket reset — or on every connection, refused while it is down.
import { existsSync } from 'node:fs'
import type { Socket } from 'node:net'
import { join } from 'node:path'
import { BUNDLE_ENTRY } from '../../../scripts/build/build-bundle.ts'
import { familyChunks } from '../../../scripts/build/bundle-fold.ts'
import {
  contentType,
  listen,
  reply,
  staticServer,
  type StaticOptions,
} from '../../../scripts/check/static-server.ts'
import { REPOSITORY_ROOT } from '../../../scripts/git/repository-files.ts'

/** The bundle served: `dist/` of the repository. */
export const DIST = join(REPOSITORY_ROOT, 'dist')
/** Where the page finds the bundle: `/dist/`, beside it every chunk. */
export const BASE = '/dist/'
/** The core module the page imports. */
export const ENTRY = `${BASE}${BUNDLE_ENTRY}`

/** What the server does to a path, `times` more requests. */
export type Fault = { kind: 'missing' | 'unavailable' | 'reset'; times: number }

/** The server's hand: the page's policy, the faults by path, and what hears each connection it
 *  accepts and each request it answers, where a case listens (`log`). */
type Control = {
  csp: string | undefined
  faults: Map<string, Fault>
  log: ((line: string) => void) | undefined
}

/** The served bundle's chunk of the family the proof asks — the ragdoll catalogue, whose public
 *  call (`ragdoll.catalogue()`) runs nothing and needs no GPU —, by its file name. Throws, naming
 *  the command, where nothing is built. */
export function familyChunk() {
  if (!existsSync(join(DIST, BUNDLE_ENTRY)))
    throw new Error(`no ${BUNDLE_ENTRY} under dist/: run \`pnpm run build\` first`)
  const chunk = familyChunks(DIST, 'ragdollCatalogue')[0]?.chunk
  if (!chunk) throw new Error('the bundle under dist/ has no chunk for the ragdoll catalogue')
  return chunk
}

/** How often, and how far apart, `comeBack` asks the port again while the system still holds it. */
const REBIND_TRIES = 50
const REBIND_MS = 100

/** How the server goes down: `close`d — nothing listens, each connection refused — or listening
 *  still, each connection it accepts `reset` at once. */
export type OutageBy = 'close' | 'reset'

/** The server, listening on a free port of the loopback, with its hand (`control`). `goDown` drops
 *  every connection and, by `outageBy`, closes the server — each new connection refused, till
 *  `comeBack` listens on that port again with a fresh server of the same options: a closed
 *  `http.Server` is never listened on again — or keeps it listening and resets each connection it
 *  accepts, till `comeBack`. */
export async function gateServer(outageBy: OutageBy = 'close') {
  const control: Control = { csp: undefined, faults: new Map(), log: undefined }
  const options: StaticOptions = {
    mounts: [{ prefix: BASE, dir: DIST }],
    // No keep-alive: a reset socket is never a reused one the browser retries on its own.
    headers: { 'cache-control': 'no-store', connection: 'close' },
    answer: (request, response, url) => {
      control.log?.(`${request.method} ${url.pathname}${url.search}`)
      if (url.pathname === '/favicon.ico') return reply(response, 204)
      if (url.pathname === '/') {
        if (control.csp) response.setHeader('content-security-policy', control.csp)
        return reply(
          response,
          200,
          contentType('.html'),
          '<!doctype html><title>chunk gate</title>',
        )
      }
      const fault = control.faults.get(url.pathname)
      if (!fault || fault.times <= 0) return false
      fault.times--
      if (fault.kind !== 'reset') return reply(response, fault.kind === 'missing' ? 404 : 503)
      request.socket.destroy()
      return true
    },
  }
  let down = false
  /** A server of `options`, each connection it accepts told to `control.log` — reset at once while
   *  it is down by `reset`. */
  const made = () =>
    staticServer(options).on('connection', (socket: Socket) => {
      control.log?.(`connection accepted from port ${socket.remotePort}${down ? ', reset' : ''}`)
      if (down) socket.destroy()
    })
  let server = made()
  const port = await listen(server)
  const close = () =>
    new Promise<void>((done) => {
      server.close(() => done())
      server.closeAllConnections()
    })
  async function goDown() {
    if (outageBy === 'close') return close()
    down = true
    server.closeAllConnections()
  }
  /** Listening again: a fresh server on `port`, asked again while the port is still in use
   *  (`EADDRINUSE`); or, reset by the one still listening, its connections served again. */
  async function comeBack() {
    if (outageBy === 'reset') return void (down = false)
    server = made()
    for (let tries = 1; ; tries++)
      try {
        return void (await listen(server, port))
      } catch (error) {
        if ((error as NodeJS.ErrnoException).code !== 'EADDRINUSE' || tries >= REBIND_TRIES)
          throw error
        await new Promise((retry) => setTimeout(retry, REBIND_MS))
      }
  }
  return { origin: `http://127.0.0.1:${port}`, control, goDown, comeBack, close }
}

export type GateServer = Awaited<ReturnType<typeof gateServer>>
