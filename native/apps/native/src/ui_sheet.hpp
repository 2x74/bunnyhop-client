#pragma once
#include "renderer.hpp"
#include <algorithm>
#include <array>
#include <cmath>
#include <cstdint>
#include <optional>
#include <vector>

// One texture for every letter on screen, each drawn once at the size it is shown and kept. The red channel is the
// letter, the green one its soft shadow, so text with a shadow needs no second texture.
namespace native {

// A letter's place in the sheet, and where its ink starts from the pen. The shadow reaches `ui_sheet_margin` pixels
// past the ink on every side.
struct UiCell {
    uint16_t x = 0;
    uint16_t y = 0;
    uint16_t width = 0;
    uint16_t height = 0;
    int16_t left = 0;
    int16_t top = 0;
};

constexpr int ui_sheet_margin = 4;

// Fills a texture with boxes in rows of similar height.
class UiShelves {
    struct Shelf {
        int top;
        int height;
        int used;
    };

    std::vector<Shelf> shelves_;
    int width_;
    int height_;
    int bottom_ = 0;

public:
    UiShelves(int width, int height) : width_(width), height_(height) { shelves_.reserve(128); }

    std::optional<std::array<int, 2>> place(int width, int height) {
        constexpr int height_step = 4;
        const int rounded = (height + height_step - 1) / height_step * height_step;
        for (auto &shelf : shelves_) {
            if (shelf.height != rounded || shelf.used + width > width_) continue;
            shelf.used += width;
            return std::array<int, 2>{shelf.used - width, shelf.top};
        }
        if (bottom_ + rounded > height_ || width > width_) return std::nullopt;
        shelves_.push_back({bottom_, rounded, width});
        bottom_ += rounded;
        return std::array<int, 2>{0, shelves_.back().top};
    }

    void clear(int height) {
        shelves_.clear();
        height_ = height;
        bottom_ = 0;
    }
};

class UiSheet {
public:
    static constexpr int width_px = 2048;
    static constexpr int first_height_px = 512;
    static constexpr int largest_height_px = 2048;
    static constexpr int widest_cell_px = 1024;

    explicit UiSheet(Gl &gl) : gl_(gl), shelves_(width_px, first_height_px) {
        cells_.reserve(4096);
        clear();
    }

    ~UiSheet() { gl_.DeleteTextures(1, &texture_); }

    UiSheet(const UiSheet &) = delete;
    UiSheet &operator=(const UiSheet &) = delete;

    GLuint texture() const { return texture_; }

    int height() const { return height_; }

    float texel_height() const { return texel_height_; }

    const UiCell &cell(uint32_t index) const { return cells_[index]; }

    size_t cell_count() const { return cells_.size(); }

    // Adds a letter's coverage. No value when the sheet is full: draw what is pending, grow(), and add it again.
    // `blur` is the shadow's standard deviation in pixels.
    std::optional<uint32_t>
    add(int width, int height, int left, int top, const uint8_t *coverage, size_t stride, size_t step, float blur) {
        width = std::min(width, widest_cell_px - 2 * ui_sheet_margin);
        height = std::min(height, first_height_px - 2 * ui_sheet_margin);
        const int full_width = width + 2 * ui_sheet_margin, full_height = height + 2 * ui_sheet_margin;
        const auto place = shelves_.place(full_width, full_height);
        if (!place) return std::nullopt;
        shade(width, height, coverage, stride, step, blur);
        gl_.ActiveTexture(GL_TEXTURE0);
        gl_.BindTexture(GL_TEXTURE_2D, texture_);
        gl_.PixelStorei(GL_UNPACK_ALIGNMENT, 1);
        gl_.TexSubImage2D(
                GL_TEXTURE_2D,
                0,
                (*place)[0],
                (*place)[1],
                full_width,
                full_height,
                GL_RG,
                GL_UNSIGNED_BYTE,
                pixels_.data()
        );
        cells_.push_back(
                {uint16_t((*place)[0] + ui_sheet_margin),
                 uint16_t((*place)[1] + ui_sheet_margin),
                 uint16_t(width),
                 uint16_t(height),
                 int16_t(left),
                 int16_t(top)}
        );
        return uint32_t(cells_.size() - 1);
    }

    // Starts the sheet over, twice as tall until it reaches its limit. Every cell index is void afterwards.
    void grow() {
        height_ = std::min(height_ * 2, largest_height_px);
        texel_height_ = 1.f / float(height_);
        clear();
    }

private:
    Gl &gl_;
    GLuint texture_ = 0;
    int height_ = first_height_px;
    float texel_height_ = 1.f / float(first_height_px);
    UiShelves shelves_;
    std::vector<UiCell> cells_;
    std::vector<uint8_t> pixels_;
    std::vector<float> blurred_;

    void clear() {
        shelves_.clear(height_);
        cells_.clear();
        // Index 0 stands for a letter without ink, such as a space.
        cells_.push_back({});
        if (!texture_) gl_.GenTextures(1, &texture_);
        gl_.ActiveTexture(GL_TEXTURE0);
        gl_.BindTexture(GL_TEXTURE_2D, texture_);
        gl_.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
        gl_.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
        gl_.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
        gl_.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
        gl_.TexImage2D(GL_TEXTURE_2D, 0, GL_RG8, width_px, height_, 0, GL_RG, GL_UNSIGNED_BYTE, nullptr);
    }

    // The cell's pixels with its margin: the letter in red and the letter blurred in green.
    void shade(int width, int height, const uint8_t *coverage, size_t stride, size_t step, float blur) {
        constexpr int reach = ui_sheet_margin;
        // Blurring thins small letters' shadows below what they need on a bright wall.
        constexpr float strength = 1.6f;
        const int full_width = width + 2 * reach, full_height = height + 2 * reach;
        pixels_.assign(size_t(full_width) * size_t(full_height) * 2, 0);
        blurred_.assign(size_t(full_width) * size_t(full_height), 0);
        std::array<float, reach + 1> kernel{};
        float total = 0;
        for (int i = 0; i <= reach; ++i) {
            kernel[size_t(i)] = std::exp(-float(i * i) / (2 * blur * blur));
            total += kernel[size_t(i)] * (i ? 2.f : 1.f);
        }
        const auto weight = [&](int distance) {
            return kernel[size_t(std::abs(distance))] / total;
        };
        for (int y = 0; y < height; ++y) {
            const uint8_t *row = coverage + size_t(y) * stride;
            float *across = blurred_.data() + size_t(y + reach) * size_t(full_width);
            for (int x = 0; x < width; ++x) {
                const uint8_t ink = row[size_t(x) * step];
                pixels_[(size_t(y + reach) * size_t(full_width) + size_t(x + reach)) * 2] = ink;
                if (!ink) continue;
                for (int offset = -reach; offset <= reach; ++offset)
                    across[x + reach + offset] += float(ink) * weight(offset);
            }
        }
        for (int y = 0; y < full_height; ++y) {
            for (int x = 0; x < full_width; ++x) {
                float sum = 0;
                for (int offset = -reach; offset <= reach; ++offset) {
                    const int from = y + offset;
                    if (from < reach || from >= reach + height) continue;
                    sum += blurred_[size_t(from) * size_t(full_width) + size_t(x)] * weight(offset);
                }
                pixels_[(size_t(y) * size_t(full_width) + size_t(x)) * 2 + 1] =
                        uint8_t(std::min(sum * strength, 255.f) + .5f);
            }
        }
    }
};

}  // namespace native
