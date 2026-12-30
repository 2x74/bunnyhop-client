#pragma once
#include <zlib.h>
#include <algorithm>
#include <array>
#include <cstdint>
#include <span>
#include <stdexcept>
#include <string>
#include <vector>

namespace native {

// A frame read back from GL: tightly packed RGB, rows bottom-up.
struct BackbufferPixels {
    int width = 0, height = 0;
    std::vector<unsigned char> rgb;
};

namespace png_detail {
// Which source columns or rows each output one covers: output i takes from edges[i] up to edges[i + 1].
inline std::vector<int> box_edges(int from, int to) {
    std::vector<int> edges(size_t(to) + 1);
    for (int i = 0; i <= to; ++i)
        edges[size_t(i)] = int(double(from) * i / to);
    return edges;
}

// PNG rows, top down: a filter byte, then RGB, each row as its difference from the one above. That packs much better
// than the plain picture at the fastest setting.
inline std::vector<unsigned char>
boxed_rows(std::span<const unsigned char> pixels, int width, int height, int out_width, int out_height) {
    constexpr unsigned char filter_none = 0, filter_up = 2;
    const auto columns = box_edges(width, out_width), lines = box_edges(height, out_height);
    const size_t stride = size_t(out_width) * 3;
    std::vector<unsigned char> rows((stride + 1) * size_t(out_height));
    std::vector<unsigned char> above(stride), line(stride);
    std::vector<unsigned> sums(stride);
    for (int y = 0; y < out_height; ++y) {
        // GL rows run bottom up.
        const int first = lines[size_t(out_height - 1 - y)], last = lines[size_t(out_height - y)];
        std::fill(sums.begin(), sums.end(), 0u);
        for (int source = first; source < last; ++source) {
            const unsigned char *from = pixels.data() + size_t(source) * size_t(width) * 3;
            for (int x = 0; x < out_width; ++x) {
                unsigned *sum = sums.data() + size_t(x) * 3;
                for (int column = columns[size_t(x)]; column < columns[size_t(x) + 1]; ++column) {
                    const unsigned char *pixel = from + size_t(column) * 3;
                    sum[0] += pixel[0];
                    sum[1] += pixel[1];
                    sum[2] += pixel[2];
                }
            }
        }
        for (int x = 0; x < out_width; ++x) {
            const auto count = unsigned((columns[size_t(x) + 1] - columns[size_t(x)]) * (last - first));
            for (size_t part = size_t(x) * 3; part < size_t(x) * 3 + 3; ++part)
                line[part] = (unsigned char)(sums[part] / count);
        }
        unsigned char *row = rows.data() + size_t(y) * (stride + 1);
        row[0] = y ? filter_up : filter_none;
        for (size_t i = 0; i < stride; ++i)
            row[i + 1] = (unsigned char)(line[i] - above[i]);
        std::swap(above, line);
    }
    return rows;
}
}  // namespace png_detail

// A read-back frame as a small PNG: box-filtered to fit 960x540 (or `fit`), halved again until its data URI fits
// `max_uri_bytes`. Pure CPU, safe on any thread. Quick rather than small: the pause menu waits for its picture.
inline std::string encode_backbuffer_png(
        std::span<const unsigned char> pixels,
        int width,
        int height,
        size_t max_uri_bytes = 2000000,
        std::array<int, 2> fit = {960, 540}
) {
    if (width <= 0 || height <= 0 || pixels.size() != size_t(width) * height * 3) return {};
    double scale = std::min({1.0, double(fit[0]) / width, double(fit[1]) / height});
    for (;;) {
        const int w = std::max(1, int(width * scale)), h = std::max(1, int(height * scale));
        const auto rows = png_detail::boxed_rows(pixels, width, height, w, h);
        uLongf bytes = compressBound(uLong(rows.size()));
        std::string compressed(bytes, '\0');
        if (compress2(
                    reinterpret_cast<Bytef *>(compressed.data()), &bytes, rows.data(), uLong(rows.size()), Z_BEST_SPEED
            )
            != Z_OK)
            throw std::runtime_error("Backdrop PNG compression failed");
        compressed.resize(bytes);
        auto integer = [](std::string &s, uint32_t n) {
            for (int shift : {24, 16, 8, 0})
                s.push_back(char(n >> shift));
        };
        std::string png("\x89PNG\r\n\x1a\n", 8);
        auto chunk = [&](const char *kind, const std::string &data) {
            integer(png, uint32_t(data.size()));
            const size_t start = png.size();
            png.append(kind, 4);
            png += data;
            integer(png,
                    uint32_t(crc32(0, reinterpret_cast<const Bytef *>(png.data() + start), uInt(4 + data.size()))));
        };
        std::string header;
        integer(header, w);
        integer(header, h);
        header.append("\x08\x02\0\0\0", 5);
        chunk("IHDR", header);
        chunk("IDAT", compressed);
        chunk("IEND", {});
        // "data:image/png;base64," + base64.
        if (22 + (png.size() + 2) / 3 * 4 <= max_uri_bytes) return png;
        if (w <= 160) throw std::runtime_error("Backdrop PNG exceeds its size limit");
        scale *= .5;
    }
}

}  // namespace native
