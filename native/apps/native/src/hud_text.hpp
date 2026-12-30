#pragma once
#include <algorithm>
#include <array>
#include <cstdio>
#include <string_view>
#include <cstdint>
#include <string>
#include <vector>
#include "graphemes.hpp"

namespace native {
struct TextCluster {
    std::string text;
    unsigned columns;
};

// A bounded display helper: never split UTF-8 bytes, combining sequences,
// emoji modifiers, regional-indicator pairs or a ZWJ emoji sequence.
inline std::vector<TextCluster> text_clusters(const std::string &s) {
    std::vector<TextCluster> out;
    const auto boundaries = grapheme_boundaries(s);
    for (size_t i = 1; i < boundaries.size(); i++) {
        const auto bytes = s.substr(boundaries[i - 1], boundaries[i] - boundaries[i - 1]);
        unsigned width = 0;
        for (const auto &point : unicode_points(bytes)) {
            const auto cp = point.cp, g = unicode_grapheme::property(cp);
            if (g == 4 || g == 5 || g == 8) continue;
            const unsigned columns =
                    cp >= 0x1100
                                    && ((cp <= 0x115f) || (cp >= 0x2e80 && cp <= 0xa4cf)
                                        || (cp >= 0xac00 && cp <= 0xd7af) || (cp >= 0xf900 && cp <= 0xfaff)
                                        || (cp >= 0xff01 && cp <= 0xff60) || (cp >= 0x1f000))
                            ? 2
                            : 1;
            width = std::max(width, columns);
        }
        out.push_back({bytes, width});
    }
    return out;
}

inline std::string text_prefix(const std::string &s, unsigned columns) {
    std::string out;
    unsigned used = 0;
    for (const auto &c : text_clusters(s)) {
        if (used + c.columns > columns) break;
        out += c.text;
        used += c.columns;
    }
    return out;
}
}  // namespace native

namespace native {
// The longest prefix of `text` within `bytes` that ends on a UTF-8 code point boundary.
inline std::string_view utf8_prefix(std::string_view text, size_t bytes) {
    if (bytes >= text.size()) return text;
    while (bytes > 0 && (uint8_t(text[bytes]) & 0xc0) == 0x80)
        --bytes;
    return text.substr(0, bytes);
}

// Fixed storage for changing numeric HUD labels. Formatting never enters the allocator.
template <size_t Capacity = 256>
struct HudLabel {
    std::array<char, Capacity> bytes{};

    void assign(std::string_view text) {
        const size_t count = std::min(text.size(), Capacity - 1);
        std::copy_n(text.data(), count, bytes.data());
        bytes[count] = '\0';
    }

    void append(std::string_view text) {
        const size_t used = view().size();
        const size_t count = std::min(text.size(), Capacity - used - 1);
        std::copy_n(text.data(), count, bytes.data() + used);
        bytes[used + count] = '\0';
    }

    template <class... Args>
    void format(const char *pattern, Args... args) {
        std::snprintf(bytes.data(), bytes.size(), pattern, args...);
    }

    // A whole number with leading zeros up to `digits`; without printf, for lines that change every frame.
    void append_number(uint64_t value, size_t digits = 1) {
        std::array<char, 20> reversed;
        size_t count = 0;
        for (; value || count < digits; value /= 10)
            reversed[count++] = char('0' + value % 10);
        std::reverse(reversed.begin(), reversed.begin() + count);
        append({reversed.data(), count});
    }

    std::string_view view() const { return bytes.data(); }

    bool empty() const { return bytes[0] == '\0'; }
};
}  // namespace native
