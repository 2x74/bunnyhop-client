#pragma once
#include "ui_motion.hpp"
#include "ui_text.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <string_view>

// A number whose digits roll to their new value like a counter's wheels: a place in the race, votes, a new best time.
// Not for a running clock, whose digits simply change.
namespace native {

class UiRollingNumber {
public:
    static constexpr size_t longest = 16;

    // Sets the number, its last digit staying the last one. `rising`: the wheels turn upwards.
    void show(std::string_view text, bool rising, const UiMotionPreference &motion = {}) {
        text = text.substr(0, longest);
        if (text == value()) return;
        const bool rolls = length_ > 0 && !motion.reduced;
        std::array<Wheel, longest> next{};
        for (size_t from_end = 0; from_end < text.size(); ++from_end) {
            Wheel &wheel = next[text.size() - 1 - from_end];
            wheel.character = text[text.size() - 1 - from_end];
            if (!is_digit(wheel.character)) continue;
            const Wheel *before = from_end < length_ ? &wheels_[length_ - 1 - from_end] : nullptr;
            turn(wheel, rolls && before && is_digit(before->character) ? before : nullptr, rising);
        }
        wheels_ = next;
        length_ = text.size();
        for (size_t i = 0; i < length_; ++i)
            text_[i] = wheels_[i].character;
    }

    // Shows a number without rolling to it.
    void jump(std::string_view text) {
        length_ = 0;
        show(text, true);
    }

    void step(float seconds) {
        for (size_t i = 0; i < length_; ++i)
            wheels_[i].turn.step(seconds);
    }

    std::string_view value() const { return {text_.data(), length_}; }

    bool moving() const {
        return std::any_of(wheels_.begin(), wheels_.begin() + ptrdiff_t(length_), [](const Wheel &wheel) {
            return wheel.turn.moving();
        });
    }

    // Digits stand where a plain line with tabular digits puts them, so nothing shifts when the wheels stop.
    float
    draw(UiCanvas &canvas,
         UiText &text,
         float x,
         float baseline,
         UiTextStyle style,
         const UiColor &color,
         float shadow = 0) const {
        style.tabular = true;
        if (!moving()) return text.draw(x, baseline, value(), style, color, shadow);
        const float digit = text.width("0", style);
        const float start = std::floor(x);
        float pen = x - start;
        for (size_t i = 0; i < length_; ++i) {
            if (!is_digit(text_[i])) {
                pen += text.draw(start + pen, baseline, value().substr(i, 1), style, color, shadow);
                continue;
            }
            pen = std::round(pen);
            draw_wheel(canvas, text, start + pen, baseline, digit, wheels_[i].turn, style, color, shadow);
            pen += digit;
        }
        return pen - (x - start);
    }

private:
    struct Wheel {
        char character = 0;
        // How far it has turned, in digits; whole numbers show one digit.
        UiMotion turn;
    };

    std::array<Wheel, longest> wheels_{};
    std::array<char, longest> text_{};
    size_t length_ = 0;

    static bool is_digit(char character) { return character >= '0' && character <= '9'; }

    // Onwards from where it stands, however far it had come, to the next such digit in that direction.
    static void turn(Wheel &wheel, const Wheel *before, bool rising) {
        const auto digit = float(wheel.character - '0');
        if (!before) {
            wheel.turn.jump(digit);
            return;
        }
        wheel.turn = before->turn;
        const float heading = wheel.turn.target();
        if (before->character == wheel.character) return;
        const float steps = std::fmod((rising ? digit - heading : heading - digit) + 100, 10.f);
        wheel.turn.aim(rising ? heading + steps : heading - steps, ui_springs::glide);
    }

    static void draw_wheel(
            UiCanvas &canvas,
            UiText &text,
            float x,
            float baseline,
            float width,
            const UiMotion &turn,
            const UiTextStyle &style,
            const UiColor &color,
            float shadow
    ) {
        static constexpr std::string_view digits = "0123456789";
        const auto digit_of = [](float value) {
            return size_t(std::fmod(std::fmod(value, 10.f) + 10, 10.f));
        };
        const auto one = [&](float value, float y) {
            text.draw(x, y, digits.substr(digit_of(value), 1), style, color, shadow);
        };
        if (!turn.moving()) {
            one(std::round(turn.value()), baseline);
            return;
        }
        const float below = std::floor(turn.value());
        const float along = turn.value() - below;
        const float line = std::round(float(style.pixels) * 1.15f);
        const float cap = text.cap_height(style.pixels);
        const float edge = std::round(float(style.pixels) * .2f);
        canvas.push_clip({x, baseline - cap - edge, width, cap + 2 * edge}, edge, edge);
        one(below, baseline - along * line);
        one(below + 1, baseline + (1 - along) * line);
        canvas.pop_clip();
    }
};

}  // namespace native
