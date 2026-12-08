// An environment variable a bench test sets for itself.

/** The environment variable `name` set to `value` (unset where none) for the test `t`, given back after it. */
export function envFor(
  t: { after(done: () => void): void },
  name: string,
  value: string | undefined,
) {
  const kept = process.env[name]
  if (value === undefined) delete process.env[name]
  else process.env[name] = value
  t.after(() => {
    if (kept === undefined) delete process.env[name]
    else process.env[name] = kept
  })
}
