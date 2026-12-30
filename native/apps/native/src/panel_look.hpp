#pragma once
#include "hud_text.hpp"
#include "hud_theme.hpp"
#include "ui_types.hpp"
#include <string_view>

// The colours and small parts the game's panels share, as the website has them (style.css, net/net.css).
namespace native {

struct PanelColors {
    UiColor text = {.937f, .914f, .867f, 1};
    UiColor dim = {.722f, .694f, .643f, 1};
    UiColor faint = {.545f, .522f, .475f, 1};
    UiColor accent = {1, .706f, .235f, 1};
    UiColor gain = {.302f, 1, .533f, 1};
    UiColor loss = {1, .365f, .365f, 1};
    UiColor practice = {.949f, .902f, .29f, 1};
};

// The player's Custom CSS and colour-blind palette over the website's colours.
template <class Hud>
PanelColors panel_colors(const Hud &hud) {
    PanelColors colors;
    const auto &theme = hud.theme();
    if (theme.text) colors.text = *theme.text;
    if (theme.secondary) colors.dim = *theme.secondary;
    if (theme.accent) colors.accent = *theme.accent;
    const auto palette = hud.semantic_colors();
    colors.gain = palette.gain;
    colors.loss = palette.loss;
    return colors;
}

inline UiColor faded(UiColor color, float alpha) {
    color[3] *= alpha;
    return color;
}

// A line that has only so much room: cut at the last letter that fits, with dots after it. It is measured again when
// the text or the room changes.
class FittedLine {
    HudLabel<192> whole_;
    HudLabel<192> shown_;
    float room_ = -1;
    float size_ = 0;

public:
    template <class Hud>
    std::string_view fit(Hud &hud, std::string_view text, const UiLabel &label, float room) {
        constexpr std::string_view dots = "\u2026";
        if (text == whole_.view() && room == room_ && label.size == size_) return shown_.view();
        whole_.assign(text);
        room_ = room;
        size_ = label.size;
        shown_.assign(text);
        size_t bytes = shown_.view().size();
        while (bytes > 0 && hud.overlay_label_width(shown_.view(), label) > room) {
            bytes = utf8_prefix(text, bytes - 1).size();
            shown_.assign(text.substr(0, bytes));
            shown_.append(dots);
        }
        return shown_.view();
    }
};

// A rank in its colour, in a thin frame, before a name (net.css .chat-tag).
struct RankTag {
    static constexpr float padding = 5;

    std::string_view rank;
    UiLabel label;

    template <class Hud>
    float width(Hud &hud) const {
        return rank.empty() ? 0 : hud.overlay_label_width(rank, label) + 2 * padding;
    }

    template <class Hud>
    void draw(Hud &hud, float x, float middle, float width, float height, const UiColor &color) const {
        constexpr UiColor fill = {0, 0, 0, .35f};
        constexpr float radius = 3.5f, edge = .5f;
        hud.overlay_shape({{x, middle - height / 2, width, height}, fill, radius, 1, faded(color, edge)});
        hud.overlay_label(x + padding, middle + hud.overlay_cap(label.size) / 2, rank, label, color);
    }
};

}  // namespace native
