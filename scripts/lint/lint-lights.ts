// The sun the image's lights shine with is read through `shiningSunSlot`
// (`packages/sdk-browser/src/frame/backend/state/lights.ts`), which gives none while the lights are
// off (`lampsOn`): the light buffer then holds no light, and a reader of the store's raw sun
// (`SceneLightStore.forwardDirectionalSlot`) prepared work for a light the image shows none of
// (#1662). The raw read is refused by `no-restricted-properties` in the browser engine's runtime
// sources (`eslint.config.ts`), but in that home and in the test modules.
// `scripts/lint/lint-lights.test.ts` plants each form and lints it through the config.

/** The one file that reads the store's raw sun: `shiningSunSlot`'s. */
export const SUN_HOME = 'packages/sdk-browser/src/frame/backend/state/lights.ts'

/** The `no-restricted-properties` entry of the store's raw sun read outside its home. */
export const RAW_SUN = [
  {
    property: 'forwardDirectionalSlot',
    message:
      'The raw sun ignores the lights turned off: read the shining one, `shiningSunSlot` ' +
      '(`packages/sdk-browser/src/frame/backend/state/lights.ts`).',
  },
]
