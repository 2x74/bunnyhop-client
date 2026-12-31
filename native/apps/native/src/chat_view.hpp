#pragma once
#include "chat_input_view.hpp"
#include "chat_log_view.hpp"
#include "hud_text.hpp"
#include "panel_look.hpp"
#include "ui_motion.hpp"
#include "ui_types.hpp"
#include <algorithm>
#include <cmath>
#include <utility>

// The chat as one element: the log, under it the line you type on, and under that what the line suggests or the key
// that opens it.
namespace native {

class ChatView {
public:
    struct Frame {
        const Chat &chat;
        double now = 0;
        float width = 0;
        float most_rows = 8;
    };

    // Takes what the chat holds now and moves everything on. The element's height is known after this.
    template <class Hud>
    void update(Hud &hud, const Frame &frame) {
        const Chat &chat = frame.chat;
        const bool other_chat = std::exchange(source_, &chat) != &chat;
        if (other_chat) log_.clear();
        // It wasn't on screen: whatever happened meanwhile is simply there.
        const bool stale = other_chat || std::abs(frame.now - std::exchange(drawn_at_, frame.now)) > stale_seconds;
        if (chat.active && !typing_.shown()) input_.open();
        typing_.set(chat.active);
        width_ = frame.width;
        take_hint(hud, chat);
        below_target_ = hint_room() + (chat.active ? ChatInputView::height + input_gap : 0);
        hud.motion().aim(below_, below_target_, ui_springs::open);
        if (stale) {
            typing_.jump(chat.active);
            below_.jump(below_target_);
        }
        const float seconds = hud.frame_seconds();
        typing_.step(seconds, chat_look::open_seconds, chat_look::close_seconds);
        below_.step(seconds);
        log_.update(
                hud,
                {.lines = chat.visible(frame.now),
                 .typing = chat.active,
                 .stale = stale,
                 .width = frame.width,
                 .most_rows = frame.most_rows}
        );
    }

    // Draws up from the origin, which is the element's bottom left corner.
    template <class Hud>
    void paint(Hud &hud, const Chat &chat, double now, const PanelColors &colors) {
        // On whole pixels once it stands still.
        hud.overlay_push({.y = below_target_ - below_.value() - hud.overlay_whole(below_target_)});
        log_.paint(hud, colors, now);
        if (chat.active) paint_position(hud, chat, now, colors);
        hud.overlay_pop();
        if (chat.active) {
            const UiRect box{0, -hint_room() - ChatInputView::height, width_, ChatInputView::height};
            hud.overlay_push({.opacity = typing_.progress()});
            input_.draw(hud, box, chat, colors);
            hud.overlay_pop();
        }
        if (!hint_.empty()) paint_hint(hud, colors);
    }

    const ChatLogView &log() const { return log_; }

    const ChatInputView &input() const { return input_; }

    // How tall the element is, and how much of that is under the log.
    float height() const { return log_.height() + below_target_; }

    float below_log() const { return below_target_; }

    // The height of the moment, on its way there.
    float shown_height() const { return log_.shown_height() + below_.value(); }

    // How far right the text goes.
    float text_width() const { return std::max(log_.text_width(), hint_width_); }

private:
    static constexpr double stale_seconds = .3;
    static constexpr float hint_height = 21;
    static constexpr float input_gap = 5;
    static constexpr UiLabel hint_label{.size = 13, .weight = UiWeight::body};

    ChatLogView log_;
    ChatInputView input_;
    UiFade typing_;
    UiMotion below_;
    float below_target_ = 0;
    float width_ = 0;
    HudLabel<1024> hint_;
    float hint_width_ = 0;
    double drawn_at_ = 0;
    // Only told apart from another chat, never read through.
    const Chat *source_ = nullptr;

    float hint_room() const { return hint_.empty() ? 0 : hint_height; }

    // The commands that fit what you typed, or the key that opens the chat.
    template <class Hud>
    void take_hint(Hud &hud, const Chat &chat) {
        hint_.assign("");
        constexpr size_t most = 4;
        if (!chat.active) hint_.append(chat.key_line);
        for (size_t i = 0; chat.active && i < std::min(most, chat.suggestions.size()); ++i) {
            if (i) hint_.append("   ");
            hint_.append(chat.suggestions[i]);
        }
        hint_width_ = hint_.empty() ? 0 : hud.overlay_label_width(hint_.view(), hint_label) + 2 * chat_look::side;
    }

    // How far back the log is scrolled, at its right edge.
    template <class Hud>
    void paint_position(Hud &hud, const Chat &chat, double now, const PanelColors &colors) {
        const size_t all = chat.lines.size(), shown = chat.visible(now).size();
        if (all <= shown || !shown) return;
        constexpr float wide = 3, from_edge = 3, shortest = 14, soft = .35f;
        const float tall = log_.height(), length = std::max(shortest, tall * float(shown) / float(all));
        const float back = std::min(float(chat.scroll_offset()) / float(all - shown), 1.f);
        const UiRect thumb{width_ - from_edge - wide, -(tall - length) * back - length, wide, length};
        hud.overlay_shape({thumb, faded(colors.text, soft * typing_.progress()), wide / 2});
    }

    template <class Hud>
    void paint_hint(Hud &hud, const PanelColors &colors) {
        constexpr float gap = 2, tall = hint_height - gap;
        const UiRect box{0, -tall, std::min(hint_width_, width_), tall};
        const float baseline = -(tall - hud.overlay_cap(hint_label.size)) / 2;
        hud.overlay_shape({box, faded(chat_look::panel, .85f), chat_look::radius});
        hud.overlay_clip(box);
        hud.overlay_label(chat_look::side, baseline, hint_.view(), hint_label, colors.dim);
        hud.overlay_unclip();
    }
};

}  // namespace native
