/**
 * WASI preview 1 as its specification lays it out (`wasi_snapshot_preview1.witx`): the error codes,
 * the file types, the flags and the bytes of each record the host writes into the module's memory.
 */

/** The error codes the host answers with (`errno`). */
export const ERRNO = {
  SUCCESS: 0,
  ACCES: 2,
  AGAIN: 6,
  BADF: 8,
  EXIST: 20,
  INVAL: 28,
  IO: 29,
  ISDIR: 31,
  NOENT: 44,
  NOSYS: 52,
  NOTDIR: 54,
  NOTEMPTY: 55,
  NOTSUP: 58,
  SPIPE: 70,
} as const

/** The file types (`filetype`). */
export const FILETYPE = { CHARACTER_DEVICE: 2, DIRECTORY: 3, REGULAR_FILE: 4 } as const

/** `path_open`'s `oflags`. */
export const OFLAGS = { CREAT: 1, DIRECTORY: 2, EXCL: 4, TRUNC: 8 } as const

/** The `fdflags` the host keeps: appending writes. */
export const FDFLAGS_APPEND = 1

/** The clocks (`clockid`). */
export const CLOCK = { REALTIME: 0, MONOTONIC: 1, PROCESS_CPUTIME: 2, THREAD_CPUTIME: 3 } as const

/** Every right, given to every descriptor: the host's tree is the module's alone. */
export const ALL_RIGHTS = (1n << 64n) - 1n

/** An `fdstat`: type, flags, base and inheriting rights. */
export const FDSTAT = { BYTES: 24, FILETYPE: 0, FLAGS: 2, RIGHTS_BASE: 8, RIGHTS_INHERITING: 16 }

/** A `filestat`: device (none), inode, type, links, size, then three times. */
export const FILESTAT = {
  BYTES: 64,
  INO: 8,
  FILETYPE: 16,
  NLINK: 24,
  SIZE: 32,
  ATIM: 40,
  MTIM: 48,
  CTIM: 56,
}

/** A `dirent` before its name: next cookie, inode, name length, type. */
export const DIRENT = { BYTES: 24, NEXT: 0, INO: 8, NAMLEN: 16, TYPE: 20 }

/** A `subscription` of `poll_oneoff` and its clock's fields. */
export const SUBSCRIPTION = { BYTES: 48, USERDATA: 0, TAG: 8, TIMEOUT: 24, FLAGS: 40 }

/** An `event` of `poll_oneoff`. */
export const EVENT = { BYTES: 32, USERDATA: 0, ERROR: 8, TYPE: 10 }

/** A clock subscription's flag: its timeout is a time, not a delay. */
export const SUBSCRIPTION_ABSTIME = 1

/** The descriptor of the one folder handed to the module, `/`. */
export const ROOT_FD = 3
