#pragma once
// Source's stair smoothing for the live first-person eye (cl_smoothstairs, C_BasePlayer::SmoothViewOnStairs), the
// website's rule (apps/web/src/viewer/stair-smooth.ts) line for line: walking up or down steps, the eye glides after
// the body instead of jumping a step on the tick it happens. Render only. stair_smooth_tests.cpp replays the
// website's vectors (viewer/stair-smooth-vectors.json).
//
// A remembered feet Z chases the drawn feet Z at stair_speed_units_per_second and is never more than
// stair_step_units behind or ahead; the eye is drawn at its usual height plus (remembered - drawn). The drawn feet
// move in a straight line through each tick, so the chase is solved exactly per tick span: the offset depends on the
// ticks and the interpolation fraction only, the same at any frame rate and after a hitch. A span is smoothed only
// when both of its ticks are on the ground, so a bhop chain (one ground tick per hop) draws exactly as without it.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <limits>
#include <optional>
#include <span>
#include <vector>

namespace native {
// CS:S hard-codes the chase speed; the lag is at most sv_stepsize.
constexpr double stair_speed_units_per_second = 150;
constexpr double stair_step_units = 18;
// A tick moving the feet further than this is no step (a teleport, a respawn, a push): never smoothed.
constexpr double stair_jump_units = stair_step_units + .5;
constexpr double stair_view_epsilon_units = 1e-4;

// The offset after `seconds` of a span whose drawn feet move at `feet_speed` u/s, from `offset` (remembered - drawn):
// the remembered Z moves toward the feet at the chase speed, clamped to a step. At most two pieces.
inline double stair_chase(double offset, double feet_speed, double seconds) {
    constexpr double speed = stair_speed_units_per_second;
    double remaining = seconds;
    for (int piece = 0; piece < 3 && remaining > 0; piece++) {
        if (offset > 0) {
            // Above the feet: coming down at the chase speed while the feet move.
            const double rate = -speed - feet_speed;
            if (rate >= 0) return std::min(stair_step_units, offset + rate * remaining);
            const double reach = offset / -rate;
            if (reach >= remaining) return offset + rate * remaining;
            offset = 0;
            remaining -= reach;
        } else if (offset < 0) {
            const double rate = speed - feet_speed;
            if (rate <= 0) return std::max(-stair_step_units, offset + rate * remaining);
            const double reach = -offset / rate;
            if (reach >= remaining) return offset + rate * remaining;
            offset = 0;
            remaining -= reach;
        } else {
            // With the feet: it keeps up unless they move faster than the chase, then it falls behind.
            if (std::abs(feet_speed) <= speed) return 0;
            const double rate = feet_speed > 0 ? speed - feet_speed : -speed - feet_speed;
            return std::clamp(rate * remaining, -stair_step_units, stair_step_units);
        }
    }
    return offset;
}

// One simulation tick as the smoothing reads it.
struct StairTick {
    double z = 0;
    // On the ground and not on a ladder (Source: a ground entity).
    bool grounded = false;
    double view_z = 0;
    // Standing on something that moved the feet this tick (Source: a ground entity that isn't MOVETYPE_NONE).
    bool riding = false;
    // A teleport: the span ending at this tick is a cut, not motion.
    bool cut = false;
};

// The span being drawn, from the previous tick to the newest.
struct StairState {
    // A tick has been seen since the last reset.
    bool have = false;
    double z = 0;
    bool grounded = false;
    double view_z = 0;
    // The drawn span is smoothed, with its offset at its first tick and its feet speed (u/s).
    bool active = false;
    double start_offset = 0;
    double feet_speed = 0;
};

inline void stair_reset(StairState &state) {
    state.have = false;
    state.active = false;
    state.start_offset = 0;
    state.feet_speed = 0;
}

// A new tick: the drawn span so far is finished and the span to `tick` begins.
inline void stair_tick(StairState &state, const StairTick &tick, double tick_seconds) {
    if (!state.have) {
        state.have = true;
        state.active = false;
        state.start_offset = 0;
        state.feet_speed = 0;
    } else {
        const double end = state.active ? stair_chase(state.start_offset, state.feet_speed, tick_seconds) : 0;
        const double dz = tick.z - state.z;
        const bool same_view = std::abs(tick.view_z - state.view_z) <= stair_view_epsilon_units;
        const bool active = !tick.cut && state.grounded && tick.grounded && !tick.riding && same_view
                            && std::abs(dz) <= stair_jump_units;
        // A smoothed span carries the last one's offset on; after an unsmoothed one it starts from the feet.
        state.start_offset = active && state.active ? end : 0;
        state.feet_speed = active ? dz / tick_seconds : 0;
        state.active = active;
    }
    state.z = tick.z;
    state.grounded = tick.grounded;
    state.view_z = tick.view_z;
}

// The offset (units, + = up) to add to the drawn eye Z, `alpha` of the way through the drawn span. `eye`: the
// setting is on and this is your own walking first-person eye; otherwise 0 and the span in progress stays unsmoothed.
inline double stair_draw(StairState &state, double alpha, bool eye, double tick_seconds) {
    if (!eye) {
        state.active = false;
        state.start_offset = 0;
        return 0;
    }
    if (!state.active) return 0;
    return stair_chase(state.start_offset, state.feet_speed, std::clamp(alpha, 0.0, 1.0) * tick_seconds);
}

// The core exports no ground entity, so "the ground moves" is: since the last look, the feet moved vertically by the
// same amount as some brush entity (a lift, a train, a platform). A coincidence costs one unsmoothed tick. Brush i
// of `brush_z` must be the same brush on every call until reset().
class StairRideCheck {
public:
    static constexpr double brush_moved_units = .01, ride_match_units = .1;

    void reset() {
        brush_z_.clear();
        last_tick_.reset();
        feet_z_ = unseen;
        riding_ = false;
    }

    // An update for `tick` would look again (the same tick answers from memory).
    bool needs(uint32_t tick) const { return last_tick_ != tick; }

    bool update(uint32_t tick, double feet_z, std::span<const double> brush_z) {
        if (!needs(tick)) return riding_;
        if (brush_z_.size() != brush_z.size()) brush_z_.resize(brush_z.size(), unseen);
        const double dz = feet_z - feet_z_;
        bool riding = false;
        for (size_t i = 0; i < brush_z.size(); i++) {
            const double was = brush_z_[i];
            if (!std::isnan(was) && !std::isnan(dz)) {
                const double moved = brush_z[i] - was;
                if (std::abs(moved) > brush_moved_units && std::abs(dz - moved) < ride_match_units) riding = true;
            }
            brush_z_[i] = brush_z[i];
        }
        riding_ = riding;
        last_tick_ = tick;
        feet_z_ = feet_z;
        return riding;
    }

private:
    static constexpr double unseen = std::numeric_limits<double>::quiet_NaN();
    std::vector<double> brush_z_;
    std::optional<uint32_t> last_tick_;
    double feet_z_ = unseen;
    bool riding_ = false;
};
}  // namespace native
