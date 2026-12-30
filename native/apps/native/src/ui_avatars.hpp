#pragma once
#include "renderer.hpp"
#include <algorithm>
#include <array>
#include <cstdint>
#include <deque>
#include <optional>
#include <span>
#include <string_view>
#include <vector>

// Players' pictures for the game-drawn interface. The menu page loads and decodes them (ui/avatar-feed.ts) and hands
// over small finished squares; here they go into one texture, at most one a frame, so a full room joining costs no
// frame anything.
namespace native {

class UiAvatars {
public:
    // As the page sends them, and as the texture keeps them.
    static constexpr int side_px = 64;
    static constexpr size_t picture_bytes = size_t(side_px) * side_px * 4;
    static constexpr int columns = 8;
    static constexpr size_t capacity = size_t(columns) * columns;
    // Pictures go by a number (avatar_key.hpp); 0 stands for none.
    using Uv = std::array<float, 4>;

    explicit UiAvatars(Gl &gl) : gl_(gl) {}

    ~UiAvatars() {
        if (texture_) gl_.DeleteTextures(1, &texture_);
    }

    UiAvatars(const UiAvatars &) = delete;
    UiAvatars &operator=(const UiAvatars &) = delete;

    // Straight-alpha RGBA, top row first. Anything of another size is ignored.
    void add(uint64_t key, std::span<const uint8_t> pixels) {
        if (!key || pixels.size() != picture_bytes || holds(key)) return;
        if (waiting_.size() >= capacity) waiting_.pop_front();
        waiting_.push_back({key, {pixels.begin(), pixels.end()}});
    }

    // Once a frame, before anything is drawn.
    void upload_next() {
        if (waiting_.empty()) return;
        if (!texture_) create();
        const Picture picture = std::move(waiting_.front());
        waiting_.pop_front();
        const size_t cell = free_cell();
        upload(cell, picture.pixels);
        cells_[cell] = {picture.key, ++uses_};
    }

    // The part of the texture that holds this picture, once it is there.
    std::optional<Uv> find(uint64_t key) {
        if (!key) return std::nullopt;
        for (size_t cell = 0; cell < cells_.size(); ++cell) {
            if (cells_[cell].key != key) continue;
            cells_[cell].used = ++uses_;
            const float left = float(cell % columns), top = float(cell / columns);
            // Half a pixel in, so a neighbour never shows at the edge.
            constexpr float inset = .5f / side_px;
            constexpr float share = 1.f / columns;
            return Uv{
                    (left + inset) * share, (top + inset) * share, (left + 1 - inset) * share, (top + 1 - inset) * share
            };
        }
        return std::nullopt;
    }

    GLuint texture() const { return texture_; }

private:
    struct Picture {
        uint64_t key;
        std::vector<uint8_t> pixels;
    };

    struct Cell {
        uint64_t key = 0;
        uint64_t used = 0;
    };

    // Smaller copies down to 8 pixels, so a small avatar stays smooth.
    static constexpr int levels = 4;

    Gl &gl_;
    GLuint texture_ = 0;
    std::array<Cell, capacity> cells_;
    std::deque<Picture> waiting_;
    uint64_t uses_ = 0;

    bool holds(uint64_t key) const {
        return std::any_of(cells_.begin(), cells_.end(), [&](const Cell &cell) { return cell.key == key; })
               || std::any_of(waiting_.begin(), waiting_.end(), [&](const Picture &one) { return one.key == key; });
    }

    // An empty cell, or the one that was drawn longest ago.
    size_t free_cell() const {
        const auto oldest = std::min_element(cells_.begin(), cells_.end(), [](const Cell &a, const Cell &b) {
            return a.used < b.used;
        });
        return size_t(oldest - cells_.begin());
    }

    void create() {
        gl_.GenTextures(1, &texture_);
        gl_.ActiveTexture(GL_TEXTURE0);
        gl_.BindTexture(GL_TEXTURE_2D, texture_);
        gl_.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR_MIPMAP_LINEAR);
        gl_.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
        gl_.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
        gl_.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
        gl_.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAX_LEVEL, levels - 1);
        for (int level = 0; level < levels; ++level) {
            const int side = (side_px * columns) >> level;
            gl_.TexImage2D(GL_TEXTURE_2D, level, GL_RGBA8, side, side, 0, GL_RGBA, GL_UNSIGNED_BYTE, nullptr);
        }
    }

    void upload(size_t cell, std::vector<uint8_t> pixels) {
        gl_.ActiveTexture(GL_TEXTURE0);
        gl_.BindTexture(GL_TEXTURE_2D, texture_);
        gl_.PixelStorei(GL_UNPACK_ALIGNMENT, 1);
        for (int level = 0, side = side_px; level < levels; ++level, side /= 2) {
            const int left = int(cell % columns) * side, top = int(cell / columns) * side;
            gl_.TexSubImage2D(GL_TEXTURE_2D, level, left, top, side, side, GL_RGBA, GL_UNSIGNED_BYTE, pixels.data());
            halve(pixels, side);
        }
    }

    // Each pixel the average of the four it covers.
    static void halve(std::vector<uint8_t> &pixels, int side) {
        const size_t row = size_t(side) * 4;
        size_t out = 0;
        for (int y = 0; y + 1 < side; y += 2) {
            for (int x = 0; x + 1 < side; x += 2) {
                const size_t at = size_t(y) * row + size_t(x) * 4;
                for (size_t channel = 0; channel < 4; ++channel) {
                    const size_t from = at + channel;
                    const unsigned sum = pixels[from] + pixels[from + 4] + pixels[from + row] + pixels[from + row + 4];
                    pixels[out++] = uint8_t((sum + 2) / 4);
                }
            }
        }
    }
};

}  // namespace native
