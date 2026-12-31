#pragma once
#include "hud_geometry.hpp"
#include "panel_look.hpp"
#include "race_content.hpp"
#include "ui_motion.hpp"
#include <algorithm>
#include <array>
#include <cmath>

// A race on the interface kit (web net/race.ts, net.css #mp-race, #mp-count and #mp-place).
namespace native {

namespace race_look {
// The line at the top of the screen, and the standings just under that place.
constexpr float line_top = .032f, result_top = .04f;
constexpr float text_size = 14.7f, clock_size = 18.4f;
constexpr float time_size = 22, top_time_size = 34, verdict_size = 17;
constexpr float numeral_size = 85, place_size = 62, place_time_size = 17.8f;
constexpr float cap = .7f, next_row = 1.3f, verdict_drop = 27, below_verdict = 11;
constexpr double stamp_ms = 300, go_ms = 650, calm_go_ms = 500, place_ms = 2400, place_out_ms = 400;
constexpr double row_step_ms = 120, verdict_ms = 460, verdict_after_ms = 160;

constexpr float row_size(const RaceStanding &row) {
    return row.top ? top_time_size : time_size;
}

struct Pose {
    float scale = 1;
    float opacity = 1;
};

// Numerals and your place stamp in: from 1.6 times their size to a little under it, then right.
inline Pose stamp_in(double age_ms, bool calm) {
    constexpr float from = 1.6f, under = .96f, lands_at = .6f;
    constexpr UiCurve slam{.2f, .9f, .3f, 1};
    if (age_ms < 0) return {1, 0};
    if (calm) return {};
    const float time = slam.at(float(age_ms / stamp_ms));
    if (time < lands_at) return {from + (under - from) * time / lands_at, time / lands_at};
    return {under + (1 - under) * (time - lands_at) / (1 - lands_at), 1};
}

// GO lands and blows outward while it fades. With reduced motion it only fades.
inline Pose go_out(double age_ms, bool calm) {
    constexpr float from = 1.5f, to = 1.4f, lands_at = .3f;
    constexpr UiCurve ease_out{0, 0, .58f, 1};
    const float age = float(age_ms / (calm ? calm_go_ms : go_ms));
    if (age < 0 || age >= 1) return {1, 0};
    const float time = ease_out.at(age);
    const bool landing = time < lands_at;
    const float share = landing ? time / lands_at : (time - lands_at) / (1 - lands_at);
    const float opacity = landing ? share : 1 - share;
    if (calm) return {1, opacity};
    return {landing ? from + (1 - from) * share : 1 + (to - 1) * share, opacity};
}

// The verdict slams down: past its size, a little back, then right (web notify stamp()).
inline Pose slam(double age_ms, bool calm) {
    constexpr UiCurve curve{.2f, .9f, .3f, 1};
    constexpr float from = 1.7f, under = .94f, over = 1.02f, first = .4f, second = .7f;
    if (calm) return {};
    if (age_ms < 0) return {1, 0};
    const float time = curve.at(float(age_ms / verdict_ms));
    if (time < first) return {from + (under - from) * time / first, time / first};
    if (time < second) return {under + (over - under) * (time - first) / (second - first), 1};
    return {over + (1 - over) * (time - second) / (1 - second), 1};
}
}  // namespace race_look

// Where the standings end, so the end card and notices sit under them; 0 without any.
inline float race_result_bottom(const RaceContent &race, float screen_height) {
    using namespace race_look;
    if (!race.row_count) return 0;
    float base = screen_height * result_top;
    for (size_t i = 0; i < race.row_count; ++i)
        base += (i ? next_row : cap) * row_size(race.rows[i]);
    return base + verdict_drop + below_verdict;
}

class RaceView {
public:
    struct Frame {
        int width = 0;
        int height = 0;
        float percent = 100;
        double now = 0;
        // The end card's bottom edge while it is up: your place goes under it.
        float card_bottom = 0;
    };

    template <class Hud>
    void draw(Hud &hud, const Frame &frame, const RaceContent &race) {
        constexpr double stale_seconds = .5;
        const bool stale = frame.now - last_drawn_ > stale_seconds || frame.now < last_drawn_;
        last_drawn_ = frame.now;
        take(race, stale);
        if (!visible(race)) return;
        const HudGeometry geometry(frame.width, frame.height, frame.percent);
        const Inks inks = inks_of(hud);
        hud.overlay_begin(frame.width, frame.height, frame.percent);
        draw_line(hud, geometry, inks, stale);
        draw_numerals(hud, geometry, race, inks);
        draw_place(hud, geometry, frame.card_bottom, race, inks);
        draw_standings(hud, geometry, inks);
        hud.overlay_end(frame.width, frame.height);
        const float seconds = hud.frame_seconds();
        // Standings come up in the line's place, so it doesn't linger under them.
        line_fade_.step(seconds, .16f, race.row_count ? .01f : .16f);
        result_fade_.step(seconds, .01f, .22f);
    }

private:
    // As the website's race takes them from the theme: the HUD's own text colour, not a panel's.
    struct Inks {
        UiColor text = {1, 1, 1, 1};
        UiColor dim;
        UiColor accent;
        UiColor gain;
    };

    static constexpr float shadow = .85f;

    // The last line and standings, for the moment they leave.
    RaceContent shown_;
    UiFade line_fade_;
    UiFade result_fade_;
    UiMotion line_left_;
    double last_drawn_ = -1e9;

    template <class Hud>
    static Inks inks_of(const Hud &hud) {
        const PanelColors colors = panel_colors(hud);
        Inks inks;
        if (hud.theme().text) inks.text = *hud.theme().text;
        // It stands on the bare picture, where the panels' quiet colour gets lost.
        inks.dim = mixed(colors.dim, inks.text, .5f);
        inks.accent = colors.accent;
        inks.gain = colors.gain;
        return inks;
    }

    void take(const RaceContent &race, bool stale) {
        if (race.line_count) {
            shown_.line = race.line;
            shown_.line_count = race.line_count;
        }
        if (race.row_count) {
            shown_.rows = race.rows;
            shown_.row_count = race.row_count;
            shown_.verdict = race.verdict;
            shown_.won = race.won;
            shown_.columns = race.columns;
        }
        shown_.over_age = race.row_count ? race.over_age : 1e9;
        line_fade_.set(race.line_count > 0);
        result_fade_.set(race.row_count > 0);
        if (!stale) return;
        line_fade_.jump(line_fade_.shown());
        result_fade_.jump(result_fade_.shown());
    }

    bool visible(const RaceContent &race) const {
        return line_fade_.shown() || line_fade_.progress() > 0 || result_fade_.shown() || result_fade_.progress() > 0
               || race.numeral_age >= 0 || race.go_age >= 0 || race.place_age >= 0;
    }

    static UiLabel label_of(const RacePiece &piece) {
        return {.size = piece.clock ? race_look::clock_size : race_look::text_size,
                .weight = piece.strong ? UiWeight::display : UiWeight::strong,
                .tabular = piece.clock,
                .shadow = shadow};
    }

    template <class Hud>
    void draw_line(Hud &hud, const HudGeometry &geometry, const Inks &inks, bool stale) {
        using namespace race_look;
        constexpr float gap = 1.2f * text_size;
        if (!line_fade_.shown() && line_fade_.progress() <= 0) return;
        std::array<float, 7> widths{};
        float width = 0;
        for (size_t i = 0; i < shown_.line_count; ++i) {
            const auto &piece = shown_.line[i];
            widths[i] = hud.overlay_label_width(piece.text.view(), label_of(piece));
            width += widths[i] + (piece.apart ? gap : 0);
        }
        // A part that joins the line moves the others over instead of jumping them.
        const float target = (geometry.width - width) / 2;
        if (stale || line_fade_.progress() == 0)
            line_left_.jump(target);
        else
            hud.motion().aim(line_left_, target, ui_springs::glide);
        line_left_.step(hud.frame_seconds());
        hud.overlay_push({.x = line_left_.value() - target, .opacity = std::max(.4f, line_fade_.progress())});
        const float base = geometry.height * line_top + clock_size * 1.05f;
        float x = target;
        for (size_t i = 0; i < shown_.line_count; ++i) {
            const auto &piece = shown_.line[i];
            if (piece.apart) x += gap;
            const UiColor &ink = piece.ink == RaceInk::dim ? inks.dim : inks.text;
            hud.overlay_label(x, base, piece.text.view(), label_of(piece), ink);
            x += widths[i];
        }
        hud.overlay_pop();
    }

    // Text scaled about its middle, which sits at `middle`.
    template <class Hud>
    static void posed(
            Hud &hud, float x, float middle, std::string_view text, float size, const UiColor &ink, race_look::Pose pose
    ) {
        if (pose.opacity <= 0) return;
        const UiLabel label{
                .size = size, .weight = UiWeight::display, .tabular = true, .align = UiAlign::center, .shadow = shadow
        };
        hud.overlay_push({.pivot_x = x, .pivot_y = middle, .scale = pose.scale, .opacity = pose.opacity});
        hud.overlay_label(x, middle + hud.overlay_cap(size) / 2, text, label, ink);
        hud.overlay_pop();
    }

    // At crosshair height.
    template <class Hud>
    static void draw_numerals(Hud &hud, const HudGeometry &geometry, const RaceContent &race, const Inks &inks) {
        using namespace race_look;
        constexpr float above_middle = 30;
        const float middle = geometry.height / 2 - above_middle - numeral_size * cap / 2;
        const bool calm = hud.motion().reduced;
        if (race.numeral_age >= 0) {
            HudLabel<8> numeral;
            numeral.append_number(race.numeral);
            posed(hud,
                  geometry.width / 2,
                  middle,
                  numeral.view(),
                  numeral_size,
                  inks.text,
                  stamp_in(race.numeral_age, calm));
        } else if (race.go_age >= 0)
            posed(hud, geometry.width / 2, middle, "GO", numeral_size, inks.accent, go_out(race.go_age, calm));
    }

    // Your place, just above the crosshair, until the standings take over.
    template <class Hud>
    static void
    draw_place(Hud &hud, const HudGeometry &geometry, float card_bottom, const RaceContent &race, const Inks &inks) {
        using namespace race_look;
        constexpr float above_middle = 118, under_card = 16, time_gap = 15, rises = 12;
        constexpr double fade_ms = 160, over_fade_ms = 150;
        if (race.place_age < 0) return;
        const bool calm = hud.motion().reduced;
        race_look::Pose pose = stamp_in(race.place_age, calm);
        if (calm) pose.opacity = float(std::min(1., race.place_age / fade_ms));
        const float out = float(std::clamp((race.place_age - place_ms) / place_out_ms, 0., 1.));
        pose.opacity *= 1 - out;
        if (race.over_age >= 0) pose.opacity *= float(std::clamp(1 - race.over_age / over_fade_ms, 0., 1.));
        if (pose.opacity <= 0) return;
        const float lift = calm ? 0 : rises * ui_curves::ease_out.at(out);
        const float top = std::max(geometry.height / 2 - above_middle, card_bottom > 0 ? card_bottom + under_card : 0);
        const float x = geometry.width / 2;
        const bool first = race.place.view() == "1st";
        hud.overlay_push({.y = -lift});
        posed(hud, x, top + place_size * cap / 2, race.place.view(), place_size, first ? inks.gain : inks.text, pose);
        const float time_middle = top + place_size * cap + time_gap + place_time_size * cap / 2;
        if (!race.place_time.empty())
            posed(hud, x, time_middle, race.place_time.view(), place_time_size, inks.text, pose);
        hud.overlay_pop();
    }

    struct Columns {
        float place = 0;
        float name = 0;
        float time = 0;
    };

    static UiLabel word_label(bool strong) {
        return {.size = race_look::text_size,
                .weight = strong ? UiWeight::display : UiWeight::strong,
                .tabular = strong,
                .shadow = shadow};
    }

    static UiLabel time_label(const RaceStanding &row) {
        return {.size = race_look::row_size(row), .weight = UiWeight::display, .tabular = true, .shadow = shadow};
    }

    template <class Hud>
    static Columns columns_of(Hud &hud, const RaceStanding &row) {
        const float place = row.place.empty() ? 0 : hud.overlay_label_width(row.place.view(), word_label(true));
        return {place,
                hud.overlay_label_width(row.name.view(), word_label(false)),
                hud.overlay_label_width(row.time.view(), time_label(row))};
    }

    template <class Hud>
    void draw_standings(Hud &hud, const HudGeometry &geometry, const Inks &inks) const {
        using namespace race_look;
        if (!shown_.row_count || (!result_fade_.shown() && result_fade_.progress() <= 0)) return;
        std::array<Columns, 5> columns;
        Columns widest;
        for (size_t i = 0; i < shown_.row_count; ++i) {
            columns[i] = columns_of(hud, shown_.rows[i]);
            widest.place = std::max(widest.place, columns[i].place);
            widest.name = std::max(widest.name, columns[i].name);
            widest.time = std::max(widest.time, columns[i].time);
        }
        const bool leaving = !result_fade_.shown();
        hud.overlay_push({.opacity = leaving ? result_fade_.progress() : 1});
        float base = geometry.height * result_top;
        for (size_t i = 0; i < shown_.row_count; ++i) {
            const auto &row = shown_.rows[i];
            base += (i ? next_row : cap) * row_size(row);
            draw_row(
                    hud,
                    row,
                    columns[i],
                    shown_.columns ? widest : columns[i],
                    geometry.width / 2,
                    base,
                    shown_.over_age - double(i) * row_step_ms,
                    inks
            );
        }
        const double since = shown_.over_age - double(shown_.row_count) * row_step_ms - verdict_after_ms;
        posed(hud,
              geometry.width / 2,
              base + verdict_drop - verdict_size * cap / 2,
              shown_.verdict.view(),
              verdict_size,
              shown_.won ? inks.gain : inks.text,
              slam(since, hud.motion().reduced));
        hud.overlay_pop();
    }

    // One row, landing from a little above its place.
    template <class Hud>
    void draw_row(
            Hud &hud,
            const RaceStanding &row,
            const Columns &own,
            const Columns &room,
            float middle,
            float base,
            double age_ms,
            const Inks &inks
    ) const {
        constexpr float column_gap = race_look::text_size * .7f, comes_from = -8;
        constexpr double fade_ms = 160, land_ms = 420;
        const bool calm = hud.motion().reduced;
        const float opacity = calm ? 1 : float(std::clamp(age_ms / fade_ms, 0., 1.));
        if (opacity <= 0) return;
        const float drop = calm ? 0 : comes_from * (1 - ui_curves::land.at(float(age_ms / land_ms)));
        const float place_room = room.place > 0 ? room.place + column_gap : 0;
        const float left = middle - (place_room + room.name + column_gap + room.time) / 2;
        const float right = left + place_room + room.name + column_gap + room.time;
        const UiColor &ink = row.top || row.lit ? inks.text : inks.dim;
        hud.overlay_push({.y = drop, .opacity = opacity});
        if (!row.place.empty())
            hud.overlay_label(left + room.place - own.place, base, row.place.view(), word_label(true), ink);
        hud.overlay_label(left + place_room, base, row.name.view(), word_label(false), ink);
        const UiColor &time_ink = row.top && shown_.won ? inks.gain : ink;
        hud.overlay_label(right - own.time, base, row.time.view(), time_label(row), time_ink);
        hud.overlay_pop();
    }
};

}  // namespace native
