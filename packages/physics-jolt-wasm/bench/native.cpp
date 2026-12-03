// Native counterpart of `bench/physics/bodies.ts`, for comparison only (never shipped): the same
// flat C API compiled natively against the same Jolt, fed the same command words (a file the TS
// bench writes), stepped the same way, timed by the same rule.
//   native <commands.bin> <maxBodies> <bodyPairs> <contactConstraints> <threads> <steps>
#include "commands.h"

#include <chrono>
#include <cstdint>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <vector>

extern "C" {
uint32_t jolt_init(uint32_t maxBodies, uint32_t bodyPairs, uint32_t contactConstraints,
                   uint32_t tempBytes, uint32_t threads, float step, float restitutionThreshold);
uint32_t *jolt_buffer(uint32_t which, uint32_t words);
uint32_t jolt_step(uint32_t commandWords, float dt, uint32_t frameSteps);
uint32_t jolt_active_count();
}

#ifdef JPH_EXTERNAL_PROFILE
// The profiled build's totals (`-DPROFILE=ON`, `bench/profile.cpp`).
extern "C" {
const char *jolt_profile_name(uint32_t i);
double jolt_profile_ms(uint32_t i);
void jolt_profile_reset();
}
constexpr bool PROFILED = true;
#else
constexpr bool PROFILED = false;
const char *jolt_profile_name(uint32_t) { return nullptr; }
double jolt_profile_ms(uint32_t) { return 0; }
void jolt_profile_reset() {}
#endif

/// The landing window the profile covers (`bench/physics/bodies.ts`, PROFILE_FROM / PROFILE_TO).
constexpr uint32_t PROFILE_FROM = 50, PROFILE_TO = 180;

int main(int argc, char **argv) {
  if (argc != 7) {
    std::fprintf(stderr, "usage: native <commands.bin> <maxBodies> <bodyPairs> "
                         "<contactConstraints> <threads> <steps>\n");
    return 2;
  }
  std::vector<uint32_t> words;
  if (!readCommands(argv[1], words)) return 1;
  uint32_t maxBodies = std::atoi(argv[2]), pairs = std::atoi(argv[3]),
           constraints = std::atoi(argv[4]), threads = std::atoi(argv[5]), steps = std::atoi(argv[6]);
  // The same scratch and buffers as the web loader (`joltModule.ts`).
  constexpr float step = 1.0f / 60.0f, restitutionThreshold = 10.0f;
  if (jolt_init(maxBodies, pairs, constraints, 16 * 1024 * 1024, threads, step, restitutionThreshold) != 0) return 1;
  jolt_buffer(1, maxBodies * 14);
  jolt_buffer(2, 4096 * 7);
  std::memcpy(jolt_buffer(0, uint32_t(words.size())), words.data(), words.size() * 4);
  if (jolt_step(uint32_t(words.size()), 0, 1) == 0xFFFFFFFFu) return 1;
  // One line per step: its milliseconds and the bodies awake after it.
  for (uint32_t s = 0; s < steps; s++) {
    if (PROFILED && s == PROFILE_FROM) jolt_profile_reset();
    if (PROFILED && s == PROFILE_TO)
      for (uint32_t i = 0; i < 256; i++)
        if (jolt_profile_name(i))
          std::printf("#\t%s\t%.4f\n", jolt_profile_name(i),
                      jolt_profile_ms(i) / (PROFILE_TO - PROFILE_FROM));
    auto t = std::chrono::steady_clock::now();
    jolt_step(0, step, 1);
    double ms = std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - t).count();
    std::printf("%.3f %u\n", ms, jolt_active_count());
  }
  return 0;
}
