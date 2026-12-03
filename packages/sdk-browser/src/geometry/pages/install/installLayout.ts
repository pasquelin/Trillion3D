/** The words of one job in the job table: the page's first word in the staging buffer, the word it
 *  is written at in the pool, the words it may take there, the words it takes on disk — read by no
 *  pass, only by the test kit's replay of them —, the word of the pool its streaming page starts
 *  at, and where in the dependencies table the starts of the streaming pages its streaming page
 *  depends on are, and how many. */
export const PAGE_JOB_WORDS = 7

/** The levels the passes of one submit take at most: a page installs a level after the last of the
 *  staged streaming pages it names vertices of (`installPasses.ts`, a longer chain goes in turns). */
export const PAGE_INSTALL_LEVELS = 16

/** The words that open the job table: the first job of each level, and the end of the last. */
export const PAGE_JOBS_HEADER_WORDS = PAGE_INSTALL_LEVELS + 1
