#pragma once
#include "medal_picture.hpp"
#include "renderer.hpp"
#include <cstddef>
#include <cstdint>
#include <filesystem>
#include <fstream>
#include <iterator>
#include <system_error>
#include <vector>
#include <zlib.h>

// The drawings of the map medals as one texture: src/export-medals.ts renders them from the website's shapes into
// medals.bin.z.
namespace native {

namespace medal_sheet {
inline constexpr int cell_px = 256;
inline constexpr int columns = 3;
inline constexpr int rows = 2;
inline constexpr size_t bytes = size_t(cell_px) * columns * cell_px * rows * 4;
// A drawing is 24 units wide in a cell of 26, so its outline never meets a neighbour's.
inline constexpr float cell_per_drawing = 26.f / 24;
}  // namespace medal_sheet

// RGBA with its colours already multiplied by their opacity, or nothing when the file is missing or broken.
inline std::vector<uint8_t> load_medal_sheet(const std::filesystem::path &file) {
    constexpr uintmax_t packed_max_bytes = 1024 * 1024;
    std::error_code error;
    const auto size = std::filesystem::file_size(file, error);
    if (error || size > packed_max_bytes) return {};
    std::ifstream stream(file, std::ios::binary);
    const std::vector<char> packed{std::istreambuf_iterator<char>(stream), {}};
    std::vector<uint8_t> pixels(medal_sheet::bytes);
    uLongf length = uLongf(pixels.size());
    const auto *source = reinterpret_cast<const Bytef *>(packed.data());
    if (uncompress(pixels.data(), &length, source, uLong(packed.size())) != Z_OK || length != pixels.size()) return {};
    return pixels;
}

// With smaller copies, so a medal beside a time in a list is as clean as the large one on the finish card.
inline GLuint upload_medal_sheet(Gl &gl, const std::vector<uint8_t> &pixels) {
    if (pixels.size() != medal_sheet::bytes) return 0;
    GLuint texture = 0;
    gl.GenTextures(1, &texture);
    gl.BindTexture(GL_TEXTURE_2D, texture);
    gl.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR_MIPMAP_LINEAR);
    gl.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MAG_FILTER, GL_LINEAR);
    gl.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_S, GL_CLAMP_TO_EDGE);
    gl.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_WRAP_T, GL_CLAMP_TO_EDGE);
    gl.TexImage2D(
            GL_TEXTURE_2D,
            0,
            GL_RGBA8,
            medal_sheet::cell_px * medal_sheet::columns,
            medal_sheet::cell_px * medal_sheet::rows,
            0,
            GL_RGBA,
            GL_UNSIGNED_BYTE,
            pixels.data()
    );
    gl.GenerateMipmap(GL_TEXTURE_2D);
    return texture;
}

}  // namespace native
