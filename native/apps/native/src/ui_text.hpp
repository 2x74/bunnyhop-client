#pragma once
#include "graphemes.hpp"
#include "name_font_sheet.hpp"
#include "text_raster.hpp"
#include "ui_canvas.hpp"
#include "ui_font.hpp"
#include "ui_types.hpp"
#include <algorithm>
#include <array>
#include <bit>
#include <cmath>
#include <cstring>
#include <map>
#include <span>
#include <string>
#include <string_view>
#include <tuple>
#include <utility>
#include <vector>

// Lines of text on the canvas: the website's font for the scripts it covers, the system's font for the rest (other
// scripts, emoji, right-to-left lines). Letters are drawn once at their pixel size and then only placed, so a clock
// that changes every frame costs no font work.
namespace native {

class UiText {
public:
    UiText(UiCanvas &canvas, UiFont font) : canvas_(canvas), font_(std::move(font)) {
        line_.reserve(512);
        kept_letters_.reserve(most_kept_letters);
        sizes_.reserve(64);
        name_sizes_.reserve(32);
    }

    bool has_font() const { return font_.loaded(); }

    // How often the system's font was asked to draw something; it stands still while the same text is on screen.
    uint64_t rasterizations() const { return rasterizations_; }

    // How many letters of its own font were drawn so far.
    uint64_t letters_drawn() const { return letters_drawn_; }

    float cap_height(int pixels) const { return std::round(font_.cap_height() * float(pixels)); }

    float width(std::string_view value, const UiTextStyle &style) { return layout(value, style, 0); }

    // Draws a line from `x` on its `baseline` and returns its width. `shadow` is the soft shadow's opacity.
    float
    draw(float x,
         float baseline,
         std::string_view value,
         const UiTextStyle &style,
         const UiColor &color,
         float shadow = 0) {
        const float start = std::floor(x), top = std::round(baseline);
        const float width = layout(value, style, x - start);
        place_shadow(start, top, style.pixels, shadow);
        canvas_.letters(letters_, start, top, canvas_.ink(color));
        return width;
    }

    // As draw(), each point of the line in `ink(0 to 1 along it)`.
    template <class Ink>
    float
    draw_ink(float x, float baseline, std::string_view value, const UiTextStyle &style, float shadow, const Ink &ink) {
        const float start = std::floor(x), top = std::round(baseline);
        const float width = layout(value, style, x - start);
        place_line(start, top, style.pixels, width, shadow, ink);
        return width;
    }

    // A name in a supporter font. `scale` takes the font sheet's pixels to screen pixels.
    template <class Ink>
    void draw_name(
            float x,
            float baseline,
            std::string_view value,
            const NameFontFace &face,
            float scale,
            float shadow,
            const Ink &ink
    ) {
        const float start = std::floor(x), top = std::round(baseline);
        float width = 0;
        const auto lay = [&] {
            line_.clear();
            width = x - start;
            for (const char character : value) {
                const size_t letter = size_t(uint8_t(character) - name_font_first_letter);
                const auto &glyph = face.glyphs[letter];
                const auto pen = quarter(width);
                const auto cell = name_cell(face, letter, scale, pen.phase);
                if (!cell) return false;
                line_.push_back({*cell, pen.whole, width - (x - start), glyph.advance * scale});
                width += glyph.advance * scale;
            }
            return true;
        };
        with_room(lay);
        letters_ = line_;
        place_line(start, top, int(std::round(scale * name_em)), width - (x - start), shadow, ink);
    }

    // Whether a line has letters that run from right to left; the system lays those out.
    static bool right_to_left(std::string_view value) {
        for (size_t at = 0; at < value.size();) {
            if (uint8_t(value[at]) < 0xd6) {
                ++at;
                continue;
            }
            const auto point = decode(value, at);
            const char32_t code = point.code;
            if ((code >= 0x590 && code < 0x900) || (code >= 0xfb1d && code < 0xfe00)
                || (code >= 0xfe70 && code < 0xff00) || (code >= 0x10800 && code < 0x11000)
                || (code >= 0x1e800 && code < 0x1f000))
                return true;
            at = point.end;
        }
        return false;
    }

    // The places between letters a caret can stand, in pixels from the line's start.
    std::vector<TextCaret> carets(const std::string &value, const UiTextStyle &style) {
        if (right_to_left(value) || !font_.loaded())
            return shifted(text_carets(value, float(style.pixels)), value, style);
        std::vector<TextCaret> stops;
        for (const size_t byte : grapheme_boundaries(value))
            stops.push_back({byte, width(std::string_view(value).substr(0, byte), style), false});
        return stops;
    }

    // The boxes that cover bytes `begin` to `end`; a right-to-left line may need several.
    std::vector<TextRangeBox> ranges(const std::string &value, const UiTextStyle &style, size_t begin, size_t end) {
        if (begin >= end) return {};
        if (right_to_left(value) || !font_.loaded()) {
            auto boxes = text_range_boxes(value, float(style.pixels), begin, end);
            const float origin = system_origin(value, style);
            for (auto &box : boxes)
                box.x -= origin;
            return boxes;
        }
        const float left = width(std::string_view(value).substr(0, begin), style);
        return {{left, width(std::string_view(value).substr(0, end), style) - left}};
    }

private:
    static constexpr int phases = 4;
    // The font's tabular digits stand a little far apart for a clock.
    static constexpr float digit_spacing = .955f;
    static constexpr uint32_t unknown_cell = ~0u;
    static constexpr float name_em = 40;

    struct Pen {
        float whole;
        int phase;
    };

    // One weight at one pixel size: each letter's cells at four places within a pixel, and its advance.
    struct Size {
        UiWeight weight;
        int pixels;
        float digit_advance;
        std::vector<std::array<uint32_t, phases>> cells;
    };

    struct NameSize {
        const NameFontFace *face;
        int quarter_pixels;
        std::vector<std::array<uint32_t, phases>> cells;
    };

    // A run in the system's font, cut into pieces when it is wider than one cell may be.
    struct SystemRun {
        std::vector<UiPlacedLetter> pieces;
        float advance = 0;
        float origin = 0;
    };

    struct RunKey {
        int pixels;
        bool tabular;
        std::string text;
    };

    struct RunKeyView {
        int pixels;
        bool tabular;
        std::string_view text;
    };

    struct RunKeyLess {
        using is_transparent = void;

        static std::tuple<int, bool, std::string_view> order(const RunKey &key) {
            return {key.pixels, key.tabular, key.text};
        }

        static std::tuple<int, bool, std::string_view> order(const RunKeyView &key) {
            return {key.pixels, key.tabular, key.text};
        }

        template <class Left, class Right>
        bool operator()(const Left &left, const Right &right) const {
            return order(left) < order(right);
        }
    };

    // Most lines are the same from frame to frame. They keep their letters' places, found again by what the line says,
    // its style and where in a pixel it starts.
    struct KeptLine {
        uint64_t key = 0;
        uint32_t first = 0;
        uint32_t count = 0;
        float width = 0;
    };

    static constexpr size_t kept_lines = 2048;
    static constexpr size_t most_kept_letters = 48 * 1024;

    UiCanvas &canvas_;
    UiFont font_;
    // The letters of the line at hand, in line_ or among the kept ones.
    std::span<const UiPlacedLetter> letters_;
    std::vector<UiPlacedLetter> line_;
    std::vector<KeptLine> kept_ = std::vector<KeptLine>(kept_lines);
    // Lines laid out once so far: a clock that never says the same thing twice doesn't push the steady ones out.
    std::vector<uint64_t> seen_ = std::vector<uint64_t>(kept_lines);
    std::vector<UiPlacedLetter> kept_letters_;
    std::vector<Size> sizes_;
    std::vector<NameSize> name_sizes_;
    std::map<RunKey, SystemRun, RunKeyLess> runs_;
    size_t last_size_ = 0;
    uint64_t rasterizations_ = 0;
    uint64_t letters_drawn_ = 0;

    static Pen quarter(float x) {
        const float steps = std::floor(x * phases + .5f);
        const float whole = std::floor(steps / phases);
        return {whole, int(steps - whole * phases)};
    }

    // Wide enough to stay under small letters and never past the sheet's margin.
    static float shadow_blur(int pixels) { return std::clamp(float(pixels) * .06f, .9f, 1.8f); }

    // Runs `lay` until every letter has a cell, starting the sheet over when it is full.
    template <class Lay>
    void with_room(const Lay &lay) {
        constexpr int attempts = 3;
        for (int attempt = 0; attempt < attempts; ++attempt) {
            if (lay()) return;
            canvas_.flush();
            canvas_.sheet().grow();
            sizes_.clear();
            name_sizes_.clear();
            runs_.clear();
            last_size_ = 0;
            forget_lines();
        }
        line_.clear();
    }

    void forget_lines() {
        std::fill(kept_.begin(), kept_.end(), KeptLine{});
        kept_letters_.clear();
    }

    static uint64_t line_key(std::string_view value, const UiTextStyle &style, float start) {
        const auto mixed = [](uint64_t key) {
            constexpr uint64_t factor = 0x9e3779b97f4a7c15;
            key *= factor;
            return key ^ key >> 32;
        };
        uint64_t key =
                mixed(uint64_t(std::bit_cast<uint32_t>(start)) << 32 | uint64_t(style.pixels) << 8
                      | uint64_t(style.tabular) << 7 | uint64_t(style.weight));
        key = mixed(key ^ value.size());
        for (uint64_t word = 0; !value.empty(); word = 0) {
            const size_t bytes = std::min(value.size(), sizeof(word));
            std::memcpy(&word, value.data(), bytes);
            value.remove_prefix(bytes);
            key = mixed(key ^ word);
        }
        // Zero marks an empty place.
        return key | 1;
    }

    void place_shadow(float x, float baseline, int pixels, float shadow) {
        if (shadow <= 0) return;
        const auto &sheet = canvas_.sheet();
        const float drop = std::max(1.f, std::round(float(pixels) * .06f));
        const uint32_t ink = canvas_.ink({0, 0, 0, shadow});
        for (const auto &letter : letters_)
            canvas_.letter_shadow(sheet.cell(letter.cell), x + letter.x, baseline + drop, ink);
    }

    template <class Ink>
    void place_line(float x, float baseline, int pixels, float width, float shadow, const Ink &ink) {
        place_shadow(x, baseline, pixels, shadow);
        const auto &sheet = canvas_.sheet();
        const float length = std::max(width, 1.f);
        for (const auto &letter : letters_) {
            const uint32_t left = canvas_.ink(ink(letter.along / length));
            const uint32_t right = canvas_.ink(ink(std::min(1.f, (letter.along + letter.advance) / length)));
            canvas_.letter(sheet.cell(letter.cell), x + letter.x, baseline, left, right);
        }
    }

    Size &size(const UiTextStyle &style) {
        const auto fits = [&](const Size &size) {
            return size.pixels == style.pixels && size.weight == style.weight;
        };
        if (last_size_ < sizes_.size() && fits(sizes_[last_size_])) return sizes_[last_size_];
        const auto found = std::find_if(sizes_.begin(), sizes_.end(), fits);
        last_size_ = size_t(found - sizes_.begin());
        if (found != sizes_.end()) return *found;
        std::array<uint32_t, phases> unknown;
        unknown.fill(unknown_cell);
        const float digit = font_.advance(style.weight, font_.glyph(UiFont::tabular_zero));
        sizes_.push_back(
                {style.weight,
                 style.pixels,
                 std::round(digit * float(style.pixels) * digit_spacing),
                 std::vector<std::array<uint32_t, phases>>(font_.glyph_count(), unknown)}
        );
        return sizes_.back();
    }

    std::optional<uint32_t> cell(Size &size, uint16_t glyph, int phase) {
        uint32_t &known = size.cells[glyph][size_t(phase)];
        if (known != unknown_cell) return known;
        const auto bitmap = font_.draw(size.weight, glyph, float(size.pixels), float(phase) / phases);
        ++letters_drawn_;
        if (!bitmap.width || !bitmap.height) {
            known = 0;
            return known;
        }
        const auto added = canvas_.sheet().add(
                bitmap.width,
                bitmap.height,
                bitmap.left,
                bitmap.top,
                bitmap.coverage.data(),
                size_t(bitmap.width),
                1,
                shadow_blur(size.pixels)
        );
        if (added) known = *added;
        return added;
    }

    // Lays `value` out from a pen `start` pixels in, points letters_ at it and returns its width.
    float layout(std::string_view value, const UiTextStyle &style, float start) {
        const uint64_t key = line_key(value, style, start);
        const size_t slot = key / 2 % kept_lines;
        KeptLine &kept = kept_[slot];
        if (kept.key != key) {
            const float width = lay_out(value, style, start);
            if (std::exchange(seen_[slot], key) != key) return width;
            if (kept_letters_.size() + line_.size() > most_kept_letters) forget_lines();
            kept = {key, uint32_t(kept_letters_.size()), uint32_t(line_.size()), width};
            kept_letters_.insert(kept_letters_.end(), line_.begin(), line_.end());
        }
        letters_ = std::span(kept_letters_).subspan(kept.first, kept.count);
        return kept.width;
    }

    float lay_out(std::string_view value, const UiTextStyle &style, float start) {
        float width = 0;
        with_room([&] {
            const auto laid = try_layout(value, style, start);
            width = laid.value_or(0);
            return laid.has_value();
        });
        letters_ = line_;
        return width;
    }

    std::optional<float> try_layout(std::string_view value, const UiTextStyle &style, float start) {
        line_.clear();
        if (value.empty()) return 0.f;
        if (!font_.loaded() || right_to_left(value)) {
            float pen = start;
            if (!system_run(value, style, start, pen)) return std::nullopt;
            return pen - start;
        }
        Size &font_size = size(style);
        float pen = start;
        char32_t before = 0;
        for (size_t at = 0; at < value.size();) {
            const auto point = decode(value, at);
            uint16_t glyph = font_.glyph(point.code);
            const bool joined = point.end < value.size() && uint8_t(value[point.end]) >= 0xcc
                                && extends(decode(value, point.end).code);
            if (glyph == UiFont::no_glyph || joined) {
                const size_t end = system_run_end(value, at);
                if (!system_run(value.substr(at, end - at), style, start, pen)) return std::nullopt;
                at = end;
                before = 0;
                continue;
            }
            at = point.end;
            const bool digit = style.tabular && point.code >= '0' && point.code <= '9';
            if (digit) {
                glyph = font_.glyph(UiFont::tabular_zero + point.code - '0');
                pen = std::round(pen);
            } else if (before) {
                pen += font_.kerning(before, point.code) * float(style.pixels);
            }
            before = digit ? 0 : point.code;
            const float advance =
                    digit ? font_size.digit_advance : font_.advance(style.weight, glyph) * float(style.pixels);
            // A digit keeps the middle of its narrower place.
            const float own = font_.advance(style.weight, glyph) * float(style.pixels);
            const Pen place = quarter(digit ? pen + (advance - own) / 2 : pen);
            const auto drawn = cell(font_size, glyph, place.phase);
            if (!drawn) return std::nullopt;
            if (*drawn) line_.push_back({*drawn, place.whole, pen - start, advance});
            pen += advance;
        }
        return pen - start;
    }

    struct Decoded {
        char32_t code;
        size_t end;
    };

    static Decoded decode(std::string_view value, size_t at) {
        const auto first = uint8_t(value[at]);
        if (first < 0x80) return {first, at + 1};
        const size_t length = first >= 0xf0 ? 4 : first >= 0xe0 ? 3 : first >= 0xc2 ? 2 : 1;
        if (length == 1 || at + length > value.size()) return {0xfffd, at + 1};
        char32_t code = first & (0xffu >> (length + 1));
        for (size_t i = 1; i < length; ++i) {
            const auto next = uint8_t(value[at + i]);
            if ((next & 0xc0) != 0x80) return {0xfffd, at + 1};
            code = code << 6 | (next & 0x3f);
        }
        return {code, at + length};
    }

    // A code point that belongs to the letter before it: accents, joiners, emoji modifiers.
    static bool extends(char32_t code) {
        if (code < 0x300) return false;
        const auto property = unicode_grapheme::property(uint32_t(code));
        constexpr unsigned extend = 4, joiner = 5, spacing_mark = 8;
        return property == extend || property == joiner || property == spacing_mark;
    }

    // Letters that stand alone in the system's font, each worth keeping by itself: Chinese, Japanese, Korean, emoji.
    static bool stands_alone(char32_t code) {
        return (code >= 0x2e80 && code < 0xa4d0) || (code >= 0xac00 && code < 0xd7b0)
               || (code >= 0xf900 && code < 0xfb00) || (code >= 0xff00 && code < 0xfff0) || code >= 0x1f000
               || (code >= 0x2100 && code < 0x2c00);
    }

    // The end of the piece from `at` that goes to the system's font as one: a single letter or emoji with its marks, or
    // a run of letters that shape together.
    size_t system_run_end(std::string_view value, size_t at) const {
        auto point = decode(value, at);
        const bool alone = stands_alone(point.code) || font_.glyph(point.code) != UiFont::no_glyph;
        constexpr char32_t zero_width_joiner = 0x200d;
        const auto regional = [](char32_t code) {
            return code >= 0x1f1e6 && code <= 0x1f1ff;
        };
        bool flag_open = regional(point.code);
        while (point.end < value.size()) {
            const auto next = decode(value, point.end);
            const bool joins = extends(next.code) || point.code == zero_width_joiner
                               || (flag_open && regional(next.code))
                               || (!alone && font_.glyph(next.code) == UiFont::no_glyph && !stands_alone(next.code));
            if (!joins) break;
            flag_open = false;
            point = next;
        }
        return point.end;
    }

    // Adds a piece in the system's font to line_ and moves the pen; false when the sheet is full.
    bool system_run(std::string_view value, const UiTextStyle &style, float start, float &pen) {
        const auto *run = find_run(value, style);
        if (!run) return false;
        if (run->pieces.empty() && run->advance <= 0) return missing_letters(value, style, start, pen);
        const float from = std::round(pen);
        for (const auto &piece : run->pieces)
            line_.push_back({piece.cell, from + piece.x, from + piece.along - start, piece.advance});
        pen = from + run->advance;
        return true;
    }

    // One '?' for each letter no font on this system can draw.
    bool missing_letters(std::string_view value, const UiTextStyle &style, float start, float &pen) {
        if (!font_.loaded()) return true;
        Size &font_size = size(style);
        const uint16_t glyph = font_.glyph('?');
        for (size_t at = 0; at < value.size();) {
            const auto point = decode(value, at);
            at = point.end;
            if (extends(point.code) || (point.code >= 0x200b && point.code <= 0x200f)) continue;
            const Pen place = quarter(pen);
            const auto drawn = cell(font_size, glyph, place.phase);
            if (!drawn) return false;
            const float advance = font_.advance(style.weight, glyph) * float(style.pixels);
            line_.push_back({*drawn, place.whole, pen - start, advance});
            pen += advance;
        }
        return true;
    }

    const SystemRun *find_run(std::string_view value, const UiTextStyle &style) {
        constexpr size_t most_runs = 2048;
        const auto known = runs_.find(RunKeyView{style.pixels, style.tabular, value});
        if (known != runs_.end()) return &known->second;
        if (runs_.size() >= most_runs) return nullptr;
        ++rasterizations_;
        const std::string text(value);
        const auto bitmap = raster_text(text, float(style.pixels), style.tabular);
        SystemRun run;
        if (bitmap.width > 0 && bitmap.height > 0
            && bitmap.rgba.size() == size_t(bitmap.width) * size_t(bitmap.height) * 4) {
            constexpr int piece_width = UiSheet::widest_cell_px - 2 * ui_sheet_margin;
            const int baseline = bitmap.baseline > 0 ? int(std::round(bitmap.baseline))
                                                     : int(std::round(float(bitmap.height) * .8f));
            run.origin = std::round(bitmap.origin_x);
            run.advance = std::round(bitmap.advance > 0 ? bitmap.advance : float(bitmap.width));
            for (int left = 0; left < bitmap.width; left += piece_width) {
                const int width = std::min(piece_width, bitmap.width - left);
                const auto added = canvas_.sheet().add(
                        width,
                        bitmap.height,
                        0,
                        -baseline,
                        bitmap.rgba.data() + size_t(left) * 4 + 3,
                        size_t(bitmap.width) * 4,
                        4,
                        shadow_blur(style.pixels)
                );
                if (!added) return nullptr;
                const float x = float(left) - run.origin;
                run.pieces.push_back({*added, x, x, float(width)});
            }
        }
        return &runs_.emplace(RunKey{style.pixels, style.tabular, text}, std::move(run)).first->second;
    }

    float system_origin(const std::string &value, const UiTextStyle &style) {
        const auto *run = find_run(value, style);
        return run ? run->origin : 0;
    }

    std::vector<TextCaret> shifted(std::vector<TextCaret> stops, const std::string &value, const UiTextStyle &style) {
        const float origin = system_origin(value, style);
        for (auto &stop : stops)
            stop.x -= origin;
        return stops;
    }

    std::optional<uint32_t> name_cell(const NameFontFace &face, size_t letter, float scale, int phase) {
        const auto &glyph = face.glyphs[letter];
        if (!glyph.width || !glyph.height) return 0u;
        const int quarter_pixels = int(std::round(scale * name_em * 4));
        auto found = std::find_if(name_sizes_.begin(), name_sizes_.end(), [&](const NameSize &size) {
            return size.face == &face && size.quarter_pixels == quarter_pixels;
        });
        if (found == name_sizes_.end()) {
            std::array<uint32_t, phases> unknown;
            unknown.fill(unknown_cell);
            name_sizes_.push_back(
                    {&face, quarter_pixels, std::vector<std::array<uint32_t, phases>>(name_font_letter_count, unknown)}
            );
            found = std::prev(name_sizes_.end());
        }
        uint32_t &known = found->cells[letter][size_t(phase)];
        if (known != unknown_cell) return known;
        ++letters_drawn_;
        const auto bitmap = resized(face, glyph, scale, float(phase) / phases);
        const auto added = canvas_.sheet().add(
                bitmap.width,
                bitmap.height,
                bitmap.left,
                bitmap.top,
                bitmap.coverage.data(),
                size_t(bitmap.width),
                1,
                shadow_blur(int(scale * name_em))
        );
        if (added) known = *added;
        return added;
    }

    // A name font's letter at the size it is shown: each pixel the average of what it covers in the font's sheet.
    static UiGlyphBitmap resized(const NameFontFace &face, const NameFontGlyph &glyph, float scale, float shift) {
        UiGlyphBitmap bitmap;
        const float left = glyph.left * scale + shift, top = glyph.top * scale;
        bitmap.left = int(std::floor(left));
        bitmap.top = int(std::floor(top));
        bitmap.width = int(std::ceil(left + glyph.width * scale)) - bitmap.left;
        bitmap.height = int(std::ceil(top + glyph.height * scale)) - bitmap.top;
        bitmap.coverage.resize(size_t(bitmap.width) * size_t(bitmap.height));
        const float step = 1 / scale;
        for (int y = 0; y < bitmap.height; ++y) {
            for (int x = 0; x < bitmap.width; ++x) {
                const float from_x = (float(bitmap.left + x) - left) * step;
                const float from_y = (float(bitmap.top + y) - top) * step;
                const float amount = average(face, glyph, from_x, from_y, step);
                bitmap.coverage[size_t(y) * size_t(bitmap.width) + size_t(x)] = uint8_t(amount + .5f);
            }
        }
        return bitmap;
    }

    static float average(const NameFontFace &face, const NameFontGlyph &glyph, float x, float y, float side) {
        const int first_x = std::max(0, int(std::floor(x))), first_y = std::max(0, int(std::floor(y)));
        const int last_x = std::min(int(glyph.width), int(std::ceil(x + side)));
        const int last_y = std::min(int(glyph.height), int(std::ceil(y + side)));
        float sum = 0;
        for (int row = first_y; row < last_y; ++row) {
            const float tall = std::min(y + side, float(row + 1)) - std::max(y, float(row));
            const uint8_t *ink = face.alpha.data() + size_t(glyph.y + row) * size_t(face.width) + glyph.x;
            for (int column = first_x; column < last_x; ++column) {
                const float wide = std::min(x + side, float(column + 1)) - std::max(x, float(column));
                sum += float(ink[column]) * wide * tall;
            }
        }
        return sum / (side * side);
    }
};

}  // namespace native
