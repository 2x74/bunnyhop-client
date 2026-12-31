#pragma once
#include "hud_layout.hpp"
#include "hud_text.hpp"
#include "input_binds.hpp"
#include <array>

namespace native {

// Web tas/panel.ts. Read bindings when they change; at frame rate only the state and speed vary.
struct TasPanel {
    static constexpr float width = 232, row = 25, header = 48;
    static constexpr std::array labels{"Rewind", "Pause", "One tick", "Speed", "Strafer", "Save, load"};
    std::array<std::string, labels.size()> keys;
    bool active = false, assisted = false;
    std::string_view state, mode;
    HudLabel<16> speed;
    double shown_speed = 0;

    static std::string label(const BindTable &binds, std::string_view action) {
        const auto &codes = binds.codes(action);
        if (codes.empty()) return {};
        const auto &key = codes.front();
        if (key == "Comma") return ",";
        if (key == "Period") return ".";
        if (key == "BracketLeft") return "[";
        if (key == "BracketRight") return "]";
        return hud_key_label(key);
    }

    void bindings(const BindTable &binds) {
        const auto pair = [&](std::string_view first, std::string_view second) {
            const auto a = label(binds, first), b = label(binds, second);
            return a + (a.empty() || b.empty() ? "" : " ") + b;
        };
        keys = {label(binds, "tasRewind"),
                label(binds, "tasPause"),
                pair("tasBack", "tasStep"),
                pair("tasSlower", "tasFaster"),
                label(binds, "tasStrafer"),
                pair("cpSave", "cpTeleport")};
    }

    void update(std::string_view status, double rate, uint32_t strafer) {
        state = status;
        assisted = strafer != 2;
        mode = strafer == 0 ? "Max gain" : strafer == 1 ? "Keys only" : "Off";
        if (rate != shown_speed) {
            speed.format("%gx", rate);
            shown_speed = rate;
        }
    }

    bool visible(unsigned i) const { return !keys[i].empty() || i == 3 || i == 4; }

    float height() const {
        float h = header;
        for (unsigned i = 0; i < keys.size(); ++i)
            if (visible(i)) h += row;
        return h;
    }
};
}  // namespace native
