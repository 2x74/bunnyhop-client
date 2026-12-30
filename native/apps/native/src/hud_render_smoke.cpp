// The HUD drawn offscreen in a hidden window: cl_showpos draws its panel over the gameplay HUD, not instead of it,
// flush with the top-right corner at every HUD scale, and the system font's letters are drawn once per size and kept
// until the letter sheet starts over. Exits 77 where no OpenGL 3.3 context is available. A second argument writes each
// showpos frame there as a PPM.
#include "hud.hpp"
#include "settings.hpp"
#include <cmath>
#include <cstdio>
#include <fstream>
#include <memory>
#include <stdexcept>
#include <string>
#include <string_view>
#include <vector>

namespace {
constexpr int frame_width = 1280;
constexpr int frame_height = 720;
constexpr float panel_width_units = 224;
constexpr float panel_height_units = 54;
// Pixels around the panel's edges that rounding may touch.
constexpr int panel_edge_margin_px = 2;

struct Sdl {
    ~Sdl() { SDL_Quit(); }
};

struct Context {
    SDL_GLContext value;

    ~Context() { SDL_GL_DestroyContext(value); }
};

class Target {
public:
    explicit Target(native::Gl &gl) : gl_(gl) {
        gl_.GenFramebuffers(1, &framebuffer_);
        gl_.GenRenderbuffers(1, &color_);
        gl_.BindRenderbuffer(GL_RENDERBUFFER, color_);
        gl_.RenderbufferStorage(GL_RENDERBUFFER, GL_RGBA8, frame_width, frame_height);
        gl_.BindFramebuffer(GL_FRAMEBUFFER, framebuffer_);
        gl_.FramebufferRenderbuffer(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, color_);
        if (gl_.CheckFramebufferStatus(GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE)
            throw std::runtime_error("HUD framebuffer incomplete");
        gl_.Viewport(0, 0, frame_width, frame_height);
    }

    ~Target() {
        gl_.BindFramebuffer(GL_FRAMEBUFFER, 0);
        gl_.DeleteRenderbuffers(1, &color_);
        gl_.DeleteFramebuffers(1, &framebuffer_);
    }

    Target(const Target &) = delete;
    Target &operator=(const Target &) = delete;

private:
    native::Gl &gl_;
    GLuint framebuffer_ = 0;
    GLuint color_ = 0;
};

// Rows from the top of the picture, RGBA.
using Picture = std::vector<unsigned char>;

Picture draw_frame(native::Gl &gl, native::NativeHud &hud, float hud_percent, int show_pos) {
    gl.ClearColor(0, 0, 0, 1);
    gl.Clear(GL_COLOR_BUFFER_BIT);
    BhSnapshot snapshot{};
    snapshot.player.position[0] = 123.5f;
    snapshot.player.velocity[0] = 280;
    BhRunState run{};
    run.status = 1;
    run.seconds = 12.345;
    run.jumps = 17;
    run.strafes = 23;
    run.sync_percent = 91.2;
    hud.draw(
            frame_width,
            frame_height,
            snapshot,
            run,
            BhCmd{},
            "bhop_eazy",
            "autohop",
            "",
            999,
            true,
            true,
            false,
            BhWeaponReport{},
            "",
            std::nullopt,
            std::nullopt,
            true,
            nullptr,
            hud_percent,
            nullptr,
            false,
            "",
            "",
            false,
            -1,
            show_pos
    );
    Picture bottom_up(size_t(frame_width) * frame_height * 4);
    gl.ReadPixels(0, 0, frame_width, frame_height, GL_RGBA, GL_UNSIGNED_BYTE, bottom_up.data());
    if (gl.GetError() != GL_NO_ERROR) throw std::runtime_error("GL error while drawing the HUD");
    Picture picture(bottom_up.size());
    const size_t row_bytes = size_t(frame_width) * 4;
    for (int row = 0; row < frame_height; ++row) {
        const auto *source = &bottom_up[size_t(frame_height - 1 - row) * row_bytes];
        std::copy_n(source, row_bytes, &picture[size_t(row) * row_bytes]);
    }
    return picture;
}

struct PanelBox {
    int left;
    int bottom;
};

// The panel is drawn at 100% HUD size whatever the HUD scale, flush with the top-right corner.
PanelBox panel_box() {
    const float scale = native::HudGeometry(frame_width, frame_height, 100).scale;
    return {int(std::floor(frame_width - panel_width_units * scale)), int(std::ceil(panel_height_units * scale))};
}

bool near_panel(const PanelBox &panel, int x, int y) {
    return x >= panel.left - panel_edge_margin_px && y < panel.bottom + panel_edge_margin_px;
}

const unsigned char *pixel(const Picture &picture, int x, int y) {
    return &picture[(size_t(y) * frame_width + x) * 4];
}

bool lit(const Picture &picture, int x, int y) {
    const auto *p = pixel(picture, x, y);
    return p[0] || p[1] || p[2];
}

void expect(bool condition, const char *message, float hud_percent) {
    if (condition) return;
    char line[160];
    std::snprintf(line, sizeof(line), "%s (HUD scale %.0f%%)", message, hud_percent);
    throw std::runtime_error(line);
}

void save_ppm(const std::filesystem::path &file, const Picture &picture) {
    std::ofstream out(file, std::ios::binary);
    out << "P6\n" << frame_width << ' ' << frame_height << "\n255\n";
    for (size_t i = 0; i < picture.size(); i += 4)
        out.write(reinterpret_cast<const char *>(&picture[i]), 3);
    if (!out) throw std::runtime_error("cannot write " + file.string());
}

void check_scale(native::Gl &gl, native::NativeHud &hud, float hud_percent, const std::filesystem::path &output) {
    const auto without = draw_frame(gl, hud, hud_percent, 0);
    const auto with = draw_frame(gl, hud, hud_percent, 1);
    if (!output.empty()) {
        const auto percent = std::to_string(int(hud_percent));
        save_ppm(output / ("showpos-off-" + percent + ".ppm"), without);
        save_ppm(output / ("showpos-on-" + percent + ".ppm"), with);
    }
    const auto panel = panel_box();
    size_t hud_pixels = 0;
    size_t changed_outside = 0;
    for (int y = 0; y < frame_height; ++y) {
        for (int x = 0; x < frame_width; ++x) {
            if (near_panel(panel, x, y)) continue;
            if (lit(without, x, y)) ++hud_pixels;
            if (!std::equal(pixel(with, x, y), pixel(with, x, y) + 4, pixel(without, x, y))) ++changed_outside;
        }
    }
    std::printf(
            "HUD %.0f%%: %zu HUD pixels outside the panel, %zu changed by cl_showpos\n",
            hud_percent,
            hud_pixels,
            changed_outside
    );
    expect(hud_pixels > 1000, "the HUD drew nothing", hud_percent);
    expect(changed_outside == 0, "cl_showpos changed the HUD outside its panel", hud_percent);
    const int middle_row = panel.bottom / 2;
    expect(lit(with, frame_width - 1, middle_row), "the panel does not reach the right edge", hud_percent);
    expect(lit(with, panel.left + panel_edge_margin_px, middle_row), "the panel's left side is missing", hud_percent);
}

// How often measuring `value` in a new batch asked the system's font for letters. The texts are Japanese, which the
// HUD's own font doesn't have.
uint64_t rasterizations_for(native::NativeHud &hud, std::string_view value, float size) {
    const uint64_t before = hud.rasterizations();
    hud.overlay_begin(frame_width, frame_height, 100);
    hud.overlay_text_width(value, size);
    return hud.rasterizations() - before;
}

void require(bool condition, const char *message) {
    if (!condition) throw std::runtime_error(message);
}

size_t lit_pixels(native::Gl &gl) {
    Picture picture(size_t(frame_width) * frame_height * 4);
    gl.ReadPixels(0, 0, frame_width, frame_height, GL_RGBA, GL_UNSIGNED_BYTE, picture.data());
    size_t count = 0;
    for (size_t i = 0; i < picture.size(); i += 4)
        count += picture[i] > 128;
    return count;
}

// The system's letters are drawn once for each size and kept until the letter sheet is full. The sheet then starts
// over without losing what is on screen.
void check_system_letters(native::Gl &gl, const std::filesystem::path &assets) {
    constexpr float text_size = 12;
    constexpr std::string_view watcher = "\u89b3\u6226\u8005 1";
    native::NativeHud hud(gl, assets);
    hud.preferences(native::default_settings());
    require(rasterizations_for(hud, "Runner 00:12.345", text_size) == 0, "the HUD's own letters asked the system");
    const auto first = rasterizations_for(hud, watcher, text_size);
    if (!first || rasterizations_for(hud, watcher, text_size)) {
        std::printf("No system font draws Japanese here: system letter check skipped\n");
        return;
    }
    require(first == 3, "a line's Japanese letters were not kept one by one");
    require(rasterizations_for(hud, "\u89b3\u8005 27", text_size) == 0, "a kept letter was drawn again");
    require(rasterizations_for(hud, watcher, 2 * text_size) == 3, "another size reused the kept letters");
    gl.ClearColor(0, 0, 0, 1);
    gl.Clear(GL_COLOR_BUFFER_BIT);
    hud.overlay_begin(frame_width, frame_height, 100);
    hud.overlay_text(20, 20, watcher, 40, {1, 1, 1, 1});
    // Far more letters than one sheet holds, all in the frame that shows the first line.
    for (int size = 20; size < 220; ++size)
        hud.overlay_text(20, 100, "\u65b0\u3057\u3044 The quick brown fox 0123456789", float(size), {0, 0, 1, 1});
    hud.overlay_text(20, 600, watcher, 40, {1, 1, 1, 1});
    hud.overlay_end(frame_width, frame_height);
    const size_t both = lit_pixels(gl);
    gl.Clear(GL_COLOR_BUFFER_BIT);
    hud.overlay_begin(frame_width, frame_height, 100);
    hud.overlay_text(20, 600, watcher, 40, {1, 1, 1, 1});
    hud.overlay_end(frame_width, frame_height);
    const size_t one = lit_pixels(gl);
    require(one > 200, "a line drew nothing after the letter sheet started over");
    require(both == 2 * one, "a line was lost or damaged when the letter sheet started over");
    std::printf("System letters: kept one by one, by size, and the sheet starts over cleanly\n");
}

void run_checks(native::Gl &gl, const std::filesystem::path &assets, const std::filesystem::path &output) {
    Target target(gl);
    native::NativeHud hud(gl, assets);
    hud.preferences(native::default_settings());
    for (const float hud_percent : {100.f, 75.f, 150.f})
        check_scale(gl, hud, hud_percent, output);
    check_system_letters(gl, assets);
}
}  // namespace

int main(int argc, char **argv) {
    if (argc != 2 && argc != 3) {
        std::fprintf(stderr, "usage: hud-render-smoke ASSETS [OUTPUT_DIR]\n");
        return 2;
    }
    SDL_SetHint(SDL_HINT_MAC_BACKGROUND_APP, "1");
    if (!SDL_Init(SDL_INIT_VIDEO)) return 77;
    Sdl sdl;
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, 3);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, 3);
    SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK, SDL_GL_CONTEXT_PROFILE_CORE);
    const std::unique_ptr<SDL_Window, decltype(&SDL_DestroyWindow)> window(
            SDL_CreateWindow("HUD offscreen check", 64, 64, SDL_WINDOW_OPENGL | SDL_WINDOW_HIDDEN), SDL_DestroyWindow
    );
    if (!window) return 77;
    Context context{SDL_GL_CreateContext(window.get())};
    if (!context.value) return 77;
    native::Gl gl;
    try {
        gl.load();
    } catch (const std::exception &error) {
        std::fprintf(stderr, "%s\n", error.what());
        return 77;
    }
    try {
        run_checks(gl, argv[1], argc == 3 ? std::filesystem::path(argv[2]) : std::filesystem::path());
    } catch (const std::exception &error) {
        std::fprintf(stderr, "%s\n", error.what());
        return 1;
    }
    return 0;
}
