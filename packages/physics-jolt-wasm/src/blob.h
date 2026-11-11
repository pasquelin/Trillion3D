// Jolt's binary state in memory: the stream a cooked shape or soft body is written to by the
// compiler (`cook/cook.cpp`) and read from by the physics worker (`src/restore.cpp`, `src/soft.cpp`).
// One format on both sides: `Shape::SaveWithChildren` / `sRestoreWithChildren` and
// `SoftBodySharedSettings::SaveWithMaterials` / `sRestoreWithMaterials` of the same pinned Jolt.
// And the run-time state a module hands the one made in its place (`src/carry.cpp`): `SaveState`
// and `RestoreState`, as Jolt rolls a system back.
#pragma once

#include <Jolt/Jolt.h>

#include <Jolt/Core/StreamIn.h>
#include <Jolt/Core/StreamOut.h>
#include <Jolt/Physics/StateRecorder.h>

#include <cstdint>
#include <cstring>
#include <vector>

namespace trillion {

class BlobOut final : public JPH::StreamOut {
public:
  std::vector<uint8_t> bytes;
  void WriteBytes(const void *data, size_t count) override {
    const uint8_t *from = static_cast<const uint8_t *>(data);
    bytes.insert(bytes.end(), from, from + count);
  }
  bool IsFailed() const override { return false; }
};

class BlobIn final : public JPH::StreamIn {
public:
  BlobIn(const uint8_t *data, size_t count) : data(data), count(count) {}
  void ReadBytes(void *out, size_t wanted) override {
    if (at + wanted > count) {
      failed = true;
      std::memset(out, 0, wanted);
      return;
    }
    std::memcpy(out, data + at, wanted);
    at += wanted;
  }
  /// As a standard stream's: set by a read past the end, not by reaching it (Jolt checks it after
  /// the last read of a well-formed state).
  bool IsEOF() const override { return failed; }
  bool IsFailed() const override { return failed; }

private:
  const uint8_t *data;
  size_t count, at = 0;
  bool failed = false;
};

/// A thing's run-time state, written by its `SaveState` into `bytes`, or read back by its
/// `RestoreState` from `count` bytes at `data`, not copied: a read past the end fails and reads
/// zeros, as `BlobIn`'s.
class StateBlob final : public JPH::StateRecorder {
public:
  StateBlob() = default;
  StateBlob(const uint8_t *data, size_t count) : data(data), count(count) {}
  std::vector<uint8_t> bytes;
  void WriteBytes(const void *from, size_t written) override {
    const uint8_t *start = static_cast<const uint8_t *>(from);
    bytes.insert(bytes.end(), start, start + written);
  }
  void ReadBytes(void *out, size_t wanted) override {
    if (at + wanted > count) {
      failed = true;
      std::memset(out, 0, wanted);
      return;
    }
    std::memcpy(out, data + at, wanted);
    at += wanted;
  }
  bool IsEOF() const override { return failed; }
  bool IsFailed() const override { return failed; }

private:
  const uint8_t *data = nullptr;
  size_t count = 0, at = 0;
  bool failed = false;
};

/// The bytes a `SaveState` writes, counted and kept nowhere: whether a thing made here holds as
/// much state as one carried, with nothing allocated.
class StateCount final : public JPH::StateRecorder {
public:
  size_t bytes = 0;
  void WriteBytes(const void *, size_t written) override { bytes += written; }
  void ReadBytes(void *out, size_t wanted) override { std::memset(out, 0, wanted); }
  bool IsEOF() const override { return false; }
  bool IsFailed() const override { return false; }
};

}  // namespace trillion
