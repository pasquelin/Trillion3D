// What an A/B of one play flips (`run.ts <page> --ab <setting>[=<A>,<B>]`): a setting of the world's
// families, written through its family's public accessor and read back (`variants.ts`), the one way a
// proof, a scenario or the bench turns an engine path on and off in a running world — or the bench's
// own test switch (`abPlants.ts`), which plants a known cost from outside the engine.
import {
  familyOfSetting,
  memberOf,
} from '../../../packages/sdk-core/src/runtime/settingFamilies.ts'
import { checkVariants, type Variant } from './variants.ts'

/** The bench's own switch: its value names the compute pass a known GPU cost is planted into, `off` none. */
export const PLANT_COST = 'benchPlantCost'

/** What `--ab` asks: the setting and its values A and B — none for a switch flipped from its value now. */
export type AbAsk = { name: string; values: [unknown, unknown] | null }

/** One side of the A/B: the world's variant it writes, or the bench switch's value. */
export type AbSide = { name: 'A' | 'B'; value: unknown; variant: Variant | null }

const fail = (text: string): never => {
  throw new Error(`BENCH_AB: ${text}`)
}

/** A value as written: JSON where it reads as JSON (`true`, `0.5`, `null`), else the word itself (`off`, a pass's label). */
function valueOf(text: string): unknown {
  try {
    return JSON.parse(text)
  } catch {
    return text
  }
}

/** Whether `--ab`'s word names a setting — `<setting>=<A>,<B>`, a setting of the world's families or
 *  the bench's switch — rather than a checkout. */
export const namesAbSetting = (word: string) =>
  word.includes('=') || word === PLANT_COST || familyOfSetting(word) !== undefined

/** `--ab`'s word: `<setting>`, or `<setting>=<A>,<B>`. */
export function readAbAsk(text: string): AbAsk {
  const at = text.indexOf('=')
  const name = at < 0 ? text : text.slice(0, at)
  if (!/^\w+$/.test(name)) fail(`${text}: a setting's name, then =<A>,<B> or nothing`)
  if (at < 0) return { name, values: null }
  const values = text.slice(at + 1).split(',')
  if (values.length !== 2) fail(`${text}: two values, A then B, a comma between`)
  return { name, values: [valueOf(values[0]), valueOf(values[1])] }
}

/**
 * The two sides `ask` names. A setting is the world's family's (`familyOfSetting`), each side a
 * variant written through its accessor; one named alone is a switch, A as `now(accessor, setting)`
 * reads it in the world, B its opposite. The bench's own switch takes its two values as given.
 */
export function abSides(ask: AbAsk, now: (accessor: string, setting: string) => unknown) {
  if (ask.name === PLANT_COST) {
    if (!ask.values) fail(`${PLANT_COST} takes its two values: off, or a compute pass's label`)
    return ask.values!.map((value, i): AbSide => ({ name: i ? 'B' : 'A', value, variant: null }))
  }
  const family = familyOfSetting(ask.name)
  if (!family) fail(`${ask.name} is no setting of the world's families (settingFamilies.ts)`)
  const accessor = memberOf(family!)
  let values = ask.values
  if (!values) {
    const value = now(accessor, ask.name)
    if (typeof value !== 'boolean')
      fail(`${ask.name} reads ${JSON.stringify(value)}, no switch: give its two values`)
    values = [value, !value]
  }
  const variants = checkVariants(
    values.map((value, i) => ({
      name: i ? 'B' : 'A',
      world: { [accessor]: { [ask.name]: value } },
    })),
  )
  return variants.map((variant, i): AbSide => ({
    name: variant.name as 'A' | 'B',
    value: values[i],
    variant,
  }))
}
