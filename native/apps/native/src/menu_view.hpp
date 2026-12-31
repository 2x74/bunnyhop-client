#pragma once
#include "menu_content.hpp"
#include "panel_look.hpp"
#include "ui_motion.hpp"
#include "ui_number.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <optional>

// The numbered menus on screen: the website's panel at the left edge (net/net.css #mp-menu). It springs in under the
// key that opens it, a new page slides over the last one, and the row you press lights up, also while the panel is
// already leaving.
namespace native {

namespace menu_look {
constexpr UiColor panel = {.039f, .047f, .063f, .8f};
constexpr UiColor edge = {1, 1, 1, .1f};
constexpr UiShadow shadow = {.inset = 8, .drop = 8, .blur = 14, .color = {0, 0, 0, .35f}};
constexpr UiColor hover = {1, 1, 1, .07f};
constexpr UiColor press = {1, 1, 1, .2f};
constexpr UiColor share = {1, 1, 1, .08f};
constexpr UiColor track = {.2f, .2f, .235f, 1};
constexpr UiColor switch_off = {.078f, .078f, .094f, 1};
constexpr UiColor white = {1, 1, 1, 1};
constexpr float chosen_wash = .18f;
constexpr float off_alpha = .4f;
constexpr float radius = 7;
constexpr float accent_width = 3;

constexpr float open_seconds = .08f;
constexpr float close_seconds = .1f;
constexpr float first_opacity = .6f;
constexpr float slide = 22;
constexpr float change_seconds = .2f;
constexpr float change_slide = 16;
constexpr float change_stagger_seconds = .007f;
constexpr float change_fade_seconds = .07f;
// A new page can be read from its first frame.
constexpr float change_first_opacity = .4f;
constexpr float press_seconds = .24f;
constexpr double stale_seconds = .3;
}  // namespace menu_look

class MenuView {
public:
    struct Frame {
        int width = 0;
        int height = 0;
        float percent = 100;
        double now = 0;
        // The cursor in HUD units while a chat line holds it out.
        std::optional<std::array<float, 2>> pointer;
    };

    bool visible() const { return presence_.shown() || !presence_.idle(); }

    // To write the open menu into, so a frame needs no memory of its own for it.
    MenuContent &draft() { return draft_; }

    // The menu that is open now, or nothing. A closed one leaves with its last contents.
    template <class Hud>
    void draw(Hud &hud, const Frame &frame, const MenuContent *content) {
        const auto &motion = hud.motion();
        if (frame.now - last_drawn_ > menu_look::stale_seconds || frame.now < last_drawn_) presence_.jump(false);
        last_drawn_ = frame.now;
        if (content)
            take(*content, HudGeometry(frame.width, frame.height, frame.percent), motion);
        else
            presence_.set(false);
        if (!visible()) return;
        move(hud.frame_seconds(), frame, motion);
        if (!visible()) return;
        paint(hud, frame);
    }

    // The menu as it stands once everything has arrived.
    template <class Hud>
    void show_still(Hud &hud, const Frame &frame, const MenuContent &content) {
        presence_.jump(false);
        last_drawn_ = frame.now;
        take(content, HudGeometry(frame.width, frame.height, frame.percent), {.reduced = true});
        presence_.jump(true);
        changed_ = menu_look::change_seconds * 2;
        move(0, frame, {.reduced = true});
        paint(hud, frame);
    }

    // A digit went down while this menu was up.
    void press(unsigned digit) {
        if (!presence_.shown()) return;
        for (size_t i = 0; i < layout_.rows.count; ++i)
            if (layout_.rows.rows[i].digit == digit && !off(i)) rows_[i].pressed = 0;
    }

private:
    struct Row {
        UiMotion share{0};
        UiMotion chosen{0};
        UiMotion on{0};
        UiRollingNumber votes;
        unsigned vote_count = 0;
        FittedLine label;
        // Seconds since its digit went down.
        float pressed = menu_look::press_seconds;
    };

    MenuContent draft_;
    MenuContent shown_;
    MenuLayout layout_;
    UiFade presence_;
    UiMotion arrived_{0};
    UiMotion top_;
    UiMotion height_;
    UiMotion bar_;
    UiMotion hover_top_;
    UiFade hover_;
    std::array<Row, MenuRows{}.rows.size()> rows_{};
    FittedLine title_;
    // Seconds since the rows changed over, and the side the new ones come from.
    float changed_ = 1;
    float side_ = 1;
    double last_drawn_ = -1e9;

    bool off(size_t row) const { return row < shown_.count && shown_.items[row].ink == MenuItem::Ink::off; }

    void take(const MenuContent &content, const HudGeometry &geometry, const UiMotionPreference &motion) {
        const bool opens = !visible();
        const bool changes = opens || content.kind != shown_.kind || content.step != shown_.step;
        if (changes) {
            side_ = opens || (content.kind == shown_.kind && content.step < shown_.step) ? -1.f : 1.f;
            changed_ = 0;
            for (auto &row : rows_)
                row.pressed = menu_look::press_seconds;
        }
        if (opens) arrived_.jump(motion.reduced ? 1.f : 0.f);
        presence_.set(true);
        shown_ = content;
        layout_ = menu_layout(geometry, content);
        motion.aim(arrived_, 1, ui_springs::pop);
        const auto follow = [&](UiMotion &value, float target, const UiSpring &spring, bool jumps) {
            if (jumps)
                value.jump(target);
            else
                motion.aim(value, target, spring);
        };
        follow(top_, layout_.rows.top, ui_springs::glide, opens);
        follow(height_, layout_.rows.height, ui_springs::glide, opens);
        follow(bar_, content.bar.value_or(0), ui_springs::open, changes);
        for (size_t i = 0; i < content.count; ++i) {
            const auto &item = content.items[i];
            auto &row = rows_[i];
            follow(row.share, item.share, ui_springs::glide, changes);
            follow(row.chosen, item.chosen ? 1.f : 0.f, ui_springs::open, changes);
            follow(row.on, item.on.value_or(false) ? 1.f : 0.f, ui_springs::pop, changes);
            show_votes(row, item, changes, motion);
        }
    }

    static void show_votes(Row &row, const MenuItem &item, bool changes, const UiMotionPreference &motion) {
        if (!item.votes) return;
        if (!changes && *item.votes == row.vote_count) return;
        HudLabel<UiRollingNumber::longest> text;
        text.append_number(*item.votes);
        if (changes)
            row.votes.jump(text.view());
        else
            row.votes.show(text.view(), *item.votes > row.vote_count, motion);
        row.vote_count = *item.votes;
    }

    void move(float seconds, const Frame &frame, const UiMotionPreference &motion) {
        presence_.step(seconds, menu_look::open_seconds, menu_look::close_seconds);
        changed_ += seconds;
        for (UiMotion *value : {&arrived_, &top_, &height_, &bar_})
            value->step(seconds);
        for (auto &row : rows_) {
            row.share.step(seconds);
            row.chosen.step(seconds);
            row.on.step(seconds);
            row.votes.step(seconds);
            row.pressed = std::min(row.pressed + seconds, menu_look::press_seconds);
        }
        follow_pointer(seconds, frame, motion);
    }

    // The light under the cursor glides from row to row.
    void follow_pointer(float seconds, const Frame &frame, const UiMotionPreference &motion) {
        constexpr float fade_seconds = .08f;
        const MenuRow *under = nullptr;
        const auto digit = frame.pointer ? layout_.rows.digit_at((*frame.pointer)[0], (*frame.pointer)[1])
                                         : std::optional<unsigned>();
        for (size_t i = 0; digit && i < layout_.rows.count; ++i)
            if (layout_.rows.rows[i].digit == *digit && !off(i)) under = &layout_.rows.rows[i];
        if (under && hover_.progress() == 0)
            hover_top_.jump(under->top);
        else if (under)
            motion.aim(hover_top_, under->top, ui_springs::open);
        hover_.set(under != nullptr);
        hover_.step(seconds, fade_seconds, fade_seconds);
        hover_top_.step(seconds);
    }

    static constexpr UiLabel title_label{.size = 15, .weight = UiWeight::display};
    static constexpr UiLabel key_label{.size = 14, .weight = UiWeight::display};
    static constexpr UiLabel row_label{.size = 14};
    static constexpr UiLabel detail_label{
            .size = 12.6f, .weight = UiWeight::strong, .tabular = true, .align = UiAlign::right
    };
    static constexpr UiLabel votes_label{.size = 14, .weight = UiWeight::display, .tabular = true};
    static constexpr UiLabel line_label{.size = 12.2f, .weight = UiWeight::body};

    template <class Hud>
    void paint(Hud &hud, const Frame &frame) {
        using namespace menu_look;
        hud.overlay_begin(frame.width, frame.height, frame.percent);
        const PanelColors colors = panel_colors(hud);
        const UiRect box{layout_.rows.left, top_.value(), layout_.rows.width, height_.value()};
        const float opacity =
                presence_.shown() ? first_opacity + (1 - first_opacity) * presence_.progress() : presence_.progress();
        const float leaves = presence_.shown() || hud.motion().reduced ? 0 : (1 - presence_.progress()) * slide / 2;
        hud.overlay_push({.x = -slide * (1 - arrived_.value()) - leaves, .opacity = opacity});
        hud.overlay_shadow(box, radius, menu_look::shadow);
        hud.overlay_shape({box, menu_look::panel, radius, 1, edge});
        hud.overlay_clip({box.x, box.y, accent_width, box.height});
        hud.overlay_shape({box, colors.accent, radius});
        hud.overlay_unclip();
        hud.overlay_clip({box.x + accent_width, box.y, box.width - accent_width - 1, box.height});
        // Rows stand still under the panel's edges while its height follows.
        hud.overlay_push({.y = box.y - layout_.rows.top});
        paint_lights(hud, colors);
        paint_title(hud, colors);
        for (size_t i = 0; i < layout_.rows.count; ++i)
            paint_row(hud, i, colors);
        paint_lines(hud, colors);
        hud.overlay_pop();
        hud.overlay_unclip();
        hud.overlay_pop();
        hud.overlay_end(frame.width, frame.height);
    }

    // The place of line `order` while the rows change over; the pose has to be popped.
    template <class Hud>
    void push_change(Hud &hud, size_t order) const {
        using namespace menu_look;
        const float progress = (changed_ - float(order) * change_stagger_seconds) / change_seconds;
        const float eased = hud.motion().reduced ? 1 : ui_curves::ease_out.at(progress);
        const float shown = change_first_opacity + (1 - change_first_opacity) * changed_ / change_fade_seconds;
        hud.overlay_push({.x = side_ * change_slide * (1 - eased), .opacity = std::min(1.f, shown)});
    }

    UiRect row_box(size_t row) const {
        constexpr float beside = 8;
        const auto &place = layout_.rows.rows[row];
        return {layout_.rows.left + beside, place.top + 1, layout_.rows.width - 2 * beside, place.height - 2};
    }

    // What lies behind the rows: votes, your pick, the cursor and the digit just pressed.
    template <class Hud>
    void paint_lights(Hud &hud, const PanelColors &colors) const {
        using namespace menu_look;
        constexpr float corner = 4;
        if (hover_.progress() > 0 && layout_.rows.count) {
            UiRect box = row_box(0);
            box.y = hover_top_.value() + 1;
            hud.overlay_shape({box, faded(menu_look::hover, hover_.progress()), corner});
        }
        for (size_t i = 0; i < layout_.rows.count; ++i) {
            const auto &row = rows_[i];
            const UiRect box = row_box(i);
            if (i < shown_.count) {
                const float share = std::clamp(row.share.value(), 0.f, 1.f), chosen = row.chosen.value();
                if (share > 0)
                    hud.overlay_shape({{box.x, box.y, box.width * share, box.height}, menu_look::share, corner});
                if (chosen > 0) hud.overlay_shape({box, faded(colors.accent, chosen_wash * chosen), corner});
            }
            const float left = 1 - row.pressed / press_seconds;
            if (left > 0) hud.overlay_shape({box, faded(menu_look::press, left * left), corner});
        }
    }

    template <class Hud>
    void paint_title(Hud &hud, const PanelColors &colors) {
        using namespace menu_look;
        push_change(hud, 0);
        const float x = layout_.rows.left + padding, room = layout_.rows.width - 2 * padding;
        const auto title = title_.fit(hud, shown_.title.view(), title_label, room);
        const float baseline = layout_.title_middle + hud.overlay_cap(title_label.size) / 2;
        hud.overlay_label(x, baseline, title, title_label, colors.accent);
        if (shown_.bar) paint_bar(hud, colors);
        hud.overlay_pop();
    }

    template <class Hud>
    void paint_bar(Hud &hud, const PanelColors &colors) const {
        constexpr float thickness = 4, thumb_width = 9, thumb_height = 16;
        const UiRect &track = layout_.bar;
        const float at = track.width * std::clamp(bar_.value(), 0.f, 1.f), top = track.y - thickness / 2;
        hud.overlay_shape({{track.x, top, track.width, thickness}, menu_look::track, thickness / 2});
        hud.overlay_shape({{track.x, top, at, thickness}, colors.accent, thickness / 2});
        hud.overlay_shape(
                {{track.x + at - thumb_width / 2, track.y - thumb_height / 2, thumb_width, thumb_height},
                 colors.text,
                 3}
        );
        const float baseline = track.y + hud.overlay_cap(detail_label.size) / 2;
        const float right = layout_.rows.left + layout_.rows.width - menu_look::padding;
        hud.overlay_label(right, baseline, shown_.bar_label.view(), detail_label, menu_look::white);
    }

    template <class Hud>
    void paint_row(Hud &hud, size_t index, const PanelColors &colors) {
        using namespace menu_look;
        constexpr float key_width = 24, before_detail = 10;
        push_change(hud, index + 1);
        const auto &place = layout_.rows.rows[index];
        const float left = layout_.rows.left + padding, right = layout_.rows.left + layout_.rows.width - padding;
        const float middle = place.top + place.height / 2;
        const float baseline = middle + hud.overlay_cap(row_label.size) / 2;
        const bool exits = index >= shown_.count;
        const float alpha = off(index) ? off_alpha : 1;
        const std::array<char, 2> key{char('0' + place.digit % 10), '.'};
        hud.overlay_label(left, baseline, {key.data(), key.size()}, key_label, faded(colors.accent, alpha));
        float end = right;
        if (!exits) end = paint_row_end(hud, index, right, middle, baseline, colors);
        const auto label = exits ? shown_.exit.view() : shown_.items[index].label.view();
        const auto text = rows_[index].label.fit(hud, label, row_label, end - before_detail - left - key_width);
        hud.overlay_label(left + key_width, baseline, text, row_label, faded(ink(index, colors), alpha));
        hud.overlay_pop();
    }

    UiColor ink(size_t index, const PanelColors &colors) const {
        if (index >= shown_.count) return colors.dim;
        switch (shown_.items[index].ink) {
            case MenuItem::Ink::quiet:
                return colors.dim;
            case MenuItem::Ink::marked:
                return colors.accent;
            default:
                return colors.text;
        }
    }

    // What stands at the row's end; returns where it begins.
    template <class Hud>
    float
    paint_row_end(Hud &hud, size_t index, float right, float middle, float baseline, const PanelColors &colors) const {
        const auto &item = shown_.items[index];
        const float alpha = off(index) ? menu_look::off_alpha : 1;
        if (item.on) {
            const UiRect box{right - 32, middle - 9, 32, 18};
            paint_switch(hud, box, rows_[index].on.value(), colors);
            return box.x;
        }
        float end = right;
        if (item.votes) {
            constexpr float votes_width = 22;
            const float width = hud.overlay_label_width(rows_[index].votes.value(), votes_label);
            hud.overlay_number(end - width, baseline, rows_[index].votes, votes_label, colors.text);
            end -= votes_width;
        }
        if (item.detail.empty()) return end;
        const float lower = baseline - (hud.overlay_cap(row_label.size) - hud.overlay_cap(detail_label.size)) / 2;
        return end
               - hud.overlay_label(
                       end, item.votes ? baseline : lower, item.detail.view(), detail_label, faded(colors.dim, alpha)
               );
    }

    template <class Hud>
    static void paint_switch(Hud &hud, const UiRect &box, float on, const PanelColors &colors) {
        constexpr float inset = 2.4f, knob_width = 14, corner = 5, knob_corner = 3;
        const float lit = std::clamp(on, 0.f, 1.f);
        hud.overlay_shape({box, menu_look::switch_off, corner, 1, menu_look::track});
        hud.overlay_shape({box, faded(colors.accent, lit), corner});
        UiColor knob = colors.faint;
        for (size_t i = 0; i < 3; ++i)
            knob[i] += (1 - knob[i]) * lit;
        const float travel = box.width - knob_width - 2 * inset;
        hud.overlay_shape(
                {{box.x + inset + travel * on, box.y + inset, knob_width, box.height - 2 * inset}, knob, knob_corner}
        );
    }

    template <class Hud>
    void paint_lines(Hud &hud, const PanelColors &colors) const {
        const float x = layout_.rows.left + menu_look::padding;
        const float down = hud.overlay_cap(line_label.size) / 2;
        push_change(hud, shown_.count);
        if (!shown_.hint.empty())
            hud.overlay_label(x, layout_.hint_middle + down, shown_.hint.view(), line_label, colors.text);
        for (size_t i = 0; i < shown_.footer_lines; ++i) {
            const float middle = layout_.footer_middle + float(i) * menu_look::line_height;
            hud.overlay_label(x, middle + down, shown_.footer[i].view(), line_label, colors.dim);
        }
        hud.overlay_pop();
    }
};

}  // namespace native
