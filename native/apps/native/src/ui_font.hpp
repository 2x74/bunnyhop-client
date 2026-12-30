#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <cstring>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <vector>

// The website's interface font (Onest) as outlines, drawn at whatever pixel size the HUD needs. src/export-ui-font.ts
// writes the file.
namespace native {

enum class UiWeight : uint8_t { body, strong, display };  // 500, 650 and 800
constexpr size_t ui_weight_count = 3;

// A letter's coverage; `left` and `top` run from the pen on the baseline to the bitmap's corner, y down.
struct UiGlyphBitmap {
    int width = 0;
    int height = 0;
    int left = 0;
    int top = 0;
    std::vector<uint8_t> coverage;
};

// Exact area coverage of filled outlines: each edge adds what it covers to its cells, and a running sum along the row
// turns that into the filled area. Outlines that overlap (a variable font's do) stay full, not hollow.
class UiCoverage {
    int width_ = 0;
    int height_ = 0;
    std::vector<float> cells_;

    void add(int row, int column, float amount) {
        if (column < width_) cells_[size_t(row) * size_t(width_ + 1) + size_t(std::max(column, 0))] += amount;
    }

    // The part of an edge inside one row, from x0 to x1, `dy` tall (signed by the edge's direction).
    void row_span(int row, float x0, float x1, float dy) {
        const float left = std::min(x0, x1), right = std::max(x0, x1);
        const int first = int(std::floor(left)), last = int(std::ceil(right));
        if (last <= first + 1) {
            const float middle = (left + right) / 2 - float(first);
            add(row, first, dy * (1 - middle));
            add(row, first + 1, dy * middle);
            return;
        }
        const float slope = 1 / (right - left);
        const float inset = left - float(first);
        const float first_area = slope * (1 - inset) * (1 - inset) / 2;
        const float overhang = right - float(last) + 1;
        const float last_area = slope * overhang * overhang / 2;
        add(row, first, dy * first_area);
        if (last == first + 2) {
            add(row, first + 1, dy * (1 - first_area - last_area));
        } else {
            const float second = slope * (1.5f - inset);
            add(row, first + 1, dy * (second - first_area));
            for (int column = first + 2; column < last - 1; ++column)
                add(row, column, dy * slope);
            const float before_last = second + float(last - first - 3) * slope;
            add(row, last - 1, dy * (1 - before_last - last_area));
        }
        add(row, last, dy * last_area);
    }

public:
    UiCoverage(int width, int height) : width_(width), height_(height), cells_(size_t(width + 1) * size_t(height)) {}

    void line(float x0, float y0, float x1, float y1) {
        if (y0 == y1) return;
        const float direction = y0 < y1 ? 1.f : -1.f;
        if (y0 > y1) {
            std::swap(x0, x1);
            std::swap(y0, y1);
        }
        const float slope = (x1 - x0) / (y1 - y0);
        const int first = std::max(0, int(std::floor(y0)));
        const int last = std::min(height_, int(std::ceil(y1)));
        for (int row = first; row < last; ++row) {
            const float from = std::max(y0, float(row)), to = std::min(y1, float(row + 1));
            if (to <= from) continue;
            row_span(row, x0 + (from - y0) * slope, x0 + (to - y0) * slope, (to - from) * direction);
        }
    }

    void curve(float x0, float y0, float bend_x, float bend_y, float x1, float y1) {
        constexpr float flatness_px = .06f;
        const float deviation = std::hypot(x0 - 2 * bend_x + x1, y0 - 2 * bend_y + y1) / 4;
        const int steps = std::clamp(int(std::ceil(std::sqrt(deviation / flatness_px))), 1, 32);
        float from_x = x0, from_y = y0;
        for (int step = 1; step <= steps; ++step) {
            const float t = float(step) / float(steps), rest = 1 - t;
            const float x = rest * rest * x0 + 2 * rest * t * bend_x + t * t * x1;
            const float y = rest * rest * y0 + 2 * rest * t * bend_y + t * t * y1;
            line(from_x, from_y, x, y);
            from_x = x;
            from_y = y;
        }
    }

    std::vector<uint8_t> coverage() const {
        std::vector<uint8_t> result(size_t(width_) * size_t(height_));
        for (int row = 0; row < height_; ++row) {
            float sum = 0;
            for (int column = 0; column < width_; ++column) {
                sum += cells_[size_t(row) * size_t(width_ + 1) + size_t(column)];
                result[size_t(row) * size_t(width_) + size_t(column)] =
                        uint8_t(std::min(std::abs(sum), 1.f) * 255 + .5f);
            }
        }
        return result;
    }
};

class UiFont {
public:
    static constexpr uint16_t no_glyph = 0xffff;
    // Digits all as wide as each other, for numbers that change in place.
    static constexpr char32_t tabular_zero = 0xe000;

    // An empty font (loaded() is false) when the file is missing or damaged: text then uses the system's font.
    static UiFont load(const std::filesystem::path &file) {
        std::ifstream input(file, std::ios::binary);
        const std::vector<uint8_t> bytes{std::istreambuf_iterator<char>(input), {}};
        UiFont font;
        if (!font.read(bytes)) return UiFont{};
        return font;
    }

    bool loaded() const { return !codes_.empty(); }

    uint16_t glyph(char32_t code) const {
        if (code < direct_.size()) return direct_[code];
        const auto found = std::lower_bound(codes_.begin(), codes_.end(), code);
        return found != codes_.end() && *found == code ? uint16_t(found - codes_.begin()) : no_glyph;
    }

    size_t glyph_count() const { return codes_.size(); }

    // In ems.
    float advance(UiWeight weight, uint16_t glyph) const { return faces_[size_t(weight)].advances[glyph]; }

    // In ems; ASCII pairs only.
    float kerning(char32_t left, char32_t right) const {
        if (left < first_kerned_ || left > last_kerned_ || right < first_kerned_ || right > last_kerned_) return 0;
        const size_t columns = last_kerned_ - first_kerned_ + 1;
        return kerning_[(left - first_kerned_) * columns + right - first_kerned_];
    }

    float cap_height() const { return cap_height_; }

    float x_height() const { return x_height_; }

    // A letter with an em of `pixels`, its pen `shift` pixels (0 to 1) right of a whole pixel.
    UiGlyphBitmap draw(UiWeight weight, uint16_t glyph, float pixels, float shift) const {
        UiGlyphBitmap bitmap;
        const Face &face = faces_[size_t(weight)];
        Outline outline{face.outlines.data() + face.offsets[glyph], face.offsets[glyph + 1] - face.offsets[glyph]};
        const Fit fit = fit_heights(pixels);
        float left = 1e9f, right = -1e9f, lowest = 1e9f, highest = -1e9f;
        each_curve(outline, [&](const Curve &curve) {
            for (const auto &[x, y] : curve.points) {
                left = std::min(left, x);
                right = std::max(right, x);
                lowest = std::min(lowest, y);
                highest = std::max(highest, y);
            }
        });
        if (right <= left) return bitmap;
        const float scale = pixels / units_per_em_;
        // A hair of an outline past a pixel's edge gets no row or column of its own.
        constexpr float hair_px = .06f;
        bitmap.left = int(std::floor(left * scale + shift + hair_px));
        bitmap.top = int(std::floor(-fit.height(highest) + hair_px));
        bitmap.width = std::max(1, int(std::ceil(right * scale + shift - hair_px)) - bitmap.left);
        bitmap.height = std::max(1, int(std::ceil(-fit.height(lowest) - hair_px)) - bitmap.top);
        UiCoverage coverage(bitmap.width, bitmap.height);
        const float origin_x = shift - float(bitmap.left), origin_y = -float(bitmap.top);
        each_curve(outline, [&](const Curve &curve) {
            std::array<std::array<float, 2>, 3> at;
            for (size_t i = 0; i < at.size(); ++i)
                at[i] = {curve.points[i][0] * scale + origin_x, origin_y - fit.height(curve.points[i][1])};
            coverage.curve(at[0][0], at[0][1], at[1][0], at[1][1], at[2][0], at[2][1]);
        });
        bitmap.coverage = coverage.coverage();
        return bitmap;
    }

private:
    static constexpr uint32_t magic = 0x46554842;  // "BHUF"
    static constexpr uint32_t version = 1;
    static constexpr float advance_steps = 8;
    static constexpr float kerning_unit = 2;

    struct Face {
        std::vector<float> advances;
        std::vector<uint32_t> offsets;
        std::vector<uint8_t> outlines;
    };

    struct Outline {
        const uint8_t *data;
        size_t bytes;
    };

    struct Curve {
        std::array<std::array<float, 2>, 3> points;
    };

    // Font heights to pixels with the x-height and the capitals on whole pixels: the tops of letters stay crisp, as
    // their bottoms on the baseline do.
    struct Fit {
        float scale, x_height, cap_height, x_pixels, cap_pixels;

        float height(float units) const {
            if (units <= 0) return units * scale;
            if (units <= x_height) return units * x_pixels / x_height;
            if (units <= cap_height)
                return x_pixels + (units - x_height) * (cap_pixels - x_pixels) / (cap_height - x_height);
            return cap_pixels + (units - cap_height) * scale;
        }
    };

    Fit fit_heights(float pixels) const {
        const float x_units = x_height_ * units_per_em_, cap_units = cap_height_ * units_per_em_;
        const float x_pixels = std::max(1.f, std::round(x_height_ * pixels));
        const float cap_pixels = std::max(x_pixels + 1, std::round(cap_height_ * pixels));
        return {pixels / units_per_em_, x_units, cap_units, x_pixels, cap_pixels};
    }

    static int16_t read_i16(const uint8_t *at) { return int16_t(uint16_t(at[0]) | uint16_t(at[1]) << 8); }

    static uint32_t read_u32(const uint8_t *at) {
        return uint32_t(at[0]) | uint32_t(at[1]) << 8 | uint32_t(at[2]) << 16 | uint32_t(at[3]) << 24;
    }

    template <class Visit>
    static void each_curve(Outline outline, const Visit &visit) {
        const uint8_t *at = outline.data, *end = outline.data + outline.bytes;
        const auto next = [&] {
            const float value = at + 2 <= end ? read_i16(at) : 0;
            at += 2;
            return value;
        };
        const int contours = int(next());
        for (int contour = 0; contour < contours; ++contour) {
            const int curves = int(next());
            std::array<float, 2> from{};
            from[0] = next();
            from[1] = next();
            for (int i = 0; i < curves && at < end; ++i) {
                Curve curve;
                curve.points[0] = from;
                for (size_t point = 1; point < 3; ++point) {
                    curve.points[point][0] = next();
                    curve.points[point][1] = next();
                }
                from = curve.points[2];
                visit(curve);
            }
        }
    }

    // Takes the file apart; false when it is cut short or another version.
    bool read(const std::vector<uint8_t> &bytes) {
        constexpr size_t header_bytes = 26;
        if (bytes.size() < header_bytes) return false;
        const uint8_t *at = bytes.data();
        const auto has = [&](size_t count) {
            return size_t(bytes.data() + bytes.size() - at) >= count;
        };
        const auto u16 = [&] {
            at += 2;
            return uint16_t(read_i16(at - 2));
        };
        const auto u32 = [&] {
            at += 4;
            return read_u32(at - 4);
        };
        if (u32() != magic || u32() != version) return false;
        units_per_em_ = float(u16());
        at += 4;  // ascent and descent: the HUD sets its own line heights
        x_height_ = float(u16()) / units_per_em_;
        cap_height_ = float(u16()) / units_per_em_;
        const size_t weights = u16(), glyphs = u16();
        first_kerned_ = u16();
        last_kerned_ = u16();
        const size_t columns = last_kerned_ - first_kerned_ + 1;
        if (weights != ui_weight_count || !glyphs || !has(glyphs * 2 + columns * columns)) return false;
        std::vector<char32_t> codes(glyphs);
        for (auto &code : codes)
            code = u16();
        kerning_.resize(columns * columns);
        for (auto &value : kerning_)
            value = float(int8_t(*at++)) * kerning_unit / units_per_em_;
        for (auto &face : faces_) {
            if (!has(2 + glyphs * 6 + 4)) return false;
            u16();  // the weight's number
            face.advances.resize(glyphs);
            face.offsets.resize(glyphs + 1);
            for (size_t glyph = 0; glyph < glyphs; ++glyph) {
                face.advances[glyph] = float(u16()) / advance_steps / units_per_em_;
                face.offsets[glyph] = u32();
            }
            face.offsets[glyphs] = u32();
            const size_t length = face.offsets[glyphs];
            if (!has(length) || !std::is_sorted(face.offsets.begin(), face.offsets.end())) return false;
            face.outlines.assign(at, at + length);
            at += length;
        }
        codes_ = std::move(codes);
        direct_.fill(no_glyph);
        for (size_t glyph = 0; glyph < codes_.size() && codes_[glyph] < direct_.size(); ++glyph)
            direct_[codes_[glyph]] = uint16_t(glyph);
        return true;
    }

    float units_per_em_ = 1000;
    float x_height_ = .5f;
    float cap_height_ = .7f;
    char32_t first_kerned_ = 0;
    char32_t last_kerned_ = 0;
    std::vector<char32_t> codes_;
    std::array<uint16_t, 0x500> direct_{};  // Latin and Cyrillic, looked up without a search
    std::vector<float> kerning_;
    std::array<Face, ui_weight_count> faces_;
};

}  // namespace native
