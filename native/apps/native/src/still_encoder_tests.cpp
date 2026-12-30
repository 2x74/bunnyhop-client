// The menu still and PB screenshot encoder: the PNG it makes and which requests survive.
#include "still_encoder.hpp"
#ifdef NDEBUG
#undef NDEBUG
#endif
#include <cassert>
#include <chrono>
#include <cstdio>
#include <cstring>

namespace {
using Purpose = native::StillEncoder::Purpose;
using Clock = std::chrono::steady_clock;

native::BackbufferPixels gradient(int width, int height) {
    native::BackbufferPixels pixels{width, height, std::vector<unsigned char>(size_t(width) * height * 3)};
    for (size_t i = 0; i < pixels.rgb.size(); ++i) {
        pixels.rgb[i] = (unsigned char)(i * 7 % 251);
    }
    return pixels;
}

// Waits for the worker to settle the purpose, then takes what it left.
std::optional<native::StillEncoder::Still> settle(native::StillEncoder &encoder, Purpose purpose) {
    const auto deadline = Clock::now() + std::chrono::seconds(20);
    for (;;) {
        if (auto still = encoder.take(purpose)) return still;
        if (!encoder.waiting(purpose)) return std::nullopt;
        assert(Clock::now() < deadline);
        std::this_thread::sleep_for(std::chrono::milliseconds(1));
    }
}

uint32_t big_endian(const std::string &bytes, size_t at) {
    uint32_t value = 0;
    for (size_t i = 0; i < 4; ++i) {
        value = value << 8 | uint8_t(bytes[at + i]);
    }
    return value;
}

void encodes_a_known_frame() {
    // 2x2: GL rows are bottom-up, so the PNG's first row is the second GL row.
    const native::BackbufferPixels pixels{2, 2, {1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12}};
    const std::string png = native::encode_backbuffer_png(pixels.rgb, 2, 2);
    assert(png.compare(0, 8, "\x89PNG\r\n\x1a\n", 8) == 0);
    assert(png.compare(12, 4, "IHDR") == 0 && big_endian(png, 16) == 2 && big_endian(png, 20) == 2);
    const size_t idat = 33;
    assert(png.compare(idat + 4, 4, "IDAT") == 0);
    const uint32_t compressed = big_endian(png, idat);
    std::array<unsigned char, 14> rows{};
    uLongf size = rows.size();
    const auto *data = reinterpret_cast<const Bytef *>(png.data() + idat + 8);
    assert(uncompress(rows.data(), &size, data, compressed) == Z_OK && size == rows.size());
    // The second row is stored as its difference from the first (PNG's "up" filter): 6 less, in every byte.
    const std::array<unsigned char, 14> expected{0, 7, 8, 9, 10, 11, 12, 2, 250, 250, 250, 250, 250, 250};
    assert(rows == expected);

    native::StillEncoder encoder;
    encoder.submit(Purpose::backdrop, pixels, "bhop_eazy");
    const auto still = settle(encoder, Purpose::backdrop);
    assert(still && still->error.empty() && still->tag == "bhop_eazy");
    assert(still->png == png);
    assert(still->data_uri == "data:image/png;base64," + native::base64(png));
}

void screenshots_match_the_main_thread_encode() {
    const auto pixels = gradient(1280, 720);
    const std::string direct = native::encode_backbuffer_png(pixels.rgb, pixels.width, pixels.height);
    native::StillEncoder encoder;
    encoder.submit(Purpose::screenshot, pixels, "replay-1");
    const auto still = settle(encoder, Purpose::screenshot);
    assert(still && still->tag == "replay-1" && still->png == direct && still->data_uri.empty());
}

void a_newer_request_supersedes_an_older_one() {
    native::StillEncoder encoder;
    encoder.submit(Purpose::backdrop, gradient(2560, 1440), "first");
    encoder.submit(Purpose::backdrop, gradient(64, 36), "second");
    const auto still = settle(encoder, Purpose::backdrop);
    assert(still && still->tag == "second");
    assert(!settle(encoder, Purpose::backdrop));
}

void cancelled_requests_are_dropped() {
    native::StillEncoder encoder;
    encoder.submit(Purpose::backdrop, gradient(2560, 1440), "closed menu");
    encoder.cancel(Purpose::backdrop);
    assert(!settle(encoder, Purpose::backdrop));
}

void purposes_do_not_supersede_each_other() {
    native::StillEncoder encoder;
    encoder.submit(Purpose::screenshot, gradient(640, 360), "replay-2");
    encoder.submit(Purpose::backdrop, gradient(640, 360), "bhop_arcane");
    const auto backdrop = settle(encoder, Purpose::backdrop);
    const auto screenshot = settle(encoder, Purpose::screenshot);
    assert(backdrop && backdrop->tag == "bhop_arcane");
    assert(screenshot && screenshot->tag == "replay-2");
}

void an_empty_frame_is_an_empty_still() {
    native::StillEncoder encoder;
    encoder.submit(Purpose::screenshot, {}, "replay-3");
    const auto still = settle(encoder, Purpose::screenshot);
    assert(still && still->png.empty() && still->error.empty());
}

void shutdown_joins_a_running_encode() {
    native::StillEncoder encoder;
    encoder.submit(Purpose::backdrop, gradient(3840, 2160), "quitting");
}

// What moved off the main thread, for the record: the box filter, zlib and base64 of a 1440p frame of noise, which
// compresses worse than any game frame.
void report_encode_time() {
    native::BackbufferPixels pixels{2560, 1440, std::vector<unsigned char>(size_t(2560) * 1440 * 3)};
    uint32_t state = 2463534242u;
    for (auto &channel : pixels.rgb) {
        state ^= state << 13;
        state ^= state >> 17;
        state ^= state << 5;
        channel = (unsigned char)state;
    }
    const auto start = Clock::now();
    const std::string png = native::encode_backbuffer_png(pixels.rgb, pixels.width, pixels.height);
    const std::string uri = "data:image/png;base64," + native::base64(png);
    const double ms = std::chrono::duration<double, std::milli>(Clock::now() - start).count();
    std::printf("1440p still: %.1f ms to encode %zu bytes\n", ms, uri.size());
}
}  // namespace

int main() {
    encodes_a_known_frame();
    screenshots_match_the_main_thread_encode();
    a_newer_request_supersedes_an_older_one();
    cancelled_requests_are_dropped();
    purposes_do_not_supersede_each_other();
    an_empty_frame_is_an_empty_still();
    shutdown_joins_a_running_encode();
    report_encode_time();
    std::puts("still encoder: encode, supersede, cancel and shutdown passed");
    return 0;
}
