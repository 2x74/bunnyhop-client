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

// A read-back frame as a small PNG: box-filtered to fit 960x540 (or `fit`), halved
// again until its data URI fits `max_uri_bytes`. Pure CPU, safe on any thread.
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
        std::vector<unsigned char> rows(size_t(w * 3 + 1) * h);
        for (int y = 0; y < h; ++y) {
            // PNG rows run top-down; GL rows bottom-up.
            const int y0 = int(double(height) * (h - 1 - y) / h),
                      y1 = std::max(y0 + 1, int(double(height) * (h - y) / h));
            for (int x = 0; x < w; ++x) {
                const int x0 = int(double(width) * x / w), x1 = std::max(x0 + 1, int(double(width) * (x + 1) / w));
                unsigned sum[3] = {}, n = 0;
                for (int sy = y0; sy < y1 && sy < height; ++sy)
                    for (int sx = x0; sx < x1 && sx < width; ++sx, ++n)
                        for (int k = 0; k < 3; ++k)
                            sum[k] += pixels[(size_t(sy) * width + sx) * 3 + k];
                for (int k = 0; k < 3; ++k)
                    rows[size_t(y) * (w * 3 + 1) + 1 + x * 3 + k] = (unsigned char)(n ? sum[k] / n : 0);
            }
        }
        uLongf bytes = compressBound(uLong(rows.size()));
        std::string compressed(bytes, '\0');
        if (compress2(reinterpret_cast<Bytef *>(compressed.data()), &bytes, rows.data(), uLong(rows.size()), 6) != Z_OK)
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
