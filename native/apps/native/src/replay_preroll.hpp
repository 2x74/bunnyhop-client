#pragma once
// The run's last moments before a cut (a seek, an export's first frame). The smoothed cameras and the bunny pre-roll
// through them, so they arrive where continuous playback would have them instead of snapping and easing in from rest
// (web viewer/cameras.ts CameraRig.preroll and player/model.ts PlayerModel.preroll). A teleport cuts the past short:
// nothing before it is played.
#include "bunnyhop_native.h"
#include "replay_stairs.hpp"
#include <cmath>
#include <vector>

namespace native {

constexpr double replay_preroll_seconds = .6;
// A seek's pre-roll is also where the stair smoothing rebuilds (gather_replay_preroll below).
static_assert(replay_preroll_seconds == replay_stairs_seconds);

struct PrerollFrame {
    BhSnapshot snapshot{};
    BhCmd view{};
};

// Where the pre-roll before `tick` starts: replay_preroll_seconds earlier, or the replay's start.
inline uint32_t replay_preroll_start(uint32_t tick, double tick_seconds) {
    if (!(tick_seconds > 0)) return tick;
    const auto span = uint32_t(std::lround(replay_preroll_seconds / tick_seconds));
    return tick > span ? tick - span : 0;
}

// Steps the loaded replay from replay_preroll_seconds before `tick` up to it and returns those ticks (`tick` itself
// excluded). The replay is left at `tick`, or wherever reading stopped: seek it to `tick` afterwards. `stairs`: the
// stair smoothing, rebuilt over the same ticks, `tick` included.
inline std::vector<PrerollFrame>
gather_replay_preroll(BhContext *core, uint32_t tick, double tick_seconds, ReplayStairs *stairs = nullptr) {
    constexpr uint32_t teleported_event = 1;
    std::vector<PrerollFrame> frames;
    if (stairs) stairs->reset();
    if (!core || !(tick_seconds > 0)) return frames;
    const uint32_t from = replay_preroll_start(tick, tick_seconds);
    PrerollFrame frame;
    if (from >= tick || !bh_replay_seek(core, from, &frame.snapshot)) return frames;
    frames.reserve(tick - from);
    if (stairs) stairs->feed(core, frame.snapshot.player, tick_seconds);
    while (frame.snapshot.player.tick < tick) {
        if (frame.snapshot.player.events & teleported_event) frames.clear();
        bh_last_command(core, &frame.view);
        frames.push_back(frame);
        if (!bh_replay_step(core, &frame.snapshot)) return {};
        if (stairs) stairs->feed(core, frame.snapshot.player, tick_seconds);
    }
    // A teleport onto the cut itself: there's no run before it to play.
    if (frame.snapshot.player.events & teleported_event) frames.clear();
    return frames;
}

}  // namespace native
