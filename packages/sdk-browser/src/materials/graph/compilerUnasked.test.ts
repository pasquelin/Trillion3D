// A page whose scene holds no graph never downloads the material graph's compiler (`graphCompiler.ts`):
// its session prepares and draws, and the `materialGraph` family is never loaded. A file of its own: no
// pass of its process asks the compiler before it.
import test from 'node:test'
import assert from 'node:assert/strict'
import { draw, litSession, servedFamily } from '../../frame/slots/passSlot.fixture.ts'

test('a session whose scene holds no graph never fetches the material graph compiler', async () => {
  const served = servedFamily('materialGraph', () => import('./graphCode.ts'))
  served.open()
  const session = litSession()
  try {
    await session.backend.prepare()
    await draw(session.backend, 3)
    assert.equal(served.asked(), 0, 'its family never loaded')
    assert.equal(served.demand.arrived, false)
  } finally {
    session.close()
    served.restore()
  }
})
