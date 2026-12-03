// Collision filters: what a body is to the others (layout.ts FILTER). The page defines each filter
// once, named by an id that is the body's Jolt object layer; Jolt's pair filters, the contact
// listener and the overlap queries all read the table below. Two bodies meet by the lesser of what
// each answers to the other's channel, and a meeting is a collision only where both bodies take
// part in the simulation and an overlap only where both take part in the queries.
#pragma once

#include <Jolt/Jolt.h>

#include <Jolt/Physics/Body/Body.h>
#include <Jolt/Physics/Body/BodyFilter.h>
#include <Jolt/Physics/Collision/ObjectLayer.h>

#include <algorithm>
#include <cstdint>
#include <vector>

namespace trillion {

/// One body kind: its channel (a bit of the masks), the channels it stops and senses, and its
/// switches. `defined` is false for an id the page never defined.
struct Filter {
  uint64_t stop = 0, sense = 0;
  uint8_t channel = 0;
  bool query = true, physics = true, still = false, defined = false;
  uint64_t bit() const { return uint64_t(1) << channel; }
  /// The same filter, whether or not either was defined.
  bool operator==(const Filter &o) const {
    return stop == o.stop && sense == o.sense && channel == o.channel && query == o.query &&
           physics == o.physics && still == o.still;
  }
};

/// What two bodies are to each other.
enum class Meeting : uint8_t { Ignore, Sense, Stop };

/// What a body (or a query) answers to channel `bit`: the least, `Ignore`, to the most, `Stop`.
inline Meeting answer(const Filter &f, uint64_t bit) {
  return (f.stop & bit) ? Meeting::Stop : (f.sense & bit) ? Meeting::Sense : Meeting::Ignore;
}

/// The lesser of what each answers to the other's channel.
inline Meeting meet(const Filter &a, const Filter &b) {
  Meeting x = answer(a, b.bit()), y = answer(b, a.bit());
  return x < y ? x : y;
}

/// How the simulation takes two bodies: a collision (`Stop`) where both are simulated, a sense
/// (`Sense`: they pass through each other and report it) where both are queried, nothing otherwise.
inline Meeting taken(const Filter &a, const Filter &b) {
  Meeting m = meet(a, b);
  if (m == Meeting::Stop) return a.physics && b.physics ? Meeting::Stop : Meeting::Ignore;
  if (m == Meeting::Sense) return a.query && b.query ? Meeting::Sense : Meeting::Ignore;
  return Meeting::Ignore;
}

/// A scene query's side of a meeting: a channel and the answers it gives to channels (`filter`), or
/// the channels it seeks (`bySought`, `sought` their bits).
struct Query {
  Filter filter;
  uint64_t sought = 0;
  bool bySought = false;
};

/// What `query` meets in `body`: only a body that takes part in the queries is met; by channel,
/// by what each answers to the other's channel; by the channels sought, a body on one of them,
/// as a stop (`Stop`).
inline Meeting queried(const Query &query, const Filter &body) {
  if (!body.query) return Meeting::Ignore;
  if (query.bySought) return (body.bit() & query.sought) ? Meeting::Stop : Meeting::Ignore;
  return meet(query.filter, body);
}

/// The object layers `query` meets at `least` in: Jolt's filter of the layers a scene query visits,
/// answered from a mask worked out once for the defined filters.
class LayerMeets final : public JPH::ObjectLayerFilter {
public:
  LayerMeets(const Query &query, Meeting least);
  bool ShouldCollide(JPH::ObjectLayer layer) const override;

private:
  std::vector<uint8_t> accepted;  // by the filter's rank among the defined
  bool undefined;                 // the answer for a layer no filter defines
};

/// Every body but the one whose engine id a query names: the body it passes through.
class IgnoredBody final : public JPH::BodyFilter {
public:
  explicit IgnoredBody(uint32_t engine) : engine(engine) {}
  bool ShouldCollideLocked(const JPH::Body &body) const override {
    return uint32_t(body.GetUserData()) != engine;
  }

private:
  uint32_t engine;
};

/// Every body but those of an ignore set (`jolt_ignore_set`): the bodies a query passes through — an avatar's own, wherever its arm
/// sweeps. `engines` is sorted.
class IgnoredBodies final : public JPH::BodyFilter {
public:
  explicit IgnoredBodies(const std::vector<uint32_t> &engines) : engines(engines) {}
  bool ShouldCollideLocked(const JPH::Body &body) const override {
    return !std::binary_search(engines.begin(), engines.end(), uint32_t(body.GetUserData()));
  }

private:
  const std::vector<uint32_t> &engines;
};

/// The channel of a query and the answers it gives, read from five words: `channel, stop low,
/// stop high, sense low, sense high` (layout.ts CAST, OVERLAP).
Query traceQuery(const uint32_t *w);
/// The query that seeks the bodies whose channel is among the channels sought, a mask of two
/// words `low, high` (layout.ts CAST, OVERLAP): each one it meets stops it, whatever it answers.
Query soughtQuery(const uint32_t *w);

/// How the simulation takes the bodies of layers `a` and `b` (`taken`), from a table filled as the
/// filters are defined.
Meeting takenLayers(JPH::ObjectLayer a, JPH::ObjectLayer b);
/// Whether Jolt tests the bodies of layers `a` and `b` against each other: not two that never move,
/// the others where the simulation takes their meeting.
bool layersCollide(JPH::ObjectLayer a, JPH::ObjectLayer b);

/// The filter of object layer `layer`; an undefined id answers like a filter that meets nothing.
const Filter &filterOf(JPH::ObjectLayer layer);
/// Defines the filter a FILTER command (`w`) describes; false when its id is out of range or taken.
bool defineFilter(const uint32_t *w);
/// Forgets every filter (a new world).
void clearFilters();

}  // namespace trillion
