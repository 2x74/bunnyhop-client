#pragma once
#include "voice_meter.hpp"
#include <string_view>

// One person talking, as the HUD lists them (voice_hud.hpp).
namespace native::voice {

struct HudRow {
    unsigned slot = 0;
    bool self = false;
    std::string_view name;
    float level = 0;
    Bands bands{};
};

}  // namespace native::voice
