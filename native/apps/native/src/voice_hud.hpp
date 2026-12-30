#pragma once
// Voice chat on the HUD (web voice/hud.ts): who is talking, yours on top while you talk, each with their picture, name
// and a live spectrum of the voice, and the line that says why the key did nothing. It is the website's "voice" HUD
// element, bottom left unless the player moved it, lifted above the key row or the chat where it would cover them. Only
// drawing lives here; who talks and how loud comes from voice::VoiceChat.
#include "hud_geometry.hpp"
#include "hud_scoreboard.hpp"
#include "name_tags.hpp"
#include "panel_look.hpp"
#include "ui_list.hpp"
#include "voice_row.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <span>
#include <string_view>

namespace native::voice_hud {

constexpr float left_px = 16;
constexpr float bottom_gap_px = 16;
constexpr float row_height_px = 27;
constexpr float row_gap_px = 4;
constexpr float row_width_px = 210;

// Where the list's top goes when it grows up from `bottom` (HUD units): moved up past each box (in pixels: the key
// row, the chat) it would overlap at `left`, so the list never covers what the native HUD draws there.
inline float list_top(
        const HudGeometry &geometry,
        float left,
        float bottom,
        float list_width,
        float list_height,
        std::span<const HudRect> avoid
) {
    for (bool moved = true; moved;) {
        moved = false;
        for (const auto &box : avoid) {
            if (box.width <= 0 || box.height <= 0) continue;
            const float x = box.x / geometry.scale, y = box.y / geometry.scale;
            const float w = box.width / geometry.scale, h = box.height / geometry.scale;
            const bool across = x < left + list_width && x + w > left;
            if (across && y < bottom && y + h > bottom - list_height) {
                bottom = y - bottom_gap_px / 2;
                moved = true;
            }
        }
    }
    return bottom - list_height;
}

class VoiceView {
public:
    struct Frame {
        int width = 0;
        int height = 0;
        float percent = 100;
        double now = 0;
    };

    VoiceView() { list_.set_timing({.in = .14f, .out = .18f, .spring = ui_springs::glide}); }

    // `players`: the room's rows, for the talkers' pictures and names' looks.
    template <class Hud>
    void
    draw(Hud &hud,
         const Frame &frame,
         std::span<const voice::HudRow> talkers,
         std::string_view line,
         const HudScoreboard &players,
         std::span<const HudRect> avoid = {}) {
        constexpr double stale_seconds = .5;
        const bool stale = frame.now - last_drawn_ > stale_seconds || frame.now < last_drawn_;
        last_drawn_ = frame.now;
        if (stale) list_.clear();
        const bool line_was_gone = line_fade_.progress() <= 0;
        if (!line.empty()) line_.assign(line);
        line_fade_.set(!line.empty());
        if (talkers.empty() && line.empty() && list_.items().empty() && line_fade_.progress() <= 0) return;
        const HudGeometry geometry(frame.width, frame.height, frame.percent);
        hud.overlay_begin(frame.width, frame.height, frame.percent);
        const auto place =
                hud.voice_list_place(left_px, geometry.height - bottom_gap_px - hud_element_size("voice")[1]);
        if (place) {
            const auto [left, box_top, scale] = *place;
            const float top = top_of(geometry, *place, talkers.size() + (line.empty() ? 0 : 1), avoid) / scale;
            // The element's own size on top of the HUD's.
            hud.overlay_frame({.scale = scale});
            take(hud, talkers, players, top);
            const float line_top = top + float(talkers.size()) * (row_height_px + row_gap_px);
            paint(hud, left / scale, line_top, line_was_gone, frame.now);
            hud.overlay_unframe();
        }
        hud.overlay_end(frame.width, frame.height);
    }

private:
    struct Talker {
        HudLabel<96> name;
        NameAppearance look;
        uint64_t avatar = 0;
        unsigned slot = 0;
        bool self = false;
        voice::Bands bars{};
        UiFade picture;
        FittedLine fitted;
    };

    UiList<Talker> list_{8};
    HudLabel<128> line_;
    UiFade line_fade_;
    UiMotion line_place_;
    double last_drawn_ = -1e9;

    // In the lower half of the screen the list grows up from its box's bottom, as the website's does; higher up, down
    // from its top.
    static float top_of(
            const HudGeometry &geometry, const std::array<float, 3> &place, size_t rows, std::span<const HudRect> avoid
    ) {
        const auto [left, box_top, scale] = place;
        const float box_height = hud_element_size("voice")[1] * scale;
        if (box_top + box_height / 2 <= geometry.height / 2) return box_top;
        const float tall = float(rows) * (row_height_px + row_gap_px) * scale;
        return list_top(geometry, left, box_top + box_height, row_width_px * scale, tall, avoid);
    }

    static const ScoreRow *row_of(const HudScoreboard &players, unsigned slot) {
        for (size_t i = 0; i < players.count; ++i)
            if (players.rows[i].slot == slot) return &players.rows[i];
        return nullptr;
    }

    template <class Hud>
    void take(Hud &hud, std::span<const voice::HudRow> talkers, const HudScoreboard &players, float top) {
        constexpr uint64_t own_key = 1u << 20;
        list_.begin_frame();
        for (size_t i = 0; i < talkers.size(); ++i) {
            const auto &talker = talkers[i];
            const float place = top + float(i) * (row_height_px + row_gap_px);
            auto &item = list_.keep(talker.self ? own_key : talker.slot, place, hud.motion());
            if (item.added || item.value.name.view() != talker.name) introduce(item.value, talker, players);
            follow(item.value.bars, talker, hud.frame_seconds());
        }
        list_.end_frame(hud.frame_seconds());
    }

    static void introduce(Talker &value, const voice::HudRow &talker, const HudScoreboard &players) {
        constexpr UiColor white = {1, 1, 1, 1};
        value = {};
        value.name.assign(talker.name);
        value.slot = talker.slot;
        value.self = talker.self;
        if (const auto *row = row_of(players, talker.slot)) {
            value.look = row->look;
            value.avatar = row->avatar;
        }
        value.look.marks = 0;
        value.look.badge_count = 0;
        if (value.look.color == NameAppearance{}.color) value.look.color = white;
    }

    // A bar rises at once and falls by a share of its height every step.
    static void follow(voice::Bands &bars, const voice::HudRow &talker, float seconds) {
        constexpr float fall = .72f, step_seconds = .033f;
        const float kept = std::pow(fall, seconds / step_seconds);
        for (size_t i = 0; i < bars.size(); ++i) {
            const float heard = std::clamp(talker.bands[i] * (.4f + .6f * talker.level), 0.f, 1.f);
            bars[i] = std::max(heard, bars[i] * kept);
        }
    }

    template <class Hud>
    void paint(Hud &hud, float left, float line_top, bool line_was_gone, double now) {
        constexpr float comes_from = -12;
        const PanelColors colors = panel_colors(hud);
        const bool calm = hud.motion().reduced;
        for (auto &item : list_.items()) {
            const float shown = item.presence.progress();
            const float place = item.place.target();
            hud.overlay_push(
                    {.x = calm ? 0 : comes_from * (1 - ui_curves::ease_out.at(shown)),
                     .y = item.place.value() - place,
                     .opacity = item.listed ? std::max(.4f, shown) : shown}
            );
            draw_talker(hud, item.value, {left, place, row_width_px, row_height_px}, colors, now);
            hud.overlay_pop();
        }
        draw_line(hud, left, line_top, line_was_gone, colors);
    }

    template <class Hud>
    static void draw_talker(Hud &hud, Talker &talker, const UiRect &box, const PanelColors &colors, double now) {
        constexpr UiColor plate = {.047f, .047f, .059f, .8f};
        constexpr UiLabel label{.size = 13.3f, .weight = UiWeight::strong};
        constexpr float radius = 5, inset = 3, gap = 7, graph_width = 60, lip = 2;
        if (talker.self) {
            // Yours: a lip in the accent, the game's "this one is you".
            hud.overlay_shape({box, colors.accent, radius});
            hud.overlay_shape({{box.x, box.y, box.width, box.height - lip}, {.047f, .047f, .059f, 1}, radius});
        } else
            hud.overlay_shape({box, plate, radius});
        const float side = box.height - 2 * inset, middle = box.y + box.height / 2;
        draw_picture(hud, talker, {box.x + inset + 1, box.y + inset, side, side});
        const float graph_left = box.right() - graph_width - gap;
        const float name_left = box.x + inset + 1 + side + gap;
        const std::string_view name = talker.fitted.fit(hud, talker.name.view(), label, graph_left - gap - name_left);
        const float name_top = middle + hud.overlay_cap(label.size) / 2 - hud.overlay_baseline(label.size);
        hud.overlay_bare_name(name_left, name_top, name, label.size, talker.look, now);
        const UiColor ink = talker.self ? UiColor{1, 1, 1, 1} : slot_color(talker.slot);
        draw_spectrum(hud, talker.bars, {graph_left, box.y + 4, graph_width, box.height - 8}, ink);
    }

    template <class Hud>
    static void draw_picture(Hud &hud, Talker &talker, const UiRect &box) {
        constexpr float fade_seconds = .22f;
        const float progress = talker.picture.progress();
        if (progress < 1) draw_avatar_stand_in(hud, box, slot_color(talker.slot));
        const uint64_t avatar = talker.avatar || !talker.self ? talker.avatar : hud.own_avatar();
        if (hud.overlay_picture(box, avatar, progress)) talker.picture.set(true);
        talker.picture.step(hud.frame_seconds(), fade_seconds, fade_seconds);
    }

    // Bars mirrored around the middle line, low notes on the left.
    template <class Hud>
    static void draw_spectrum(Hud &hud, const voice::Bands &bars, const UiRect &box, const UiColor &ink) {
        constexpr float gap = 2.5f, quietest = 1, curve = .65f;
        const float pitch = box.width / float(bars.size()), middle = box.y + box.height / 2;
        for (size_t i = 0; i < bars.size(); ++i) {
            const float half = std::max(quietest, std::pow(bars[i], curve) * box.height / 2);
            hud.overlay_shape({{box.x + float(i) * pitch, middle - half, pitch - gap, 2 * half}, ink, 1.5f});
        }
    }

    template <class Hud>
    void draw_line(Hud &hud, float left, float top, bool was_gone, const PanelColors &colors) {
        constexpr UiColor plate = {.047f, .047f, .059f, .8f};
        constexpr UiLabel label{.size = 13.3f, .weight = UiWeight::strong};
        constexpr float radius = 5, side = 9;
        if (was_gone)
            line_place_.jump(top);
        else if (line_fade_.shown())
            hud.motion().aim(line_place_, top, ui_springs::glide);
        line_place_.step(hud.frame_seconds());
        line_fade_.step(hud.frame_seconds(), .14f, .2f);
        if (line_fade_.progress() <= 0) return;
        const float place = line_place_.target();
        const UiRect box{left, place, hud.overlay_label_width(line_.view(), label) + 2 * side, row_height_px};
        hud.overlay_push({.y = line_place_.value() - place, .opacity = line_fade_.progress()});
        hud.overlay_shape({box, plate, radius});
        const float base = place + row_height_px / 2 + hud.overlay_cap(label.size) / 2;
        hud.overlay_label(left + side, base, line_.view(), label, colors.text);
        hud.overlay_pop();
    }
};

}  // namespace native::voice_hud
