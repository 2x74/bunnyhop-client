#pragma once
#include "native_chat.hpp"
#include "panel_look.hpp"
#include "ui_motion.hpp"
#include "ui_types.hpp"
#include <algorithm>
#include <cmath>
#include <string>
#include <string_view>
#include <vector>

// The line you type a chat message on (net/hud.ts .chat-form): text appears the frame it is typed; only the caret
// glides to where it goes.
namespace native {

class ChatInputView {
public:
    static constexpr float height = 28;

    // The caret starts where it belongs when the line opens.
    void open() { opened_ = true; }

    template <class Hud>
    void draw(Hud &hud, const UiRect &box, const Chat &chat, const PanelColors &colors) {
        constexpr UiColor fill = {.039f, .047f, .063f, .86f};
        constexpr float radius = 6, side = 9, prompt_gap = 7;
        hud.overlay_shape({box, fill, radius, 1, colors.accent});
        const float baseline = box.y + box.height / 2 + hud.overlay_cap(text_label.size) / 2;
        const float prompt = hud.overlay_label(box.x + side, baseline, "Say:", prompt_label, colors.accent);
        field_ = box;
        field_.x += side + prompt + prompt_gap;
        field_.width = box.right() - side - field_.x;
        take(hud, chat);
        move_caret(hud);
        hud.overlay_clip(field_);
        paint(hud, chat, baseline, colors);
        hud.overlay_unclip();
    }

    // Where a click lands in the text, and the places between its letters, from the origin the line was drawn at.
    const UiRect &field() const { return field_; }

    float text_left() const { return field_.x - shift_; }

    // None while an input method composes: its own keys move the caret then.
    const std::vector<TextCaret> &carets() const { return carets_; }

private:
    static constexpr UiLabel text_label{.size = 15, .weight = UiWeight::body};
    static constexpr UiLabel prompt_label{.size = 15};
    static constexpr float caret_width = 1.5f;

    UiRect field_;
    // What the line shows: the input with the text being composed at the cursor.
    std::string shown_;
    std::string value_;
    std::string composition_;
    size_t cursor_ = 0;
    bool secondary_ = false;
    std::pair<size_t, size_t> selection_{};
    float pixel_ = 0;
    std::vector<TextCaret> carets_;
    std::vector<TextRangeBox> marked_;
    float caret_x_ = 0;
    // The end of the text, and how far it is scrolled so the caret stays in the field.
    float text_width_ = 0;
    float shift_ = 0;
    UiMotion caret_;
    float still_seconds_ = 0;
    bool opened_ = true;

    // Measures the line again only after a change.
    template <class Hud>
    void take(Hud &hud, const Chat &chat) {
        const auto selection = chat.selection();
        const float pixel = hud.overlay_pixel();
        if (!opened_ && value_ == chat.input && composition_ == chat.composition && cursor_ == chat.cursor
            && secondary_ == chat.cursor_secondary && selection_ == selection && pixel_ == pixel)
            return;
        value_ = chat.input;
        composition_ = chat.composition;
        cursor_ = std::min(chat.cursor, value_.size());
        secondary_ = chat.cursor_secondary;
        selection_ = selection;
        pixel_ = pixel;
        still_seconds_ = 0;
        shown_ = value_;
        shown_.insert(cursor_, composition_);
        text_width_ = hud.overlay_label_width(shown_, text_label);
        const size_t caret_byte = cursor_ + composition_.size();
        const bool composing = !composition_.empty();
        carets_ = hud.overlay_carets(shown_, text_label);
        caret_x_ = 0;
        for (const TextCaret &caret : carets_) {
            if (caret.byte != caret_byte || (caret.secondary && !(secondary_ && !composing))) continue;
            caret_x_ = caret.x;
            if (caret.secondary == secondary_) break;
        }
        const auto marked = composing ? std::pair{cursor_, caret_byte} : selection_;
        marked_ = hud.overlay_ranges(shown_, text_label, marked.first, marked.second);
        if (composing) carets_.clear();
    }

    template <class Hud>
    void move_caret(Hud &hud) {
        const float room = std::max(1.f, field_.width - caret_width);
        shift_ = std::clamp(shift_, 0.f, std::max(0.f, text_width_ - room));
        shift_ = std::clamp(shift_, std::max(0.f, caret_x_ - room), std::max(0.f, caret_x_));
        // Settled within a few frames.
        constexpr UiSpring follow{6000, 155};
        if (opened_)
            caret_.jump(caret_x_);
        else
            hud.motion().aim(caret_, caret_x_, follow);
        opened_ = false;
        caret_.step(hud.frame_seconds());
        still_seconds_ += hud.frame_seconds();
    }

    template <class Hud>
    void paint(Hud &hud, const Chat &chat, float baseline, const PanelColors &colors) {
        constexpr UiColor selected = {.25f, .38f, .65f, .75f};
        constexpr float inset = 5;
        const float left = text_left(), top = field_.y + inset, tall = field_.height - 2 * inset;
        const bool composing = !composition_.empty();
        for (const TextRangeBox &range : marked_) {
            const float x = left + range.x;
            if (composing)
                hud.overlay_shape({{x, baseline + 3, range.width, 1}, colors.dim});
            else
                hud.overlay_shape({{x, top, range.width, tall}, selected, 2});
        }
        if (shown_.empty())
            hud.overlay_label(left, baseline, "say…  (Enter to send, Esc to close)", text_label, colors.faint);
        else
            hud.overlay_label(left, baseline, shown_, text_label, colors.text);
        constexpr float blink_seconds = 1.06f;
        const bool lit = std::fmod(still_seconds_, blink_seconds) < blink_seconds / 2;
        if (lit || chat.selected)
            hud.overlay_shape({{field_.x + caret_.value() - shift_, top, caret_width, tall}, colors.text});
    }
};

}  // namespace native
