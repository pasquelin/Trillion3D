// What the grass options' tests share (`grassOptions.test.ts`, `grassOptionsBlades.test.ts`).

export const LAYERS = [{ name: 'grass' }, { name: 'flowers' }]

export const refused = { code: 'INVALID_GRASS' }

/** Refused as the grass's, its details naming `key`. */
export const named = (key: string) => (error: { code?: string; details?: object }) =>
  error.code === 'INVALID_GRASS' && Object.keys(error.details ?? {}).includes(key)
