// An environment variable a bench test sets for itself.
import { restoredAfter } from '../kit/restored.fixture.ts'

/** The environment variable `name` set to `value` (unset where none) for the test `t`, given back
 *  after it as `t` found it (`restoredAfter`), however often `t` sets it. */
export function envFor(
  t: { after(done: () => void): void },
  name: string,
  value: string | undefined,
) {
  restoredAfter(t, process.env, name)
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
}
