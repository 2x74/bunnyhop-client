#pragma once
// cl_smoothstairs in the eyes of a player you spectate in a room (website viewer/stair-smooth.ts StairSamples). Their
// samples arrive a few ticks apart (25 a second from current clients) and each span between two of them is a stair
// span of that length, through the same stair_tick / stair_draw as live play. There are no brushes on the sender's
// clock to ride-check, so a span counts as riding when its feet move matches the span before or after it (a lift or a
// ramp moves the feet steadily; a stair moves them once and stops): those draw as before. A change of cadence or a
// skipped sample starts over from the span being drawn. replay_stairs_tests.cpp replays the website's vectors.
#include "stair_smooth.hpp"
#include <cmath>
#include <cstdint>
#include <limits>
#include <optional>

namespace native {

// One sample of a player in a room, as the stair smoothing reads it.
struct StairSample {
    // The sender's tick (100 a second).
    uint32_t tick = 0;
    double z = 0;
    bool grounded = false;
    double view_z = 0;
    // A teleport: the span ending here is a cut.
    bool cut = false;
};

// The span of a player's samples drawn: from one sample to the next, `fraction` of the way, and the sample after it
// if it has arrived.
struct StairSpan {
    StairSample from, to;
    std::optional<StairSample> next;
    double fraction = 0;
};

class StairSamples {
public:
    void reset() {
        from_.reset();
        to_.reset();
        move_ = unknown;
        stair_reset(state_);
    }

    // The offset for the eye drawn `fraction` of the way from sample `a` to sample `b`. `next`: the sample after `b`
    // when it has arrived (the ride check looks ahead to it).
    double
    offset(const StairSample &a,
           const StairSample &b,
           const std::optional<StairSample> &next,
           double fraction,
           double tick_seconds) {
        if (b.tick <= a.tick) return 0;
        const uint32_t ticks = b.tick - a.tick;
        const double seconds = tick_seconds * ticks;
        if (b.tick != to_ || a.tick != from_) {
            const bool continues = to_ && a.tick == *to_ && ticks == *to_ - *from_;
            if (!continues) {
                reset();
                feed(a, unknown, nullptr, next, seconds);
            }
            feed(b, move_, &a, next, seconds);
            from_ = a.tick;
            to_ = b.tick;
        }
        return stair_draw(state_, fraction, true, seconds);
    }

private:
    // Two spans' feet moves this close are one motion; a move this small is none (StairRideCheck's brush match).
    static constexpr double ride_match_units = .1, ride_moved_units = .01;
    static constexpr double unknown = std::numeric_limits<double>::quiet_NaN();

    // `before`: the feet move of the span before `start` (NaN when unknown).
    void
    feed(const StairSample &sample,
         double before,
         const StairSample *start,
         const std::optional<StairSample> &next,
         double seconds) {
        StairTick tick;
        tick.z = sample.z;
        tick.grounded = sample.grounded;
        tick.view_z = sample.view_z;
        tick.cut = sample.cut;
        move_ = unknown;
        if (start && start->grounded && sample.grounded) {
            const double move = sample.z - start->z;
            move_ = move;
            const bool next_span_alike =
                    next && next->grounded && !next->cut && next->tick - sample.tick == sample.tick - start->tick;
            const double after = next_span_alike ? next->z - sample.z : unknown;
            const auto same = [move](double other) {
                return std::abs(other - move) < ride_match_units;
            };
            tick.riding = std::abs(move) > ride_moved_units && (same(before) || same(after));
        }
        stair_tick(state_, tick, seconds);
    }

    StairState state_;
    std::optional<uint32_t> from_, to_;
    double move_ = unknown;
};

// Room spectating's side of it: whom you watch, your cl_smoothstairs, and their sender ticks.
class SpectateStairs {
public:
    // Room clients step 100 ticks a second.
    static constexpr double sender_tick_seconds = .01;

    void configure(bool enabled) { enabled_ = enabled; }

    // Once per frame while spectating, in eye or chase view, so the in-eye view picks up where it is: units to add
    // to the watched player's eye. 0 while their samples hold or extrapolate, across a teleport and with the setting
    // off. `snapped`: their model jumped this frame (a teleport sample was drawn), which starts it over, as a new
    // player does. Free look leaves it where it was (the website's net/mp.ts watchedStairs).
    double frame(unsigned watched, const std::optional<StairSpan> &span, bool snapped, bool free_look) {
        if (free_look) return 0;
        if (watched != watched_ || snapped) {
            samples_.reset();
            watched_ = watched;
        }
        if (!enabled_ || !span) return 0;
        return samples_.offset(span->from, span->to, span->next, span->fraction, sender_tick_seconds);
    }

private:
    StairSamples samples_;
    std::optional<unsigned> watched_;
    bool enabled_ = true;
};
}  // namespace native
