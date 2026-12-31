#pragma once

#include "bunnyhop_native.h"
#include "input_timeline.hpp"
#include "tas_clock.hpp"

namespace native {

inline bool tas_playing(std::string_view style, bool viewer, bool spectating, bool freecam) {
    return style == "tas" && !viewer && !spectating && !freecam;
}

// The middle button also toggles triggers in the desktop game's defaults. In a live TAS it pauses instead.
// A player's own non-TAS binding always wins over an imported tool binding.
inline bool tas_default_pause(std::string_view action, std::string_view code) {
    return action == "showTriggers" && code == "Mouse3";
}

struct TasPlay {
    TasClock clock;
    BhTasOptions options{};
    TasClock::Frame frame;

    void settings(const nlohmann::json &preferences) {
        const auto &mode = preferences.at("tasStrafer");
        options = {
                mode == "max"    ? 0u
                : mode == "keys" ? 1u
                                 : 2u,
                preferences.at("tasGround").get<bool>(),
                preferences.at("tasEdge").get<bool>()
        };
    }

    std::string_view next_mode() const {
        constexpr std::array modes{"max", "keys", "off"};
        return modes[(options.mode + 1) % modes.size()];
    }

    static std::optional<TasClock::Range> range(BhContext *core) {
        TasClock::Range value{};
        if (!bh_tas_range(core, &value.from, &value.to)) return std::nullopt;
        return value;
    }

    void
    advance(BhContext *core,
            InputScheduler &scheduler,
            uint64_t now,
            uint64_t tick,
            const BindTable &binds,
            const std::set<std::string> &keys,
            bool noclip) {
        const TasClock::Held held{
                binds.held_action("tasRewind", keys),
                binds.held_action("tasBack", keys),
                binds.held_action("tasStep", keys)
        };
        const bool seeking = held.rewind || clock.stopped();
        frame = clock.frame(scheduler, now, tick, held, seeking && !noclip ? range(core) : std::nullopt);
    }

    bool seek(BhContext *core, Input &input, BhState &prev, BhState &curr) const {
        BhTasView view{};
        if (!frame.seek || !bh_tas_rewind(core, *frame.seek, &view)) return false;
        prev = view.prev;
        curr = view.curr;
        if (curr.tick) {
            const auto &a = view.prev_view;
            const auto &b = view.curr_view;
            double delta = double(b.yaw) - a.yaw;
            if (delta > 180)
                delta -= 360;
            else if (delta < -180)
                delta += 360;
            input.set_angles(
                    a.pitch + (double(b.pitch) - a.pitch) * frame.blend, a.yaw + delta * frame.blend, yaw_set_teleport
            );
        }
        return true;
    }
};

}  // namespace native
