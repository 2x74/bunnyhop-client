#pragma once
// cl_smoothstairs in the runner's eyes when watching a replay or exporting one (website viewer/stair-smooth.ts
// StairReplay): the replay's ticks go through the same stair_tick / stair_draw as live play, so first-person footage
// glides up and down steps the way the runner saw it. The offset depends on the replay's ticks only. Playback feeds
// each tick once as it is stepped; a seek or an export's first frame rebuilds from replay_preroll_seconds earlier,
// the window gather_replay_preroll already steps through. Any unsmoothed span in that window (the air, a ladder, a
// duck, a teleport, a lift) or 0.13 s standing on flat ground leaves the state as playing through would.
// replay_stairs_tests.cpp replays the website's vectors (viewer/stair-replay-vectors.json).
#include "stair_camera.hpp"
#include <optional>

namespace native {

// How much replay a seek steps through before the cut to rebuild the state: the cameras' pre-roll
// (replay_preroll_seconds), the website's STAIR_REBUILD_SECONDS.
constexpr double replay_stairs_seconds = .6;

template <class Brushes>
class BasicReplayStairs {
public:
    // A new replay or map: its brushes, and nothing fed yet.
    void load(BhContext *core) {
        brushes.load(core);
        reset();
    }

    // A cut: the next tick fed starts over.
    void reset() {
        stair_reset(state_);
        ride_.reset();
        fed_.reset();
    }

    // Replay tick `player`, with the core at that tick (the ride check reads its brushes on every ground tick, as the
    // website's viewer does while opening a replay). A tick already fed is skipped; a gap starts over.
    void feed(BhContext *core, const BhState &player, double tick_seconds) {
        if (fed_ && player.tick <= *fed_) return;
        if (fed_ && player.tick != *fed_ + 1) reset();
        StairTick tick;
        tick.z = player.position[2];
        tick.grounded = player.grounded && !player.on_ladder;
        tick.view_z = player.view_offset_z;
        tick.cut = (player.events & teleported_event) != 0;
        if (tick.grounded) {
            const bool moved = ride_.update(player.tick, tick.z, brushes.read(core));
            const bool walked = state_.have && !tick.cut && state_.grounded && tick.z != state_.z;
            tick.riding = walked && moved;
        }
        stair_tick(state_, tick, tick_seconds);
        fed_ = player.tick;
    }

    // The newest tick fed, if any.
    std::optional<uint32_t> fed() const { return fed_; }

    // Units to add to the runner's eye drawn `alpha` of the way from the tick before the newest fed to the newest.
    double offset(double alpha, double tick_seconds) { return stair_draw(state_, alpha, true, tick_seconds); }

    Brushes brushes;

private:
    // The core's EVENT_TELEPORTED.
    static constexpr uint32_t teleported_event = 1u;
    StairState state_;
    StairRideCheck ride_;
    std::optional<uint32_t> fed_;
};

using ReplayStairs = BasicReplayStairs<CoreStairBrushes>;
}  // namespace native
