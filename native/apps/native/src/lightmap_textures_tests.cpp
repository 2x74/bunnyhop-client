// The two lightmap textures against a recording GL: after every change the texture drawn with holds the whole atlas,
// a change never writes the texture the frame before drew with, and only the first change can make a texture.
#include "lightmap_textures.hpp"
#include <algorithm>
#include <cassert>
#include <cstdint>
#include <map>
#include <random>
#include <vector>

namespace {

constexpr uint32_t atlas_width = 64, atlas_height = 48;
constexpr size_t bytes_per_texel = 4;

struct RecordingGl {
    GLuint bound = 0;
    GLint row_length = 0;
    int writes = 0;
    std::map<GLuint, std::vector<uint8_t>> textures;

    void ActiveTexture(GLenum unit) { assert(unit == GL_TEXTURE1); }

    void BindTexture(GLenum, GLuint name) { bound = name; }

    void PixelStorei(GLenum name, GLint value) {
        if (name == GL_UNPACK_ROW_LENGTH) row_length = value;
    }

    void
    TexSubImage2D(GLenum, GLint, GLint x, GLint y, GLsizei width, GLsizei height, GLenum, GLenum, const void *data) {
        assert(row_length == GLint(atlas_width));
        assert(x >= 0 && y >= 0 && x + width <= GLint(atlas_width) && y + height <= GLint(atlas_height));
        auto &texels = textures.at(bound);
        const auto *source = static_cast<const uint8_t *>(data);
        for (GLsizei row = 0; row < height; ++row) {
            const size_t offset = size_t(row) * row_length * bytes_per_texel;
            const size_t target = (size_t(y + row) * atlas_width + x) * bytes_per_texel;
            std::copy_n(source + offset, size_t(width) * bytes_per_texel, texels.begin() + target);
        }
        ++writes;
    }
};

using Textures = native::LightmapTextures<RecordingGl>;

BhImage image_of(const std::vector<uint8_t> &atlas) {
    return BhImage{atlas.data(), atlas.size(), atlas_width, atlas_height};
}

// Changes a few random blocks of the atlas and returns them as rectangles, sometimes none (a model-only style).
std::vector<uint32_t> change_blocks(std::vector<uint8_t> &atlas, std::mt19937 &random) {
    std::vector<uint32_t> rects;
    const int blocks = int(random() % 5);
    for (int block = 0; block < blocks; ++block) {
        const uint32_t width = 1 + random() % 9, height = 1 + random() % 7;
        const uint32_t x = random() % (atlas_width - width + 1), y = random() % (atlas_height - height + 1);
        for (uint32_t row = y; row < y + height; ++row)
            for (uint32_t texel = x; texel < x + width; ++texel)
                atlas[(size_t(row) * atlas_width + texel) * bytes_per_texel + random() % 3] = uint8_t(random());
        rects.insert(rects.end(), {x, y, width, height});
    }
    return rects;
}

void every_change_reaches_the_drawn_texture_without_touching_the_last_one(bool warm) {
    std::mt19937 random(12345);
    std::vector<uint8_t> atlas(size_t(atlas_width) * atlas_height * bytes_per_texel);
    for (auto &byte : atlas)
        byte = uint8_t(random());
    RecordingGl gl;
    GLuint next_name = 7;
    gl.textures[next_name] = atlas;
    Textures textures(gl);
    const auto loaded = next_name;
    if (warm) gl.textures[++next_name] = atlas;
    textures.reset(loaded, warm ? next_name : 0);
    int created = 0;
    const auto create_texture = [&](const BhImage &image) {
        ++created;
        gl.textures[++next_name].assign(image.rgba, image.rgba + image.byte_count);
        return next_name;
    };
    for (int change = 0; change < 2000; ++change) {
        const GLuint drawn_before = textures.drawn();
        const auto texels_before = gl.textures.at(drawn_before);
        const int writes_before = gl.writes;
        const auto rects = change_blocks(atlas, random);
        const uint64_t bytes = textures.update(image_of(atlas), rects, create_texture);
        if (rects.empty()) {
            assert(bytes == 0 && gl.writes == writes_before && textures.drawn() == drawn_before);
            continue;
        }
        assert(textures.drawn() != drawn_before);
        // The frame before drew with drawn_before: nothing may have written it.
        assert(gl.textures.at(drawn_before) == texels_before);
        assert(gl.textures.at(textures.drawn()) == atlas);
        assert(gl.textures.size() == 2);
        assert(bytes > 0);
        // Alternate abrupt switches with long enough gaps to catch up the spare.
        const int idle = change % 7;
        for (int i = 0; i < idle; ++i) {
            if (!textures.repair_due()) continue;
            assert(i == 3);
            const auto drawn = textures.drawn();
            assert(textures.repair(image_of(atlas)) > 0);
            assert(textures.drawn() == drawn);
            assert(gl.textures.at(drawn_before) == atlas);
            assert(gl.textures.at(drawn) == atlas);
            assert(!textures.repair_due());
        }
    }
    assert(created == (warm ? 0 : 1));
}

void maps_without_switched_lights_keep_one_texture() {
    RecordingGl gl;
    gl.textures[3] = std::vector<uint8_t>(size_t(atlas_width) * atlas_height * bytes_per_texel, 9);
    Textures textures(gl);
    textures.reset(3);
    const std::vector<uint8_t> atlas = gl.textures[3];
    const auto never = [](const BhImage &) -> GLuint {
        assert(false);
        return 0;
    };
    assert(textures.update(image_of(atlas), {}, never) == 0);
    assert(textures.drawn() == 3 && gl.writes == 0);
    assert(!textures.repair_due());
    // A new map starts again from its loaded texture.
    textures.reset(5);
    assert(textures.drawn() == 5);
}

}  // namespace

int main() {
    every_change_reaches_the_drawn_texture_without_touching_the_last_one(false);
    every_change_reaches_the_drawn_texture_without_touching_the_last_one(true);
    maps_without_switched_lights_keep_one_texture();
}
