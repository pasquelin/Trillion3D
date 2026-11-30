// The play's server saves the pictures a page sends under the name of their path (`server.ts`,
// `uploadName`): a `set:` path's name holds `=`, `+` and a colour's `#`, sent encoded; a name that
// would leave the uploads' folder, a hidden one or none is refused.
import test from 'node:test'
import assert from 'node:assert/strict'
import { existsSync, mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { servePages, uploadName } from './server.ts'

const sent = (name: string) => `/upload/${encodeURIComponent(name)}`

// Mutant: the name held to letters, digits, `.`, `-` and `_`, red on the `set:` path's pictures.
test('a path’s pictures are saved under its name, a setting’s signs among it', () => {
  const name = 'pictures-beauty-tour=false+station=3+tint=#ff0000.zip'
  assert.equal(uploadName(sent(name)), name)
  assert.equal(uploadName('/upload/pictures-beauty-idle.zip'), 'pictures-beauty-idle.zip')
})

test('a name that is no file of the folder is refused', () => {
  for (const name of ['', '.hidden', '../above.zip', 'a/b.zip', 'a\\b.zip'])
    assert.equal(uploadName(sent(name)), null, JSON.stringify(name))
  assert.equal(uploadName('/upload/%E0%A4%A'), null, 'not decodable')
})

test('the server writes what a page puts, and answers 400 to a name it refuses', async (t) => {
  const root = mkdtempSync(join(tmpdir(), 'site-play-server-'))
  const uploads = join(root, 'pictures')
  const server = await servePages(root, { port: 0, isolation: false, uploads })
  t.after(async () => {
    await server.close()
    rmSync(root, { recursive: true, force: true })
  })
  const name = 'pictures-beauty-pause=true.zip'
  const put = (path: string) => fetch(server.origin + path, { method: 'PUT', body: 'zip' })
  assert.equal((await put(sent(name))).status, 200)
  assert.equal(readFileSync(join(uploads, name), 'utf8'), 'zip')
  assert.equal((await put(sent('../above.zip'))).status, 400)
  assert.ok(!existsSync(join(root, 'above.zip')))
})
