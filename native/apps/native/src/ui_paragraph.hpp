#pragma once
#include "ui_types.hpp"
#include <algorithm>
#include <array>
#include <cstddef>
#include <cstdint>
#include <string_view>

// A short text on as many lines as it needs, broken between words. The text itself stays with its owner.
namespace native {

class UiParagraph {
public:
    static constexpr size_t most_lines = 4;

    struct Line {
        uint16_t begin = 0;
        uint16_t length = 0;
    };

    // Lays `text` out in lines no wider than `room`. What doesn't fit in the last line goes on past it.
    template <class Hud>
    void lay_out(Hud &hud, std::string_view text, const UiLabel &label, float room) {
        count_ = 0;
        width_ = 0;
        size_t begin = 0;
        while (begin < text.size() && count_ < most_lines) {
            const auto rest = text.substr(begin);
            const size_t length = count_ + 1 == most_lines ? rest.size() : fitting(hud, rest, label, room);
            lines_[count_++] = {uint16_t(begin), uint16_t(length)};
            width_ = std::max(width_, hud.overlay_label_width(rest.substr(0, length), label));
            begin = std::min(text.size(), text.find_first_not_of(' ', begin + length));
        }
    }

    size_t count() const { return count_; }

    float width() const { return width_; }

    std::string_view line(std::string_view text, size_t index) const {
        return text.substr(lines_[index].begin, lines_[index].length);
    }

private:
    std::array<Line, most_lines> lines_{};
    size_t count_ = 0;
    float width_ = 0;

    // The words of `text` that fit: at least one, however long it is.
    template <class Hud>
    static size_t fitting(Hud &hud, std::string_view text, const UiLabel &label, float room) {
        if (hud.overlay_label_width(text, label) <= room) return text.size();
        size_t fits = std::min(text.size(), text.find(' '));
        for (size_t space = text.find(' ', fits + 1); space != std::string_view::npos;
             space = text.find(' ', space + 1)) {
            if (hud.overlay_label_width(text.substr(0, space), label) > room) break;
            fits = space;
        }
        return fits;
    }
};

}  // namespace native
