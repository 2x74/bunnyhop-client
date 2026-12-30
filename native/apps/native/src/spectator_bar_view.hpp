#pragma once
#include "hud_geometry.hpp"
#include "name_tags.hpp"
#include "panel_look.hpp"
#include "ui_motion.hpp"
#include <algorithm>
#include <string_view>

// "Watching <name>" at the bottom of the screen with the hint under it (web net/hud.ts SpecBar).
namespace native {

// What the bar shows this frame; |shown| is false while not watching. |look|: the watched name's colour, effect and
// font (watched_name_look); |seconds| runs the effect and the bar's own motion.
struct SpectatorBar {
    bool shown = false;
    bool waiting = false;
    std::string_view name;
    std::string_view hint;
    NameAppearance look;
    double seconds = 0;
};

class SpectatorBarView {
public:
    template <class Hud>
    void draw(Hud &hud, int width, int height, float percent, const SpectatorBar &bar) {
        constexpr float in_seconds = .16f, out_seconds = .14f, name_seconds = .22f;
        constexpr double stale_seconds = .5;
        const bool stale = bar.seconds - last_drawn_ > stale_seconds || bar.seconds < last_drawn_;
        last_drawn_ = bar.seconds;
        const float seconds = hud.frame_seconds();
        if (bar.shown) take(bar);
        fade_.set(bar.shown);
        if (stale) {
            fade_.jump(bar.shown);
            name_.jump(true);
        }
        fade_.step(seconds, in_seconds, out_seconds);
        name_.step(seconds, name_seconds, 0);
        if (fade_.progress() <= 0) return;
        hud.overlay_begin(width, height, percent);
        paint(hud, HudGeometry(width, height, percent));
        hud.overlay_end(width, height);
    }

private:
    static constexpr UiLabel word{.size = 15.5f, .weight = UiWeight::strong, .shadow = .85f};
    static constexpr UiLabel hint_label{
            .size = 12.1f, .weight = UiWeight::strong, .align = UiAlign::center, .shadow = .85f
    };

    // What it says, kept for the moment it leaves.
    HudLabel<128> shown_name_;
    HudLabel<128> hint_;
    NameAppearance look_;
    bool waiting_ = false;
    double effect_seconds_ = 0;
    UiFade fade_;
    // The name of a player you switched to arrives by itself; the rest of the line stands.
    UiFade name_;
    double last_drawn_ = -1e9;

    void take(const SpectatorBar &bar) {
        if (bar.name != shown_name_.view()) {
            shown_name_.assign(bar.name);
            name_.jump(false);
            name_.set(true);
        }
        hint_.assign(bar.hint);
        look_ = bar.look;
        waiting_ = bar.waiting;
        effect_seconds_ = bar.seconds;
    }

    template <class Hud>
    void paint(Hud &hud, const HudGeometry &geometry) const {
        constexpr float hint_from_bottom = 21, line_from_bottom = 40, comes_from = 6, name_from = 5;
        constexpr std::string_view lead = "Watching ";
        const PanelColors colors = panel_colors(hud);
        const std::string_view rest = waiting_ ? ", waiting for them" : "";
        const float lead_width = hud.overlay_label_width(lead, word);
        const float name_width = hud.overlay_name_width(shown_name_.view(), word.size, look_);
        const float rest_width = rest.empty() ? 0 : hud.overlay_label_width(rest, word);
        const float left = std::round((geometry.width - lead_width - name_width - rest_width) / 2);
        const float base = std::round(geometry.height - line_from_bottom);
        const bool calm = hud.motion().reduced;
        const float arrives = calm ? 0 : comes_from * (1 - ui_curves::ease_out.at(fade_.progress()));
        hud.overlay_push({.y = arrives, .opacity = fade_.progress()});
        hud.overlay_label(left, base, lead, word, colors.text);
        const float rises = calm ? 0 : name_from * (1 - ui_curves::ease_out.at(name_.progress()));
        hud.overlay_push({.y = rises, .opacity = name_.progress()});
        hud.overlay_bare_name(
                left + lead_width,
                base - hud.overlay_baseline(word.size),
                shown_name_.view(),
                word.size,
                look_,
                effect_seconds_
        );
        hud.overlay_pop();
        if (!rest.empty()) hud.overlay_label(left + lead_width + name_width, base, rest, word, colors.dim);
        const float hint_base = geometry.height - hint_from_bottom;
        hud.overlay_label(geometry.width / 2, hint_base, hint_.view(), hint_label, faded(colors.text, .9f));
        hud.overlay_pop();
    }
};

}  // namespace native
