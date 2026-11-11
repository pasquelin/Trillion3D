/**
 * The units a number of a schema a form reads is counted in, as Unreal's `meta=(Units=…)` names a
 * property's (`EUnit`, `Math/UnitConversion.h`): those of Unreal's the engine's fields count in,
 * spelt as this repository spells them. They live in the LLM kit beside the meanings — a world
 * setting's in `settingUnits.ts`, the sky's in `skyUnits.ts`, an object's field by its
 * declaration's `@unit` tag, which the printed `OBJECT_DEFAULTS_SCHEMA` carries —, never in the
 * rules the engine checks a value by: the CDN core holds none of them. `withUnits`
 * (`schemaParts.ts`) marks a schema's fields by a table.
 */

/** The units a number — or each number of a list — is counted in, in `EUnit`'s order: distances,
 *  angles, speeds, temperature, mass, density, force, torque, loudness, frequencies, data sizes,
 *  light, times and the percentage. A number that counts none of them — a count, a factor, a ratio,
 *  a rate per second or per metre, which `EUnit` has no unit for — carries none (`Unspecified`). */
export const SETTING_UNITS = [
  'millimetres',
  'centimetres',
  'metres',
  'kilometres',
  'degrees',
  'radians',
  'metresPerSecond',
  'radiansPerSecond',
  'metresPerSecondSquared',
  'kelvin',
  'kilograms',
  'kilogramsPerCubicMetre',
  'newtons',
  'newtonMetres',
  'decibels',
  'hertz',
  'revolutionsPerMinute',
  'bytes',
  'megabytes',
  'candela',
  'lux',
  'milliseconds',
  'seconds',
  'percent',
] as const
/** One of `SETTING_UNITS`: what a form shows beside a number and converts for its reader — an
 *  angle in radians shown in degrees —, the value kept in this unit. */
export type SettingUnit = (typeof SETTING_UNITS)[number]

/** The units of a schema's fields by name, an object's fields (`properties`) by a table of their
 *  own. */
export type UnitTable = { readonly [field: string]: SettingUnit | UnitTable }
