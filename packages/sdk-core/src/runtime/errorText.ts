/** The words of a thrown value: an error's message, anything else as text. */
export const errorText = (error: unknown) =>
  error instanceof Error ? error.message : String(error)
