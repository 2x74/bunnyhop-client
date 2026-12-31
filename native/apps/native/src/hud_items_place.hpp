#pragma once
// Where the items count goes in a layout made before it was an element (the website's hud/layout.ts itemsPlace): beside
// the timer, wherever the player has it.
#include <nlohmann/json.hpp>
#include <algorithm>
#include <array>
#include <cmath>

namespace native {

struct HudAnchoredPlace {
    int anchor = 0;
    double x = 0, y = 0, scale = 1;

    bool is(const nlohmann::json &place) const {
        constexpr double tolerance = 1e-6;
        const auto matches = [&](const char *field, double value) {
            return std::abs(place.value(field, 0.) - value) < tolerance;
        };
        return matches("a", anchor) && matches("x", x) && matches("y", y) && matches("s", scale);
    }

    nlohmann::json shown() const { return {{"on", true}, {"a", anchor}, {"x", x}, {"y", y}, {"s", scale}}; }
};

struct TimerAndItems {
    HudAnchoredPlace timer;
    HudAnchoredPlace items;
};

// The editor's presets have places of their own for both, so a preset saved before still reads as that preset.
inline constexpr TimerAndItems minimal_timer_and_items{{4, 0, .135, .8}, {4, -.1, .165, .8}};
inline constexpr TimerAndItems streamer_timer_and_items{{7, 0, -.075, 1.2}, {7, -.12, -.075, 1.05}};

// `web_defaults`: settings.hpp default_hud_layout_web(), whose places mean the native HUD's own.
inline nlohmann::json items_place(const nlohmann::json &timer, const nlohmann::json &web_defaults) {
    const auto &classic = web_defaults.at("timer");
    const HudAnchoredPlace classic_timer{classic.at("a"), classic.at("x"), classic.at("y"), classic.at("s")};
    if (!timer.is_object() || !timer.contains("a") || classic_timer.is(timer)) return web_defaults.at("items");
    for (const auto &preset : {minimal_timer_and_items, streamer_timer_and_items})
        if (preset.timer.is(timer)) return preset.items.shown();

    constexpr double beside_timer = .08, a_line = .035, share_of_timer = .9;
    constexpr double smallest = .4, largest = 3;
    constexpr int bottom_row = 6, centre_column = 1;
    const double timer_scale = timer.value("s", 1.);
    HudAnchoredPlace place{timer.at("a"), timer.value("x", 0.), timer.value("y", 0.)};
    place.scale = std::round(std::clamp(timer_scale * share_of_timer, smallest, largest) * 100) / 100;
    const auto rounded = [](double value) {
        return std::round(value * 10000) / 10000;
    };
    if (place.anchor % 3 == centre_column)
        place.x = rounded(place.x - beside_timer * timer_scale);
    else
        place.y = rounded(place.y + (place.anchor >= bottom_row ? -a_line : a_line) * timer_scale);
    return place.shown();
}

}  // namespace native
