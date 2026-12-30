#pragma once
#include "hud_scoreboard.hpp"
#include "hud_theme.hpp"
#include "ui_list.hpp"
#include "ui_number.hpp"
#include "ui_types.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <string_view>

// The Tab board: the website's (net/hud.ts Scoreboard, net.css #mp-scoreboard) on the interface kit. Rows glide to
// their new places, a finish lights its row up, and the board springs open and closed under the key: the first frame
// after the press already shows it.
namespace native {

struct BoardColors {
    UiColor text = {.937f, .914f, .867f, 1};
    UiColor dim = {.722f, .694f, .643f, 1};
    UiColor faint = {.545f, .522f, .475f, 1};
    UiColor accent = {1, .706f, .235f, 1};
    UiColor gain = {.302f, 1, .533f, 1};
    UiColor practice = {.949f, .902f, .29f, 1};
};

// The player's Custom CSS and colour-blind palette over the website's colours.
template <class Hud>
BoardColors board_colors(const Hud &hud) {
    BoardColors colors;
    const auto &theme = hud.theme();
    if (theme.text) colors.text = *theme.text;
    if (theme.secondary) colors.dim = *theme.secondary;
    if (theme.accent) colors.accent = *theme.accent;
    colors.gain = hud.semantic_colors().gain;
    return colors;
}

namespace board_look {
constexpr UiColor panel = {.039f, .047f, .063f, .93f};
constexpr UiColor moving_row = {.055f, .064f, .082f, .96f};
constexpr UiColor edge = {.937f, .914f, .867f, .15f};
constexpr UiColor line = {.937f, .914f, .867f, .08f};
constexpr UiColor row_line = {1, 1, 1, .05f};
constexpr UiShadow shadow = {.inset = 16, .drop = 18, .blur = 21, .color = {0, 0, 0, .55f}};
constexpr UiColor white = {1, 1, 1, 1};
constexpr UiColor tag_fill = {0, 0, 0, .35f};
constexpr float you_wash = .1f;

constexpr float width = 860;
constexpr float screen_share = .92f;
constexpr float top_share = .12f;
constexpr float height_share = .76f;
// A room too full for that may take this much of the screen.
constexpr float full_height_share = .9f;
constexpr float padding = 18;
constexpr float radius = 10;
constexpr float head_height = 38;
constexpr float columns_height = 28;
constexpr float foot_height = 30;
constexpr float spectator_line = 19;
constexpr float column_gap = 28;
constexpr float row_tallest = 30;
constexpr float row_shortest = 20;
// Narrower than this, a table leaves its Style column out.
constexpr float style_from_width = 620;
constexpr float narrowest_table = 430;

constexpr float open_seconds = .07f;
constexpr float close_seconds = .1f;
// How much of the board the first frame already shows.
constexpr float first_opacity = .7f;
constexpr float light_seconds = 1.9f;
constexpr float light_sweep_seconds = .5f;
// The board wasn't drawn for this long (the menu was up, say): what changed meanwhile is simply there.
constexpr double stale_seconds = .3;
}  // namespace board_look

// Where everything goes, in HUD units. A full room gets shorter rows, then two tables side by side; when even that
// can't hold everyone, the rows around yours show.
struct BoardLayout {
    UiRect panel;
    size_t players = 0;
    size_t spectators = 0;
    size_t tables = 1;
    // Rows in each table, and the first one shown.
    size_t rows = 0;
    size_t first = 0;
    float table_width = 0;
    float row_height = board_look::row_tallest;

    float inner_left() const { return panel.x + board_look::padding; }

    float inner_right() const { return panel.right() - board_look::padding; }

    float rows_top() const {
        return panel.y + board_look::padding + board_look::head_height + board_look::columns_height;
    }

    float rows_bottom() const { return rows_top() + float(rows) * row_height; }

    float table_left(float table) const { return inner_left() + table * (table_width + board_look::column_gap); }

    bool whole() const { return rows * tables >= players; }

    // Text and pictures shrink a little with the rows.
    float size(float at_full_height) const {
        constexpr float most_shrunk = .16f;
        const float missing =
                (board_look::row_tallest - row_height) / (board_look::row_tallest - board_look::row_shortest);
        return at_full_height * (1 - most_shrunk * std::clamp(missing, 0.f, 1.f));
    }
};

inline BoardLayout board_layout(const HudGeometry &geometry, const HudScoreboard &board) {
    using namespace board_look;
    BoardLayout layout;
    size_t your_place = 0;
    for (size_t i = 0; i < board.count; ++i) {
        const auto &row = board.rows[i];
        if (row.you && !row.spectator) your_place = layout.players;
        ++(row.spectator ? layout.spectators : layout.players);
    }
    const float widest = geometry.width * screen_share;
    float panel_width = std::min(width, widest);
    const float around = padding * 2 + head_height + columns_height + foot_height
                         + (layout.spectators ? spectator_line : 0) - padding / 2;
    const size_t wanted = std::max<size_t>(1, layout.players);
    const auto row_height = [&](size_t rows, float share) {
        return std::min(row_tallest, std::floor((geometry.height * share - around) / float(rows)));
    };
    layout.rows = wanted;
    layout.row_height = row_height(wanted, height_share);
    if (layout.row_height < row_shortest) layout.row_height = row_height(wanted, full_height_share);
    if (layout.row_height < row_shortest && widest >= 2 * (narrowest_table + padding) + column_gap) {
        layout.tables = 2;
        layout.rows = (wanted + 1) / 2;
        layout.row_height = row_height(layout.rows, full_height_share);
        panel_width = std::min(widest, 2 * width);
    }
    if (layout.row_height < row_shortest) {
        layout.row_height = row_shortest;
        layout.rows = size_t(std::max(1.f, std::floor((geometry.height * full_height_share - around) / row_shortest)));
        const size_t shown = layout.rows * layout.tables;
        if (shown < layout.players) {
            const size_t before = shown / 2;
            layout.first = std::min(your_place > before ? your_place - before : 0, layout.players - shown);
        }
    }
    const float height = around + float(layout.rows) * layout.row_height;
    layout.panel = {
            std::round((geometry.width - panel_width) / 2),
            std::round(std::min(geometry.height * top_share, (geometry.height - height) / 2)),
            panel_width,
            height
    };
    layout.table_width = (panel_width - 2 * padding - float(layout.tables - 1) * column_gap) / float(layout.tables);
    return layout;
}

// A table's columns, from its left edge.
struct BoardColumns {
    float player;
    float player_end;
    float style;
    float time;
    float best;
    float ping_end;
    bool has_style;

    explicit BoardColumns(const BoardLayout &layout) {
        constexpr float place_width = 34, ping_width = 44, gap = 14;
        const float clock_width = layout.size(96), style_width = layout.size(104);
        has_style = layout.table_width >= board_look::style_from_width;
        ping_end = layout.table_width;
        best = ping_end - ping_width - clock_width;
        time = best - clock_width - gap;
        style = time - style_width;
        player = place_width;
        player_end = (has_style ? style : time) - gap;
    }
};

class ScoreboardView {
public:
    // What a frame needs besides the board itself.
    struct Frame {
        int width = 0;
        int height = 0;
        float percent = 100;
        bool open = true;
        double now = 0;
        double epoch_ms = 0;
        // Your own run and style, which the game knows before the room does.
        const ScoreLocal *local = nullptr;
        std::string_view local_style;
    };

    ScoreboardView() { rows_.set_timing({.in = .18f, .out = .14f, .spring = ui_springs::glide}); }

    bool visible() const { return !shown_.idle() || shown_.shown(); }

    template <class Hud>
    void draw(Hud &hud, const Frame &frame, const HudScoreboard &board) {
        const float seconds = hud.frame_seconds();
        const auto &motion = hud.motion();
        const bool stale = frame.now - last_drawn_ > board_look::stale_seconds || frame.now < last_drawn_;
        last_drawn_ = frame.now;
        const bool was_visible = visible() && !stale;
        if (stale) shown_.jump(false);
        follow_key(frame.open, was_visible, seconds, motion);
        const BoardLayout layout = board_layout(HudGeometry(frame.width, frame.height, frame.percent), board);
        if (stale || !rows_seen_ || board.revision != revision_ || layout.first != first_
            || layout.rows != rows_per_table_)
            take_rows(board, layout, frame.local != nullptr, stale, motion);
        watch_your_run(frame, stale);
        move(layout, seconds, was_visible, motion);
        if (!visible()) return;
        paint(hud, frame, board, layout);
    }

    // The board as it stands at this moment, everything in its place.
    template <class Hud>
    void show_still(Hud &hud, const Frame &frame, const HudScoreboard &board) {
        shown_.jump(true);
        opening_.jump(1);
        last_drawn_ = frame.now;
        const BoardLayout layout = board_layout(HudGeometry(frame.width, frame.height, frame.percent), board);
        take_rows(board, layout, frame.local != nullptr, true, {});
        move(layout, 0, false, {});
        paint(hud, frame, board, layout);
    }

private:
    struct Row {
        ScoreRow score;
        size_t place = 0;
        // Which table it is in; between two while it changes over.
        UiMotion table;
        UiRollingNumber place_number;
        UiRollingNumber best_number;
        UiFade picture;
        UiMotion time_pop;
        // Seconds since it finished a run, past light_seconds when that is over.
        float lit = board_look::light_seconds;
        double finished_seconds = -1;
        // The name's length that fits, and whether the rank tag fits beside it, for the width it was measured at.
        float measured_width = -1;
        float measured_size = 0;
        size_t name_bytes = 0;
        float name_width = 0;
        bool shows_rank = true;
    };

    UiList<Row> rows_{64};
    UiFade shown_;
    UiMotion opening_{0};
    UiMotion height_{0};
    uint64_t revision_ = 0;
    size_t first_ = 0;
    size_t rows_per_table_ = 0;
    bool rows_seen_ = false;
    double last_drawn_ = -1e9;

    // The board is there from the key's first frame on and settles from a little above; letting go takes it away
    // from wherever it was.
    void follow_key(bool open, bool was_visible, float seconds, const UiMotionPreference &motion) {
        shown_.set(open);
        if (open && !was_visible) opening_.jump(0);
        motion.aim(opening_, open ? 1.f : 0.f, open ? ui_springs::open : ui_springs::calm);
        opening_.step(seconds);
        shown_.step(seconds, board_look::open_seconds, board_look::close_seconds);
    }

    static uint64_t row_key(const ScoreRow &row) {
        // Another player in the same slot is another row.
        return avatar_key(row.name) ^ uint64_t(row.slot) << 1;
    }

    static double finished_seconds(const ScoreRow &row) { return row.timer == 3 ? row.seconds : -1; }

    void take_rows(
            const HudScoreboard &board,
            const BoardLayout &layout,
            bool plays_itself,
            bool stale,
            const UiMotionPreference &motion
    ) {
        revision_ = board.revision;
        first_ = layout.first;
        rows_per_table_ = layout.rows;
        rows_seen_ = true;
        rows_.begin_frame();
        size_t place = 0;
        for (size_t i = 0; i < board.count; ++i) {
            const auto &score = board.rows[i];
            if (score.spectator) continue;
            const size_t table =
                    std::min(layout.tables - 1, place > layout.first ? (place - layout.first) / layout.rows : 0);
            const float line = float(place) - float(layout.first) - float(table * layout.rows);
            auto &item = rows_.keep(row_key(score), line, motion);
            update_row(item.value, score, place, float(table), item.added, stale, motion);
            if (!score.you || !plays_itself) note_finish(item.value, finished_seconds(score), !item.added && !stale);
            ++place;
        }
    }

    static void update_row(
            Row &row,
            const ScoreRow &score,
            size_t place,
            float table,
            bool added,
            bool stale,
            const UiMotionPreference &motion
    ) {
        const bool rolls = !added && !stale;
        HudLabel<UiRollingNumber::longest> number;
        number.format("%zu", place + 1);
        if (rolls)
            row.place_number.show(number.view(), place > row.place, motion);
        else
            row.place_number.jump(number.view());
        if (rolls)
            motion.aim(row.table, table, ui_springs::glide);
        else
            row.table.jump(table);
        format_best(number, score);
        if (rolls && score.style == row.score.style && score.pb && row.score.pb)
            row.best_number.show(number.view(), *score.pb > *row.score.pb, motion);
        else
            row.best_number.jump(number.view());
        if (added) row.lit = board_look::light_seconds;
        if (score.name != row.score.name || score.rank != row.score.rank || score.host != row.score.host)
            row.measured_width = -1;
        if (score.avatar != row.score.avatar) row.picture.jump(false);
        row.place = place;
        row.score = score;
    }

    static void format_best(HudLabel<UiRollingNumber::longest> &label, const ScoreRow &score) {
        HudLabel<48> time;
        if (score.pb)
            format_hud_time(time, *score.pb);
        else
            time.assign("\u2014");
        label.assign(time.view());
    }

    static void note_finish(Row &row, double finished, bool lights) {
        if (finished >= 0 && finished != row.finished_seconds && lights) {
            row.lit = 0;
            row.time_pop.jump(1);
            row.time_pop.aim(0, ui_springs::bouncy);
        }
        row.finished_seconds = finished;
    }

    // Your own run's finish comes from the game, frames before the room's word of it.
    void watch_your_run(const Frame &frame, bool stale) {
        if (!frame.local) return;
        for (auto &item : rows_.items()) {
            if (!item.value.score.you) continue;
            note_finish(item.value, frame.local->status == 2 ? frame.local->seconds : -1, !stale);
            return;
        }
    }

    void move(const BoardLayout &layout, float seconds, bool was_visible, const UiMotionPreference &motion) {
        if (!was_visible) {
            rows_.settle();
            height_.jump(layout.panel.height);
        }
        motion.aim(height_, layout.panel.height, ui_springs::glide);
        height_.step(seconds);
        rows_.end_frame(seconds);
        for (auto &item : rows_.items()) {
            Row &row = item.value;
            if (!was_visible) {
                row.table.jump(row.table.target());
                row.place_number.settle();
                row.best_number.settle();
                row.time_pop.jump(0);
            }
            if (motion.reduced) row.time_pop.jump(0);
            row.table.step(seconds);
            row.place_number.step(seconds);
            row.best_number.step(seconds);
            row.time_pop.step(seconds);
            row.lit = std::min(board_look::light_seconds, row.lit + seconds);
        }
    }

    template <class Hud>
    void paint(Hud &hud, const Frame &frame, const HudScoreboard &board, const BoardLayout &layout) {
        using namespace board_look;
        hud.overlay_begin(frame.width, frame.height, frame.percent);
        hud.overlay_fade(0);
        const BoardColors colors = board_colors(hud);
        UiRect panel = layout.panel;
        panel.height = height_.value();
        const float opacity =
                shown_.shown() ? first_opacity + (1 - first_opacity) * shown_.progress() : shown_.progress();
        constexpr float drop = 10, smallest = .985f;
        const float open = opening_.value();
        hud.overlay_push(
                {.pivot_x = panel.x + panel.width / 2,
                 .pivot_y = panel.y,
                 .scale = smallest + (1 - smallest) * open,
                 .y = -drop * (1 - open),
                 .opacity = opacity}
        );
        hud.overlay_shadow(panel, radius, board_look::shadow);
        hud.overlay_shape({panel, board_look::panel, radius, 1, edge});
        draw_head(hud, frame, board, layout, colors);
        const BoardColumns columns(layout);
        for (size_t table = 0; table < layout.tables; ++table)
            draw_column_names(hud, layout, columns, table, colors);
        draw_rows(hud, frame, layout, columns, colors);
        draw_foot(hud, board, layout, colors, panel.bottom());
        hud.overlay_pop();
        hud.overlay_fade(1);
        hud.overlay_end(frame.width, frame.height);
    }

    static constexpr UiLabel room_label{.size = 16.5f};
    static constexpr UiLabel map_label{.size = 14.5f};
    static constexpr UiLabel detail_label{.size = 13, .weight = UiWeight::body};
    static constexpr UiLabel tier_label{.size = 11, .weight = UiWeight::display};
    static constexpr UiLabel column_label{.size = 11.5f};
    static constexpr UiLabel hint_label{.size = 11.5f, .weight = UiWeight::body};

    static void time_left(HudLabel<48> &label, const ScoreHead &head, double epoch_ms) {
        if (head.ends_at_ms <= 0) {
            label.assign(head.time_left);
            return;
        }
        const auto seconds = unsigned(std::clamp(std::ceil((head.ends_at_ms - epoch_ms) / 1000), 0., 86400.));
        // An hour or more (the Daily room's day is up to 24 hours): "5h 12m left", as the website's room board says.
        if (seconds >= 3600)
            label.format("%uh %um left", seconds / 3600, seconds / 60 % 60);
        else if (seconds)
            label.format("%u:%02u left", seconds / 60, seconds % 60);
        else
            label.assign("last round");
    }

    template <class Hud>
    static void draw_head(
            Hud &hud,
            const Frame &frame,
            const HudScoreboard &board,
            const BoardLayout &layout,
            const BoardColors &colors
    ) {
        using namespace board_look;
        const auto &head = board.head;
        constexpr float baseline_down = 16, gap = 14, tier_padding = 6;
        const float baseline = layout.panel.y + padding + baseline_down;
        const std::string_view room = head.room.empty() ? std::string_view("Solo") : std::string_view(head.room);
        const float room_width = hud.overlay_label(layout.inner_left(), baseline, room, room_label, colors.text);
        HudLabel<96> players;
        players.format("%zu/%u players", layout.players + layout.spectators, head.max);
        const float left =
                layout.inner_left() + room_width + gap
                + hud.overlay_label(
                        layout.inner_left() + room_width + gap, baseline, players.view(), detail_label, colors.dim
                );
        HudLabel<48> time;
        time_left(time, head, frame.epoch_ms);
        HudLabel<96> next;
        if (!head.next_map.empty()) {
            next.assign("Next: ");
            next.append(head.next_map);
        }
        HudLabel<8> tier;
        format_tier_label(tier, head.tier);
        const UiColor tier_ink = tier_color(head.tier);
        const float map_width = hud.overlay_label_width(head.map, map_label);
        const float tier_width = hud.overlay_label_width(tier.view(), tier_label) + 2 * tier_padding;
        const auto part = [&](std::string_view text) {
            return text.empty() ? 0 : hud.overlay_label_width(text, detail_label) + gap;
        };
        float used = map_width + 7 + tier_width + part(time.view()) + part(next.view());
        // What comes next gives way first, then the clock.
        const float room_left = layout.inner_right() - left - gap;
        if (used > room_left) {
            used -= part(next.view());
            next.assign("");
        }
        if (used > room_left) {
            used -= part(time.view());
            time.assign("");
        }
        float x = layout.inner_right() - used;
        x += hud.overlay_label(x, baseline, head.map, map_label, colors.text) + 7;
        constexpr float tier_height = 17, tier_radius = 3.5f, tier_fill = .12f, tier_edge = .45f;
        const float middle = baseline - hud.overlay_cap(map_label.size) / 2;
        hud.overlay_shape(
                {{x, middle - tier_height / 2, tier_width, tier_height},
                 faded(tier_ink, tier_fill),
                 tier_radius,
                 1,
                 faded(tier_ink, tier_edge)}
        );
        hud.overlay_label(
                x + tier_padding, middle + hud.overlay_cap(tier_label.size) / 2, tier.view(), tier_label, tier_ink
        );
        x += tier_width;
        for (const auto text : {time.view(), next.view()})
            if (!text.empty()) x += gap + hud.overlay_label(x + gap, baseline, text, detail_label, colors.dim);
        hud.overlay_shape(
                {{layout.inner_left(),
                  layout.panel.y + padding + head_height - 8,
                  layout.inner_right() - layout.inner_left(),
                  1},
                 line}
        );
    }

    static UiColor faded(UiColor color, float alpha) {
        color[3] *= alpha;
        return color;
    }

    template <class Hud>
    static void draw_column_names(
            Hud &hud, const BoardLayout &layout, const BoardColumns &columns, size_t table, const BoardColors &colors
    ) {
        constexpr float baseline_up = 10;
        const float left = layout.table_left(float(table)), baseline = layout.rows_top() - baseline_up;
        const auto name = [&](float x, std::string_view text) {
            hud.overlay_label(left + x, baseline, text, column_label, colors.faint);
        };
        name(0, "#");
        name(columns.player, "Player");
        if (columns.has_style) name(columns.style, "Style");
        name(columns.time, "Time");
        name(columns.best, "PB");
        UiLabel ping = column_label;
        ping.align = UiAlign::right;
        hud.overlay_label(left + columns.ping_end, baseline, "Ping", ping, colors.faint);
    }

    // Rows that stand still first, then those on their way down, then those on their way up, over the rest.
    template <class Hud>
    void draw_rows(
            Hud &hud,
            const Frame &frame,
            const BoardLayout &layout,
            const BoardColumns &columns,
            const BoardColors &colors
    ) {
        constexpr float beside = 12;
        const float height = height_.value() - (layout.panel.height - (layout.rows_bottom() - layout.rows_top()));
        const float more = layout.whole() ? 0 : layout.row_height;
        hud.overlay_clip(
                {layout.panel.x + 1, layout.rows_top(), layout.panel.width - 2, height + 1},
                layout.first ? more : 0,
                layout.first + layout.rows * layout.tables < layout.players ? more : 0
        );
        for (size_t table = 0; table < layout.tables; ++table) {
            const size_t in_table = table + 1 < layout.tables ? layout.rows : layout.players - table * layout.rows;
            for (size_t line = 0; line < std::min(layout.rows, in_table); ++line)
                hud.overlay_shape(
                        {{layout.table_left(float(table)) - beside / 2,
                          layout.rows_top() + float(line) * layout.row_height,
                          layout.table_width + beside,
                          1},
                         board_look::row_line}
                );
        }
        enum class Turn { still, down, up };
        for (const Turn turn : {Turn::still, Turn::down, Turn::up}) {
            for (auto &item : rows_.items()) {
                const Turn own = !item.place.moving() && !item.value.table.moving() ? Turn::still
                                 : item.place.target() > item.place.value()         ? Turn::down
                                                                                    : Turn::up;
                if (own != turn) continue;
                const float line = item.place.value();
                if (line < -1 || line > float(layout.rows)) continue;
                hud.overlay_push(
                        {.x = item.value.table.value() * (layout.table_width + board_look::column_gap),
                         .y = line * layout.row_height,
                         .opacity = item.presence.progress()}
                );
                draw_row(hud, frame, layout, columns, item.value, own != Turn::still, colors);
                hud.overlay_pop();
            }
        }
        hud.overlay_unclip();
    }

    // One row, drawn where the first one goes; its pose takes it to its place.
    template <class Hud>
    static void draw_row(
            Hud &hud,
            const Frame &frame,
            const BoardLayout &layout,
            const BoardColumns &columns,
            Row &row,
            bool moving,
            const BoardColors &colors
    ) {
        constexpr float beside = 6;
        const float left = layout.inner_left(), top = layout.rows_top();
        const UiRect box{left - beside, top + 1, layout.table_width + 2 * beside, layout.row_height - 1};
        if (moving) hud.overlay_shape({box, board_look::moving_row, 4});
        if (row.score.you) {
            hud.overlay_shape({box, faded(colors.accent, board_look::you_wash)});
            hud.overlay_shape({{box.x, box.y, 3, box.height}, colors.accent, 1.5f});
        }
        draw_light(hud, box, row, colors);
        const float text = layout.size(13.5f);
        const float baseline = top + (layout.row_height + 1 + hud.overlay_cap(text)) / 2;
        const UiLabel plain{.size = text, .weight = UiWeight::body};
        const UiLabel clock{.size = text, .tabular = true};
        hud.overlay_number(left, baseline, row.place_number, clock, row.score.you ? colors.accent : colors.faint);
        draw_player(hud, layout, columns, row, baseline, frame.now, colors);
        const bool yours = row.score.you && !frame.local_style.empty();
        if (columns.has_style)
            hud.overlay_label(
                    left + columns.style,
                    baseline,
                    score_style_label(yours ? frame.local_style : std::string_view(row.score.style)),
                    plain,
                    colors.dim
            );
        draw_time(hud, frame, left + columns.time, baseline, row, clock, colors);
        hud.overlay_number(left + columns.best, baseline, row.best_number, clock, colors.accent);
        HudLabel<16> ping;
        if (row.score.ping)
            ping.append_number(*row.score.ping);
        else
            ping.assign("\u2014");
        UiLabel right = plain;
        right.align = UiAlign::right;
        hud.overlay_label(left + columns.ping_end, baseline, ping.view(), right, colors.dim);
    }

    // A finish sweeps across its row and fades.
    template <class Hud>
    static void draw_light(Hud &hud, const UiRect &box, const Row &row, const BoardColors &colors) {
        using namespace board_look;
        if (row.lit >= light_seconds) return;
        constexpr float strongest = .3f, weakest = .1f, hold = .35f;
        const float sweep = hud.motion().reduced ? 1 : ui_curves::ease_out.at(row.lit / light_sweep_seconds);
        const float gone = std::clamp((row.lit - hold) / (light_seconds - hold), 0.f, 1.f);
        const float strength = (1 - gone) * (1 - gone);
        const UiColor near = faded(colors.gain, strongest * strength), far = faded(colors.gain, weakest * strength);
        hud.overlay_gradient({box.x, box.y, box.width * sweep, box.height}, {near, far, far, near});
        hud.overlay_shape({{box.x, box.y, 3, box.height}, faded(colors.gain, strength), 1.5f});
    }

    template <class Hud>
    static void draw_time(
            Hud &hud,
            const Frame &frame,
            float x,
            float baseline,
            const Row &row,
            const UiLabel &clock,
            const BoardColors &colors
    ) {
        HudLabel<48> time;
        const UiColor color = time_cell(time, row.score, frame, colors);
        const float pop = row.time_pop.value();
        if (pop == 0) {
            hud.overlay_label(x, baseline, time.view(), clock, color);
            return;
        }
        constexpr float grown = .22f;
        hud.overlay_push({.pivot_x = x, .pivot_y = baseline - clock.size * .35f, .scale = 1 + grown * pop});
        hud.overlay_label(x, baseline, time.view(), clock, color);
        hud.overlay_pop();
    }

    // The time cell: its text and the website's colour for the row's state (net.css .sb-time).
    static UiColor time_cell(HudLabel<48> &time, const ScoreRow &row, const Frame &frame, const BoardColors &colors) {
        if (row.you && frame.local) {
            if (frame.local->status) {
                format_hud_time(time, frame.local->seconds);
                return frame.local->status == 2 ? colors.gain : board_look::white;
            }
            time.assign(row.afk ? "AFK" : frame.local->in_start ? "start zone" : "\u2014");
            return colors.faint;
        }
        if (row.host_running) {
            format_hud_time(time, row.seconds + std::max(0., (frame.epoch_ms - row.running_at_ms) / 1000));
            return board_look::white;
        }
        if (row.timer == 2 || row.timer == 3) {
            format_hud_time(time, row.seconds + (row.timer == 2 ? std::max(0., frame.now - row.sampled_at) : 0));
            return row.timer == 3 ? colors.gain : board_look::white;
        }
        if (row.afk)
            time.assign("AFK");
        else if (row.timer == 1)
            time.assign("start zone");
        else if (!row.status.empty())
            time.assign(row.status);
        else
            time.assign("\u2014");
        return row.status == "practice" ? colors.practice : colors.faint;
    }

    template <class Hud>
    static void draw_player(
            Hud &hud,
            const BoardLayout &layout,
            const BoardColumns &columns,
            Row &row,
            float baseline,
            double now,
            const BoardColors &colors
    ) {
        const auto &score = row.score;
        const float left = layout.inner_left();
        const float side = std::min(23.f, layout.row_height - 6),
                    middle = layout.rows_top() + (layout.row_height + 1) / 2;
        float x = left + columns.player;
        draw_picture(hud, {x, middle - side / 2, side, side}, row);
        x += side + 9;
        const float mark = layout.size(17), flag_width = mark * 22 / 18;
        const float marks = float(name_badge_count(score.look)) * mark;
        const UiLabel rank{.size = layout.size(11), .weight = UiWeight::display};
        const UiLabel host{.size = layout.size(12.5f)};
        constexpr float tag_padding = 5, gap = 6, host_gap = 7;
        const float rank_width = score.rank.empty() ? 0 : hud.overlay_label_width(score.rank, rank) + 2 * tag_padding;
        const float host_width = score.host ? hud.overlay_label_width("host", host) + host_gap : 0;
        const float flag = score.country.empty() ? 0 : flag_width + gap;
        const float name_size = layout.size(14);
        const float room = left + columns.player_end - x - flag - marks - 3 - host_width;
        fit_name(hud, row, name_size, room, rank_width > 0 ? rank_width + gap : 0);
        if (rank_width > 0 && row.shows_rank) {
            constexpr float tag_radius = 3.5f, tag_edge = .5f;
            const float tag_height = layout.size(17);
            hud.overlay_shape(
                    {{x, middle - tag_height / 2, rank_width, tag_height},
                     board_look::tag_fill,
                     tag_radius,
                     1,
                     faded(score.rank_color, tag_edge)}
            );
            hud.overlay_label(
                    x + tag_padding, middle + hud.overlay_cap(rank.size) / 2, score.rank, rank, score.rank_color
            );
            x += rank_width + gap;
        }
        if (flag > 0) {
            hud.overlay_flag(x, middle - mark / 2, score.country, mark);
            x += flag;
        }
        draw_name(hud, x, baseline, row, name_size, now);
        x += row.name_width + 3;
        hud.overlay_badges(x, middle - mark / 2, score.look, now, mark);
        if (score.host) hud.overlay_label(x + marks + host_gap - 3, baseline, "host", host, colors.accent);
    }

    template <class Hud>
    static void draw_name(Hud &hud, float x, float baseline, const Row &row, float size, double now) {
        const std::string_view name = std::string_view(row.score.name).substr(0, row.name_bytes);
        const float top = baseline - hud.overlay_baseline(size);
        hud.overlay_bare_name(x, top, name, size, row.score.look, now);
        if (row.name_bytes == row.score.name.size()) return;
        const float width = hud.overlay_name_width(name, size, row.score.look);
        hud.overlay_label(x + width, baseline, "\u2026", {.size = size}, row.score.look.color);
    }

    // The whole name goes before the rank tag; only a name wider than the column by itself is cut.
    template <class Hud>
    static void fit_name(Hud &hud, Row &row, float size, float room, float rank) {
        if (row.measured_width == room && row.measured_size == size) return;
        row.measured_width = room;
        row.measured_size = size;
        const std::string_view name = row.score.name;
        const auto width = [&](size_t bytes) {
            return hud.overlay_name_width(name.substr(0, bytes), size, row.score.look);
        };
        row.name_bytes = name.size();
        row.name_width = width(name.size());
        row.shows_rank = row.name_width + rank <= room;
        if (row.name_width <= room) return;
        const float dots = hud.overlay_label_width("\u2026", {.size = size});
        while (row.name_bytes > 0 && row.name_width + dots > room) {
            row.name_bytes = utf8_prefix(name, row.name_bytes - 1).size();
            row.name_width = width(row.name_bytes);
        }
        row.name_width += dots;
    }

    // Their picture, faded in over the bunny that stands in until it is there.
    template <class Hud>
    static void draw_picture(Hud &hud, const UiRect &box, Row &row) {
        constexpr float fade_seconds = .22f;
        const float progress = row.picture.progress();
        if (progress < 1) draw_stand_in(hud, box, slot_color(row.score.slot));
        const uint64_t avatar = row.score.avatar || !row.score.you ? row.score.avatar : hud.own_avatar();
        if (hud.overlay_picture(box, avatar, progress)) row.picture.set(true);
        row.picture.step(hud.frame_seconds(), fade_seconds, fade_seconds);
    }

    template <class Hud>
    static void draw_stand_in(Hud &hud, const UiRect &box, const UiColor &color) {
        const float unit = box.width / 24;
        const auto part = [&](float x, float y, float width, float height, float radius) {
            hud.overlay_shape(
                    {{box.x + x * unit, box.y + y * unit, width * unit, height * unit}, color, radius * unit}
            );
        };
        hud.overlay_shape({box, {.16f, .17f, .2f, 1}, box.width / 2});
        part(7, 4, 4, 10, 2);
        part(13, 4, 4, 10, 2);
        part(6, 10, 12, 9.5f, 4.5f);
    }

    template <class Hud>
    static void draw_foot(
            Hud &hud, const HudScoreboard &board, const BoardLayout &layout, const BoardColors &colors, float bottom
    ) {
        constexpr float hint_up = 14;
        const float left = layout.inner_left(), hint = bottom - hint_up;
        if (layout.spectators) draw_spectators(hud, board, layout, hint - board_look::spectator_line, colors);
        HudLabel<160> text;
        if (!layout.whole()) {
            HudLabel<48> range;
            const size_t shown = layout.rows * layout.tables;
            range.format("%zu to %zu of %zu", layout.first + 1, layout.first + shown, layout.players);
            UiLabel right = hint_label;
            right.align = UiAlign::right;
            hud.overlay_label(layout.inner_right(), hint, range.view(), right, colors.dim);
        }
        if (board.head.spectating) {
            text.assign("Mouse 1 and 2 switch players. Space changes the camera. R respawns you.");
        } else {
            // The website's footer names the chat key (net/hud.ts Scoreboard).
            const std::string_view key = board.head.chat_key;
            text.assign(key.empty() ? std::string_view("Bind a key") : key);
            text.append(" to chat, N to spectate. Type rtv, nominate or timeleft. Esc has the server menu.");
        }
        hud.overlay_label(left, hint, text.view(), hint_label, colors.faint);
    }

    // "Spectating  Glowy → NativeBun, …" under the table, as many as fit on its line.
    template <class Hud>
    static void draw_spectators(
            Hud &hud, const HudScoreboard &board, const BoardLayout &layout, float baseline, const BoardColors &colors
    ) {
        constexpr UiLabel label{.size = 12.5f, .weight = UiWeight::body};
        constexpr float more_room = 80;
        float x = layout.inner_left();
        x += hud.overlay_label(x, baseline, "Spectating: ", label, colors.dim);
        size_t left = layout.spectators;
        for (size_t i = 0; i < board.count; ++i) {
            const auto &row = board.rows[i];
            if (!row.spectator) continue;
            HudLabel<160> name;
            name.assign(row.name);
            // The status reads "SPEC → name": keep what follows "SPEC".
            const std::string_view status = row.status;
            if (status.starts_with("SPEC")) name.append(status.substr(4));
            if (left > 1) name.append(", ");
            const float end = layout.inner_right() - (left > 1 ? more_room : 0);
            if (x + hud.overlay_label_width(name.view(), label) > end) break;
            x += hud.overlay_label(x, baseline, name.view(), label, colors.text);
            --left;
        }
        if (!left) return;
        HudLabel<32> rest;
        rest.format(left == layout.spectators ? "%zu" : "and %zu more", left);
        hud.overlay_label(x, baseline, rest.view(), label, colors.dim);
    }
};

// The board as it stands, without its motion: pictures and tests.
template <class Hud>
void draw_scoreboard(
        Hud &hud,
        int width,
        int height,
        float percent,
        const HudScoreboard &board,
        double now,
        double epoch_ms,
        const ScoreLocal *local = nullptr,
        std::string_view local_style = ""
) {
    ScoreboardView view;
    view.show_still(hud, {width, height, percent, true, now, epoch_ms, local, local_style}, board);
}
}  // namespace native
