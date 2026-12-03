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

/// A thing's run-time state read back by its `RestoreState` from `count` bytes at `data`, not
/// copied: a read past the end fails and reads zeros, as `BlobIn`'s.
class StateIn final : public JPH::StateRecorder {
public:
  StateIn(const uint8_t *data, size_t count) : data(data), count(count) {}
  void WriteBytes(const void *, size_t) override { failed = true; }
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

/// A thing's run-time state, written by its `SaveState` straight onto the end of `into`: its byte
/// count in the word it starts with, then its bytes padded to whole words — no buffer of its own.
class StateWords final : public JPH::StateRecorder {
public:
  explicit StateWords(std::vector<uint32_t> &words) : into(words), head(words.size()) { into.push_back(0); }
  void WriteBytes(const void *from, size_t written) override {
    const size_t at = 4 * (head + 1) + bytes;
    bytes += written;
    into.resize(head + 1 + (bytes + 3) / 4, 0);
    std::memcpy(reinterpret_cast<uint8_t *>(into.data()) + at, from, written);
    into[head] = uint32_t(bytes);
  }
  void ReadBytes(void *out, size_t wanted) override { std::memset(out, 0, wanted); }
  bool IsEOF() const override { return false; }
  bool IsFailed() const override { return false; }

private:
  std::vector<uint32_t> &into;
  size_t head, bytes = 0;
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
