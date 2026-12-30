#pragma once
#include "hud_geometry.hpp"
#include "panel_look.hpp"
#include "ui_moves.hpp"
#include <algorithm>
#include <array>
#include <optional>
#include <string_view>

// The bands across the top of the screen, fading out at both ends: one for what the room is doing (a map change, a
// race's countdown; web net/hud.ts Banner), and a smaller one for a record somebody just set (web notify banner()).
namespace native {

struct BandContent {
    HudLabel<192> title;
    HudLabel<192> sub;
};

enum class RecordKind { world, server };

class BandView {
public:
    struct Frame {
        int width = 0;
        int height = 0;
        float percent = 100;
        double now = 0;
        // The bottom edges of a race's standings and of the end card while they are up, or 0.
        float result = 0;
        float card = 0;
    };

    // A record in the room. It waits while the room's own band is up.
    void announce(RecordKind kind, std::string_view title, std::string_view sub) {
        if (record_ && record_->content.sub.view() == sub) return;
        waiting_ = Record{.kind = kind};
        waiting_->content.title.assign(title);
        waiting_->content.sub.assign(sub);
    }

    bool record_up() const { return record_.has_value(); }

    void clear() {
        waiting_.reset();
        record_.reset();
    }

    template <class Hud>
    void draw(Hud &hud, const Frame &frame, const BandContent *room) {
        constexpr double stale_seconds = .5;
        const bool stale = frame.now - last_drawn_ > stale_seconds || frame.now < last_drawn_;
        last_drawn_ = frame.now;
        take(room, stale);
        if (!room_ && !record_) return;
        const HudGeometry geometry(frame.width, frame.height, frame.percent);
        const PanelColors colors = panel_colors(hud);
        hud.overlay_begin(frame.width, frame.height, frame.percent);
        if (room_) draw_room(hud, geometry, colors);
        if (record_) draw_record(hud, geometry, frame, colors);
        hud.overlay_end(frame.width, frame.height);
        step(hud.frame_seconds());
    }

    // The bands as they stand once they have arrived.
    template <class Hud>
    void show_still(Hud &hud, const Frame &frame, const BandContent *room) {
        last_drawn_ = frame.now;
        take(room, true);
        if (record_) record_->age = settled_seconds;
        draw(hud, frame, room);
    }

private:
    static constexpr float room_in_seconds = .3f, room_out_seconds = .22f;
    static constexpr float record_in_seconds = .32f, record_out_seconds = .2f, record_seconds = 6;
    static constexpr float settled_seconds = 1;
    static constexpr UiColor room_fill = {.047f, .047f, .059f, .78f};
    static constexpr UiColor record_fill = {.047f, .055f, .075f, .9f};

    struct Room {
        BandContent content = {};
        float age = 0;
        // Since it was taken away; below 0 while it is wanted.
        float gone = -1;
    };

    struct Record {
        BandContent content = {};
        RecordKind kind = RecordKind::world;
        float age = 0;
    };

    std::optional<Room> room_;
    std::optional<Record> record_;
    std::optional<Record> waiting_;
    double last_drawn_ = -1e9;

    void take(const BandContent *room, bool stale) {
        if (room) {
            if (!room_ || room_->gone >= 0) room_ = Room{};
            room_->content = *room;
            if (stale) room_->age = settled_seconds;
        } else if (room_) {
            if (room_->gone < 0) room_->gone = 0;
            if (stale) room_.reset();
        }
        if (waiting_ && !room_) {
            record_ = waiting_;
            waiting_.reset();
        }
    }

    void step(float seconds) {
        if (room_) {
            room_->age += seconds;
            if (room_->gone >= 0) room_->gone += seconds;
            if (room_->gone > room_out_seconds) room_.reset();
        }
        if (record_) {
            record_->age += seconds;
            if (record_->age > record_seconds + record_out_seconds) record_.reset();
        }
    }

    static UiPose about(UiPose pose, const UiRect &box) {
        pose.pivot_x = box.x + box.width / 2;
        pose.pivot_y = box.y + box.height / 2;
        return pose;
    }

    template <class Hud>
    void draw_room(Hud &hud, const HudGeometry &geometry, const PanelColors &colors) const {
        constexpr float top_share = .09f, least_width = 400, side = 78, comes_from = -14, apex = 6, leaves_to = 10;
        constexpr float title_base = 31, line_top = 40, line_width = 50, line_height = 2.5f, sub_base = 63;
        constexpr float tall = 76, short_height = 52, ends = .22f;
        constexpr UiLabel title{.size = 22.5f, .weight = UiWeight::display, .align = UiAlign::center, .shadow = .6f};
        constexpr UiLabel sub{.size = 15, .weight = UiWeight::strong, .align = UiAlign::center, .shadow = .6f};
        const auto &content = room_->content;
        const float words = std::max(
                hud.overlay_label_width(content.title.view(), title), hud.overlay_label_width(content.sub.view(), sub)
        );
        const float width = std::max(least_width, words + 2 * side);
        const UiRect box{
                std::round((geometry.width - width) / 2),
                std::round(geometry.height * top_share),
                width,
                content.sub.empty() ? short_height : tall
        };
        hud.overlay_push(about(room_pose(hud.motion().reduced, comes_from, apex, leaves_to), box));
        const float middle = geometry.width / 2;
        hud.overlay_band(box, room_fill, width * ends);
        hud.overlay_label(middle, box.y + title_base, content.title.view(), title, colors.accent);
        hud.overlay_shape({{middle - line_width / 2, box.y + line_top, line_width, line_height}, colors.accent});
        if (!content.sub.empty()) hud.overlay_label(middle, box.y + sub_base, content.sub.view(), sub, colors.dim);
        hud.overlay_pop();
    }

    UiPose room_pose(bool calm, float comes_from, float apex, float leaves_to) const {
        const float out = room_->gone >= 0 ? room_->gone / room_out_seconds : 0;
        if (calm) return {.opacity = room_->gone >= 0 ? 1 - std::min(1.f, out) : std::min(1.f, room_->age / .12f)};
        if (room_->gone >= 0) return ui_moves::hop_off(out, leaves_to);
        return ui_moves::hop_in(room_->age / room_in_seconds, comes_from, apex);
    }

    static float record_top(const Frame &frame, float height) {
        constexpr float top_share = .08f, under_result = 12, over_card = 6;
        if (frame.result > 0) return std::max(height * top_share, frame.result + under_result);
        return frame.card > 0 ? over_card : height * top_share;
    }

    template <class Hud>
    void draw_record(Hud &hud, const HudGeometry &geometry, const Frame &frame, const PanelColors &colors) const {
        constexpr float side = 54, height = 51, title_base = 20, sub_base = 39, ends = .24f, line_inset = .08f;
        constexpr float comes_from = -16, apex = 5, leaves_to = -10, stamp_after = .06f, sub_after = .17f;
        constexpr UiColor world{1, .831f, .369f, 1}, server{1, .616f, .18f, 1};
        constexpr UiLabel title{.size = 17, .weight = UiWeight::display, .align = UiAlign::center, .shadow = .5f};
        constexpr UiLabel sub{
                .size = 13.6f, .weight = UiWeight::strong, .tabular = true, .align = UiAlign::center, .shadow = .5f
        };
        const auto &content = record_->content;
        const UiColor &tone = record_->kind == RecordKind::world ? world : server;
        const float words = std::max(
                hud.overlay_label_width(content.title.view(), title), hud.overlay_label_width(content.sub.view(), sub)
        );
        const float width = words + 2 * side, middle = geometry.width / 2;
        const UiRect box{
                std::round((geometry.width - width) / 2), std::round(record_top(frame, geometry.height)), width, height
        };
        const bool calm = hud.motion().reduced;
        hud.overlay_push(about(record_pose(calm, comes_from, apex, leaves_to), box));
        hud.overlay_band(box, record_fill, width * ends);
        const float inset = width * line_inset, line = hud.overlay_pixel();
        for (const float y : {box.y, box.bottom() - line})
            hud.overlay_band({box.x + inset, y, width - 2 * inset, line}, faded(tone, .7f), width / 2 - inset);
        hud.overlay_push(title_pose(calm, record_->age - stamp_after, middle, box.y + title_base - title.size / 3));
        hud.overlay_label(middle, box.y + title_base, content.title.view(), title, tone);
        hud.overlay_pop();
        hud.overlay_push(sub_pose(calm, record_->age - sub_after));
        hud.overlay_label(middle, box.y + sub_base, content.sub.view(), sub, colors.dim);
        hud.overlay_pop();
        hud.overlay_pop();
    }

    UiPose record_pose(bool calm, float comes_from, float apex, float leaves_to) const {
        const float out = (record_->age - record_seconds) / record_out_seconds;
        if (calm) return {.opacity = out > 0 ? 1 - std::min(1.f, out) : std::min(1.f, record_->age / .12f)};
        if (out > 0) return ui_moves::hop_off(out, leaves_to);
        return ui_moves::hop_in(record_->age / record_in_seconds, comes_from, apex);
    }

    // The title stamps down from above its size.
    static UiPose title_pose(bool calm, float age, float middle, float height) {
        constexpr float from = 1.4f, seconds = .42f;
        if (calm) return {};
        const float time = std::max(0.f, age) / seconds;
        return {.pivot_x = middle,
                .pivot_y = height,
                .scale = from + (1 - from) * ui_curves::land.at(time),
                .opacity = std::min(1.f, time * 3)};
    }

    static UiPose sub_pose(bool calm, float age) {
        constexpr float from = -5, seconds = .26f;
        if (calm) return {};
        const float time = ui_curves::ease_out.at(std::max(0.f, age) / seconds);
        return {.y = from * (1 - time), .opacity = time};
    }
};

}  // namespace native
