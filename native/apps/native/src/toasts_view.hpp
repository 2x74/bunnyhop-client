#pragma once
#include "hud_geometry.hpp"
#include "panel_look.hpp"
#include "toasts.hpp"
#include "ui_list.hpp"
#include "ui_moves.hpp"
#include "ui_paragraph.hpp"
#include <algorithm>
#include <optional>

// The notices and the whisper on screen (web notify/notify.css .nt-toast, .nt-whisper): a notice hops in from above
// and the others make room for it.
namespace native {

namespace toast_look {
constexpr UiColor plate = {.078f, .078f, .094f, .9f};
constexpr float top_share = .22f;
// Above the end card while it is up.
constexpr float top_share_over_card = .042f;
constexpr float whisper_share = .3f;
constexpr float most_width = 560;
constexpr float side = 16;
constexpr float above = 8;
constexpr float line_height = 17.5f;
constexpr float title_height = 20;
constexpr float radius = 6;
constexpr float gap = 7;
constexpr float below_others = 12;
constexpr float comes_from = -14;
constexpr float apex = 4;
constexpr float leaves_to = -10;
constexpr float stamp_scale = 1.045f;
constexpr double stale_seconds = .5;
}  // namespace toast_look

class ToastsView {
public:
    struct Frame {
        int width = 0;
        int height = 0;
        float percent = 100;
        double now = 0;
        // The bottom edges of a race's result at the top of the screen and of the end card, or 0.
        float result = 0;
        float card = 0;
    };

    ToastsView() { list_.set_timing({.in = 0, .out = ui_moves::hop_off_seconds, .spring = ui_springs::pop}); }

    template <class Hud>
    void draw(Hud &hud, const Frame &frame, const Toasts &toasts) {
        const float seconds = hud.frame_seconds();
        const bool stale = frame.now - last_drawn_ > toast_look::stale_seconds || frame.now < last_drawn_;
        last_drawn_ = frame.now;
        const HudGeometry geometry(frame.width, frame.height, frame.percent);
        hud.overlay_begin(frame.width, frame.height, frame.percent);
        const bool none_up = stale || list_.items().empty();
        take(hud, frame, toasts, std::min(toast_look::most_width, geometry.width - 2 * toast_look::side));
        if (stale) list_.settle();
        const float top = notices_top(frame, geometry.height);
        const float bottom = stack_ > 0 ? top + stack_ : 0;
        const float taken = std::max({frame.result, frame.card, bottom});
        const float whisper = std::max(geometry.height * toast_look::whisper_share, under(taken));
        follow(hud, top_, top, none_up, seconds);
        follow(hud, whisper_top_, whisper, whisper_fade_.progress() == 0, seconds);
        const PanelColors colors = panel_colors(hud);
        for (auto &item : list_.items())
            draw_notice(hud, item, geometry.width / 2, colors, seconds);
        draw_whisper(hud, toasts.whisper, geometry.width / 2, frame.now, seconds);
        hud.overlay_end(frame.width, frame.height);
    }

    // The notices as they stand once they have arrived.
    template <class Hud>
    void show_still(Hud &hud, const Frame &frame, const Toasts &toasts) {
        last_drawn_ = frame.now;
        const HudGeometry geometry(frame.width, frame.height, frame.percent);
        hud.overlay_begin(frame.width, frame.height, frame.percent);
        take(hud, frame, toasts, std::min(toast_look::most_width, geometry.width - 2 * toast_look::side));
        hud.overlay_end(frame.width, frame.height);
        for (auto &item : list_.items())
            item.value.age = ui_moves::hop_seconds;
        whisper_fade_.jump(toasts.whisper.shown(frame.now));
        draw(hud, frame, toasts);
    }

private:
    static float under(float bottom) { return bottom > 0 ? bottom + toast_look::below_others : 0; }

    // Notices go above the end card, or under it when a race's result has that place.
    static float notices_top(const Frame &frame, float height) {
        if (frame.card > 0 && frame.result == 0) return height * toast_look::top_share_over_card;
        return std::max(height * toast_look::top_share, under(std::max(frame.result, frame.card)));
    }

    struct Notice {
        Toast toast;
        UiParagraph lines;
        float width = 0;
        float height = 0;
        float age = 0;
        UiMotion stamp{1};
        UiMotion count_pop{1};
    };

    UiList<Notice> list_{8};
    // How tall the notices stand together.
    float stack_ = 0;
    UiMotion top_;
    UiMotion whisper_top_;
    UiFade whisper_fade_;
    UiMotion whisper_stamp_{1};
    HudLabel<192> whisper_text_;
    double whisper_stamped_ = -1;
    double last_drawn_ = -1e9;

    static constexpr UiLabel text_label{.size = 13.6f, .weight = UiWeight::strong};
    static constexpr UiLabel title_label{.size = 14.6f, .weight = UiWeight::display};
    static constexpr UiLabel count_label{.size = 13.6f, .weight = UiWeight::display};
    static constexpr UiLabel error_label{.size = 17, .weight = UiWeight::display};
    static constexpr UiLabel whisper_label{
            .size = 15.5f, .weight = UiWeight::display, .align = UiAlign::center, .shadow = .85f
    };
    static constexpr float error_width = 14;

    template <class Hud>
    static void follow(Hud &hud, UiMotion &place, float target, bool jumps, float seconds) {
        if (jumps)
            place.jump(target);
        else
            hud.motion().aim(place, target, ui_springs::glide);
        place.step(seconds);
    }

    template <class Hud>
    void take(Hud &hud, const Frame &frame, const Toasts &toasts, float room) {
        float place = 0;
        list_.begin_frame();
        for (size_t i = toasts.count; i-- > 0;) {
            const Toast &toast = toasts.items[i];
            if (!toast.shown(frame.now)) continue;
            auto &item = list_.keep(toast.id, place, hud.motion());
            Notice &notice = item.value;
            if (item.added) {
                notice = {.toast = toast};
                lay_out(hud, notice, room);
            } else if (toast.stamped != notice.toast.stamped) {
                notice.toast = toast;
                lay_out(hud, notice, room);
                stamp(hud, notice.stamp, toast_look::stamp_scale, ui_springs::pop);
                stamp(hud, notice.count_pop, .4f, ui_springs::bouncy);
            }
            place += notice.height + toast_look::gap;
        }
        stack_ = place > 0 ? place - toast_look::gap : 0;
        list_.end_frame(hud.frame_seconds());
    }

    template <class Hud>
    static void stamp(Hud &hud, UiMotion &motion, float from, const UiSpring &spring) {
        if (hud.motion().reduced) return;
        motion.jump(from);
        motion.aim(1, spring);
    }

    static HudLabel<16> times(const Toast &toast) {
        HudLabel<16> label;
        if (toast.times < 2) return label;
        label.assign("\u00d7");
        label.append_number(toast.times);
        return label;
    }

    template <class Hud>
    static void lay_out(Hud &hud, Notice &notice, float room) {
        using namespace toast_look;
        const Toast &toast = notice.toast;
        const auto count = times(toast);
        const float before = toast.tone == ToastTone::error ? error_width : 0;
        const float after = count.empty() ? 0 : side / 2 + hud.overlay_label_width(count.view(), count_label);
        notice.lines.lay_out(hud, toast.text.view(), text_label, room - 2 * side - before - after);
        const float title = toast.title.empty() ? 0 : hud.overlay_label_width(toast.title.view(), title_label);
        notice.width = std::max(title, notice.lines.width()) + 2 * side + before + after;
        const float text_height = std::max<float>(1, float(notice.lines.count())) * line_height;
        notice.height = text_height + 2 * above + (toast.title.empty() ? 0 : title_height);
    }

    template <class Hud>
    void draw_notice(Hud &hud, UiList<Notice>::Item &item, float middle, const PanelColors &colors, float seconds) {
        using namespace toast_look;
        Notice &notice = item.value;
        const float width = std::round(notice.width / 2) * 2, top = top_.target() + item.place.target();
        const UiRect box{middle - width / 2, top, width, notice.height};
        UiPose pose = standing(hud, item);
        pose.pivot_x = middle;
        pose.pivot_y = top + notice.height / 2;
        pose.y += top_.value() - top_.target() + item.place.value() - item.place.target();
        pose.scale = notice.stamp.value();
        hud.overlay_push(pose);
        const Toast &toast = notice.toast;
        if (toast.tone == ToastTone::error) {
            // A lip in its colour along the bottom edge.
            hud.overlay_shape({box, colors.loss, radius});
            hud.overlay_shape({{box.x, box.y, box.width, box.height - 2}, opaque(plate), radius});
        } else
            hud.overlay_shape({box, plate, radius});
        draw_words(hud, notice, box, colors);
        hud.overlay_pop();
        notice.age += seconds;
        notice.stamp.step(seconds);
        notice.count_pop.step(seconds);
    }

    static UiColor opaque(UiColor color) {
        color[3] = 1;
        return color;
    }

    // How a notice stands: on its way in, at rest, or on its way out.
    template <class Hud>
    static UiPose standing(Hud &hud, const UiList<Notice>::Item &item) {
        using namespace toast_look;
        constexpr float fade_seconds = .12f, shake_after = .16f, shake_seconds = .32f;
        const Notice &notice = item.value;
        UiPose pose;
        if (hud.motion().reduced) {
            pose.opacity = item.listed ? std::min(1.f, notice.age / fade_seconds) : item.presence.progress();
            return pose;
        }
        if (!item.listed) return ui_moves::hop_off(1 - item.presence.progress(), leaves_to);
        pose = ui_moves::hop_in(notice.age / ui_moves::hop_seconds, comes_from, apex);
        if (notice.toast.tone == ToastTone::error) pose.x = ui_moves::shake((notice.age - shake_after) / shake_seconds);
        return pose;
    }

    template <class Hud>
    static void draw_words(Hud &hud, const Notice &notice, const UiRect &box, const PanelColors &colors) {
        using namespace toast_look;
        const Toast &toast = notice.toast;
        float x = box.x + side, y = box.y + above;
        const bool titled = !toast.title.empty();
        if (titled) {
            const float baseline = y + title_height / 2 + hud.overlay_cap(title_label.size) / 2 - 1;
            hud.overlay_label(x, baseline, toast.title.view(), title_label, colors.accent);
            y += title_height;
        }
        const float baseline = y + line_height / 2 + hud.overlay_cap(text_label.size) / 2;
        if (toast.tone == ToastTone::error) {
            hud.overlay_label(x - 1, baseline + 1, "!", error_label, colors.loss);
            x += error_width;
        }
        for (size_t i = 0; i < notice.lines.count(); ++i)
            hud.overlay_label(
                    x,
                    baseline + float(i) * line_height,
                    notice.lines.line(toast.text.view(), i),
                    text_label,
                    titled ? colors.dim : colors.text
            );
        const auto count = times(toast);
        if (count.empty()) return;
        UiLabel right = count_label;
        right.align = UiAlign::right;
        const float half = hud.overlay_label_width(count.view(), count_label) / 2;
        hud.overlay_push(
                {.pivot_x = box.right() - side - half,
                 .pivot_y = box.y + box.height / 2,
                 .scale = notice.count_pop.value()}
        );
        hud.overlay_label(box.right() - side, baseline, count.view(), right, colors.accent);
        hud.overlay_pop();
    }

    template <class Hud>
    void draw_whisper(Hud &hud, const Toast &whisper, float middle, double now, float seconds) {
        constexpr float in_seconds = .12f, out_seconds = .3f, comes_from = 6, restamp_scale = 1.08f;
        constexpr UiColor white = {1, 1, 1, .94f};
        const bool shown = whisper.shown(now);
        if (shown && whisper.stamped != whisper_stamped_) {
            // One already up is stamped again.
            if (whisper_fade_.progress() > 0) stamp(hud, whisper_stamp_, restamp_scale, ui_springs::calm);
            whisper_stamped_ = whisper.stamped;
            whisper_text_ = whisper.text;
        }
        whisper_fade_.set(shown);
        whisper_fade_.step(seconds, in_seconds, out_seconds);
        whisper_stamp_.step(seconds);
        const float progress = whisper_fade_.progress();
        if (progress <= 0) return;
        const float rises = shown && !hud.motion().reduced ? (1 - ui_curves::ease_out.at(progress)) * comes_from : 0;
        const float baseline = whisper_top_.target() + hud.overlay_cap(whisper_label.size);
        hud.overlay_push(
                {.pivot_x = middle,
                 .pivot_y = baseline - hud.overlay_cap(whisper_label.size) / 2,
                 .scale = whisper_stamp_.value(),
                 .y = rises + whisper_top_.value() - whisper_top_.target(),
                 .opacity = progress}
        );
        hud.overlay_label(middle, baseline, whisper_text_.view(), whisper_label, white);
        hud.overlay_pop();
    }
};

}  // namespace native
