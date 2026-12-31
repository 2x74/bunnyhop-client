#pragma once
// Map logic that switches lights rewrites parts of the lightmap atlas while the map runs. Writing them into the
// texture the frame before still draws with made the driver wait for the GPU to finish that frame (2-4 ms on a busy
// frame). A change goes into a second texture instead, the one the frames before that drew with, and the world draws
// with that one from then on. The spare then needs the same rectangles before its next use.
// A spare supplied at load already matches the first texture. Otherwise make it on the first change.
#include "bunnyhop_native.h"
#include <SDL3/SDL_opengl.h>
#include <cstddef>
#include <cstdint>
#include <span>
#include <utility>
#include <vector>

namespace native {

template <class Gl>
class LightmapTextures {
public:
    static constexpr size_t values_per_rect = 4;
    static constexpr size_t bytes_per_texel = 4;

    explicit LightmapTextures(Gl &gl) : gl_(gl) {}

    // The texture made from the whole atlas when the map loaded.
    void reset(GLuint loaded, GLuint spare = 0) {
        drawn_ = loaded;
        spare_ = spare;
        spare_delay_ = 0;
        spare_missing_.clear();
    }

    // The texture to draw the world with.
    GLuint drawn() const { return drawn_; }

    // A few ordinary draws leave the old texture idle. Catch it up so the next switch only uploads its own
    // change. If another switch comes first, update() still handles both sets of rectangles together.
    bool repair_due() {
        if (spare_missing_.empty()) return false;
        if (!spare_delay_) return true;
        --spare_delay_;
        return false;
    }

    uint64_t repair(const BhImage &atlas) {
        if (spare_missing_.empty()) return 0;
        gl_.ActiveTexture(GL_TEXTURE1);
        const auto bytes = upload_to_spare(atlas, {});
        gl_.BindTexture(GL_TEXTURE_2D, drawn_);
        spare_missing_.clear();
        return bytes;
    }

    // Takes a change of the atlas, given as (x, y, width, height) rectangles. `create_texture(atlas)` makes a texture
    // from the whole atlas on the active unit (GL_TEXTURE1); it is called once if there was no spare. The caller
    // owns what it returns.
    // Returns the bytes uploaded.
    template <class CreateTexture>
    uint64_t update(const BhImage &atlas, std::span<const uint32_t> rects, CreateTexture &&create_texture) {
        if (rects.empty()) return 0;
        constexpr unsigned draws_before_repair = 3;
        spare_delay_ = draws_before_repair;
        gl_.ActiveTexture(GL_TEXTURE1);
        if (!spare_) {
            spare_ = std::exchange(drawn_, create_texture(atlas));
            spare_missing_.assign(rects.begin(), rects.end());
            return uint64_t(atlas.width) * atlas.height * bytes_per_texel;
        }
        const auto bytes = upload_to_spare(atlas, rects);
        std::swap(drawn_, spare_);
        spare_missing_.assign(rects.begin(), rects.end());
        return bytes;
    }

private:
    uint64_t upload_to_spare(const BhImage &atlas, std::span<const uint32_t> rects) {
        gl_.BindTexture(GL_TEXTURE_2D, spare_);
        gl_.PixelStorei(GL_UNPACK_ALIGNMENT, 1);
        gl_.PixelStorei(GL_UNPACK_ROW_LENGTH, GLint(atlas.width));
        const uint64_t bytes = upload(atlas, spare_missing_) + upload(atlas, rects);
        gl_.PixelStorei(GL_UNPACK_ROW_LENGTH, 0);
        return bytes;
    }

    uint64_t upload(const BhImage &atlas, std::span<const uint32_t> rects) {
        uint64_t bytes = 0;
        for (size_t at = 0; at + values_per_rect <= rects.size(); at += values_per_rect) {
            const uint32_t x = rects[at], y = rects[at + 1], width = rects[at + 2], height = rects[at + 3];
            const auto *first = atlas.rgba + (size_t(y) * atlas.width + x) * bytes_per_texel;
            gl_.TexSubImage2D(
                    GL_TEXTURE_2D,
                    0,
                    GLint(x),
                    GLint(y),
                    GLsizei(width),
                    GLsizei(height),
                    GL_RGBA,
                    GL_UNSIGNED_BYTE,
                    first
            );
            bytes += uint64_t(width) * height * bytes_per_texel;
        }
        return bytes;
    }

    unsigned spare_delay_ = 0;
    Gl &gl_;
    GLuint drawn_ = 0;
    GLuint spare_ = 0;
    // The rectangles the spare texture lacks besides the next change: those of the change that made it the spare.
    std::vector<uint32_t> spare_missing_;
};

}  // namespace native
