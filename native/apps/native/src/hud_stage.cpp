// The HUD offscreen, without a map or the menu. `bench` times its scenes on the processor and the graphics card,
// `clip` writes a scene at 60 frames a second as raw RGB for ffmpeg, `pictures` writes the presentation smoke's set.
#include "hud.hpp"
#include "hud_smoke.hpp"
#include "hud_stage_panels.hpp"
#include "settings.hpp"
#include <algorithm>
#include <chrono>
#include <cstdio>
#include <fstream>
#include <functional>
#include <memory>
#include <stdexcept>
#include <string>
#include <vector>

namespace {
using Json = nlohmann::json;
using Clock = std::chrono::steady_clock;
constexpr float hud_percent = 100;

struct Sdl {
    ~Sdl() { SDL_Quit(); }
};

struct Context {
    SDL_GLContext value;

    ~Context() { SDL_GL_DestroyContext(value); }
};

class Target {
public:
    Target(native::Gl &gl, int width, int height) : gl_(gl) {
        gl_.GenFramebuffers(1, &framebuffer_);
        gl_.GenRenderbuffers(1, &color_);
        gl_.BindRenderbuffer(GL_RENDERBUFFER, color_);
        gl_.RenderbufferStorage(GL_RENDERBUFFER, GL_RGBA8, width, height);
        gl_.BindFramebuffer(GL_FRAMEBUFFER, framebuffer_);
        gl_.FramebufferRenderbuffer(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_RENDERBUFFER, color_);
        if (gl_.CheckFramebufferStatus(GL_FRAMEBUFFER) != GL_FRAMEBUFFER_COMPLETE)
            throw std::runtime_error("HUD framebuffer incomplete");
        gl_.Viewport(0, 0, width, height);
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

// A screenshot behind the HUD (binary PPM of the stage's size), or a plain dark one.
class Backdrop {
public:
    Backdrop(native::Gl &gl, const std::string &file, int width, int height) : gl_(gl), width_(width), height_(height) {
        if (file.empty()) return;
        std::ifstream input(file, std::ios::binary);
        std::string kind;
        int picture_width = 0, picture_height = 0, most = 0;
        input >> kind >> picture_width >> picture_height >> most;
        input.get();
        std::vector<char> pixels(size_t(width) * size_t(height) * 3);
        input.read(pixels.data(), std::streamsize(pixels.size()));
        if (kind != "P6" || picture_width != width || picture_height != height || !input)
            throw std::runtime_error("The backdrop is not a PPM of the stage's size");
        gl_.GenTextures(1, &texture_);
        gl_.BindTexture(GL_TEXTURE_2D, texture_);
        gl_.TexParameteri(GL_TEXTURE_2D, GL_TEXTURE_MIN_FILTER, GL_LINEAR);
        gl_.PixelStorei(GL_UNPACK_ALIGNMENT, 1);
        gl_.TexImage2D(GL_TEXTURE_2D, 0, GL_RGB8, width, height, 0, GL_RGB, GL_UNSIGNED_BYTE, pixels.data());
        gl_.GenFramebuffers(1, &framebuffer_);
        gl_.BindFramebuffer(GL_READ_FRAMEBUFFER, framebuffer_);
        gl_.FramebufferTexture2D(GL_READ_FRAMEBUFFER, GL_COLOR_ATTACHMENT0, GL_TEXTURE_2D, texture_, 0);
    }

    ~Backdrop() {
        if (framebuffer_) gl_.DeleteFramebuffers(1, &framebuffer_);
        if (texture_) gl_.DeleteTextures(1, &texture_);
    }

    Backdrop(const Backdrop &) = delete;
    Backdrop &operator=(const Backdrop &) = delete;

    void draw() {
        gl_.ClearColor(.12f, .13f, .16f, 1);
        gl_.Clear(GL_COLOR_BUFFER_BIT | GL_DEPTH_BUFFER_BIT);
        if (!framebuffer_) return;
        GLint target = 0;
        gl_.GetIntegerv(GL_DRAW_FRAMEBUFFER_BINDING, &target);
        gl_.BindFramebuffer(GL_READ_FRAMEBUFFER, framebuffer_);
        // The picture's first row is its top, the framebuffer's its bottom.
        gl_.BlitFramebuffer(0, 0, width_, height_, 0, height_, width_, 0, GL_COLOR_BUFFER_BIT, GL_NEAREST);
        gl_.BindFramebuffer(GL_READ_FRAMEBUFFER, GLuint(target));
    }

private:
    native::Gl &gl_;
    GLuint texture_ = 0;
    GLuint framebuffer_ = 0;
    int width_;
    int height_;
};

// A graphics timer; the queries aren't among the functions the game itself uses.
class GpuTimer {
public:
    GpuTimer() {
        load(generate_, "glGenQueries");
        load(begin_, "glBeginQuery");
        load(end_, "glEndQuery");
        load(result_, "glGetQueryObjectui64v");
        generate_(1, &query_);
    }

    void begin() { begin_(GL_TIME_ELAPSED, query_); }

    double end_ms() {
        end_(GL_TIME_ELAPSED);
        GLuint64 nanoseconds = 0;
        result_(query_, GL_QUERY_RESULT, &nanoseconds);
        return double(nanoseconds) / 1e6;
    }

private:
    template <class Function>
    static void load(Function &function, const char *name) {
        function = reinterpret_cast<Function>(SDL_GL_GetProcAddress(name));
        if (!function) throw std::runtime_error(std::string("Missing ") + name);
    }

    void(APIENTRY *generate_)(GLsizei, GLuint *) = nullptr;
    void(APIENTRY *begin_)(GLenum, GLuint) = nullptr;
    void(APIENTRY *end_)(GLenum) = nullptr;
    void(APIENTRY *result_)(GLuint, GLenum, GLuint64 *) = nullptr;
    GLuint query_ = 0;
};

constexpr std::array<std::string_view, 16> player_names = {
        "Glowy",
        "NativeBun",
        "tuxedo_cat",
        "Сова",
        "Marigold",
        "pixel",
        "hopscotch",
        "Лиса",
        "velvet",
        "sideways_sam",
        "Juniper",
        "kettle",
        "観戦者",
        "Mochi",
        "northwind",
        "A name of twenty-four ch"
};

// A room's players as the menu sends them.
Json board_row(size_t index, double epoch_ms) {
    constexpr std::array<const char *, 4> ranks = {"#ffd45e", "#66b3ff", "#5ee08a", "#c477ff"};
    constexpr std::array<const char *, 4> rank_names = {"Hopper", "Adept", "Legend", "Rookie"};
    constexpr std::array<const char *, 5> countries = {"us", "de", "", "jp", "br"};
    std::string name(player_names[index % player_names.size()]);
    if (index >= player_names.size()) name += " " + std::to_string(index);
    Json row = {
            {"slot", index},
            {"name", name},
            {"style", index % 5 == 3 ? "sideways" : "autohop"},
            {"pb", 14.2 + double(index) * .73},
            {"ping", 18 + index * 7 % 90},
            {"rank", {{"name", rank_names[index % 4]}, {"color", ranks[index % 4]}}},
            {"country", countries[index % 5]},
            {"you", index == 4},
            {"avatar", index % 5 == 2 ? "" : "picture-" + std::to_string(index % 8)},
            {"host", index == 1}
    };
    if (index % 6 == 5) {
        row["status"] = "start zone";
        row["statusKind"] = "idle";
    } else {
        row["statusKind"] = "running";
        row["status"] = "00:00.000";
        row["running"] = {{"seconds", 3.1 + double(index) * 1.37}, {"at", epoch_ms}};
    }
    return row;
}

Json board_message(size_t players, double epoch_ms) {
    Json rows = Json::array();
    for (size_t index = 0; index < players; ++index)
        rows.push_back(board_row(index, epoch_ms));
    if (players > 4) {
        rows.push_back(
                {{"slot", players},
                 {"name", "Watcher"},
                 {"style", "autohop"},
                 {"status", "SPEC \u2192 Glowy"},
                 {"statusKind", "spec"}}
        );
    }
    return {{"head",
             {{"room", "Bunnyhop community"},
              {"map", "bhop_eazy"},
              {"tier", 2},
              {"timeLeft", "12:04 left"},
              {"nextMap", "bhop_arcane_v1"},
              {"max", std::max<size_t>(16, players)},
              {"chatKey", "Y"}}},
            {"rows", rows}};
}

class Stage {
public:
    Stage(native::NativeHud &hud, int width, int height) : hud_(hud), width_(width), height_(height) {
        auto settings = native::default_settings();
        settings["strafeTrainer"] = true;
        settings["jumpStats"] = true;
        hud_.preferences(settings);
        hud_.extras.contract({{"pbTimeMs", 16731}, {"place", 4u}, {"topPercent", 3}});
        constexpr std::array<std::string_view, 6> lines = {
                "gg that was so close",
                "anyone for bhop_arcane next?",
                "the last strafe on stage 4 is the hard one, take it wide and late",
                "nice one",
                "Попробуй через левую сторону",
                "lol"
        };
        for (size_t line = 0; line < 14; ++line)
            chat_.push(std::string(lines[line % lines.size()]), std::string(player_names[line % 8]), "player", 1, 60);
    }

    native::HudScoreboard board;

    // The HUD over play at `seconds`, standing still or mid-run.
    void play(double seconds, bool running) {
        BhSnapshot snapshot{};
        snapshot.health = 100;
        snapshot.player.tick = uint32_t(seconds * 100);
        run_ = {};
        run_.in_start = !running;
        if (running) {
            snapshot.player.velocity[0] = float(420 + 160 * std::sin(seconds * 2));
            run_.status = 1;
            run_.seconds = seconds;
            run_.jumps = uint32_t(seconds * 1.6);
            run_.strafes = uint32_t(seconds * 3.1);
            run_.sync_percent = 88 + 4 * std::sin(seconds);
        }
        BhCmd command{};
        command.buttons = native::forward | (int(seconds * 3) % 2 ? native::left : native::right);
        const native::StrafeReading strafe{.percent = float(90 + 20 * std::sin(seconds * 5))};
        hud_.draw(
                width_,
                height_,
                snapshot,
                run_,
                command,
                "bhop_eazy",
                "autohop",
                "",
                1000 + 40 * std::sin(seconds),
                true,
                true,
                false,
                BhWeaponReport{},
                running ? "Jump 6 | 1045 u/s (+87)\nGain 87.5%  Sync 94%" : "",
                87.5f,
                running ? std::optional(strafe) : std::nullopt,
                true,
                nullptr,
                hud_percent
        );
    }

    native::Chat &chat() { return chat_; }

    void draw_chat(double now, float percent = hud_percent) { hud_.draw_chat(width_, height_, percent, chat_, now); }

    void scoreboard(double seconds, double epoch_ms, bool open, float percent = hud_percent) {
        hud_.scoreboard(width_, height_, percent, board, seconds, epoch_ms, run_, "autohop", open);
    }

private:
    native::NativeHud &hud_;
    int width_;
    int height_;
    BhRunState run_{};
    native::Chat chat_;
};

struct Cost {
    std::vector<double> processor;
    std::vector<double> graphics;
};

double middle(std::vector<double> &values, double share) {
    std::sort(values.begin(), values.end());
    return values[std::min(values.size() - 1, size_t(double(values.size()) * share))];
}

// What the bench draws. `event` is what a panel is told `ago` seconds before the scene is measured.
struct Scene {
    const char *name;
    std::function<void(double)> draw;
    Json event = {};
    double ago = 0;
    Cost cost = {};
};

// The Diamond as it lands, the card a while later, a notice and a numbered menu.
std::vector<Scene> panel_scenes(const std::function<void(double)> &draw) {
    constexpr double landing_ago = 1.35, settled_ago = 6;
    const Json finish = {
            {"finish",
             {{"seconds", 15.106}, {"best", 16.731}, {"mine", "gold"}, {"times", {22000, 18500, 16800, 15400}}}},
            {"verdict", {{"status", "verified"}, {"pb", true}, {"rank", 3}, {"prevRank", 16}, {"rankOf", 603}}},
            {"earned", {{"points", 120}, {"xp", 450}}}
    };
    const Json notice = {{"toast", {{"text", "Eazy Money. Finish bhop_eazy in under 30 seconds"}, {"ms", 5000}}}};
    return {{"finish", draw, finish, landing_ago},
            {"card", draw, finish, settled_ago},
            {"notice", draw, notice, 1},
            {"menu", draw, {{"guns", true}}, 1}};
}

Json costs(std::vector<Scene> &scenes) {
    Json result;
    for (auto &scene : scenes) {
        result[scene.name] = {
                {"cpuUs", middle(scene.cost.processor, .5) * 1000},
                {"cpuP99Us", middle(scene.cost.processor, .99) * 1000},
                {"gpuUs", middle(scene.cost.graphics, .5) * 1000}
        };
    }
    return result;
}

// Each scene in turn, a few hundred frames at a time, so a change in clock speed falls on all of them.
void bench(native::NativeHud &hud, Backdrop &backdrop, int width, int height) {
    constexpr int rounds = 6, frames = 400, settle = 60;
    constexpr double frame_seconds = 1. / 1000, epoch_ms = 1e12;
    Stage stage(hud, width, height);
    native::StagePanels panels;
    GpuTimer timer;

    const auto draw_chat = [&](double at, bool typing) {
        stage.play(at, true);
        stage.chat().active = typing;
        stage.draw_chat(2);
    };
    std::vector<Scene> scenes;
    scenes.push_back({"idle", [&](double at) { stage.play(at, false); }});
    scenes.push_back({"running", [&](double at) { stage.play(at, true); }});
    scenes.push_back({"chat", [&](double at) { draw_chat(at, false); }});
    scenes.push_back({"typing", [&](double at) { draw_chat(at, true); }});
    for (const size_t players : {16, 64}) {
        const auto board = [&, message = board_message(players, epoch_ms)](double at) {
            if (stage.board.count != message.at("rows").size()) stage.board.contract(message);
            stage.play(at, true);
            stage.scoreboard(at, epoch_ms + at * 1000, true);
        };
        scenes.push_back({players == 16 ? "board16" : "board64", board});
    }
    for (auto &scene : panel_scenes([&](double at) {
             panels.draw_under(hud, width, height, hud_percent, at);
             stage.play(at, true);
             panels.draw(hud, width, height, hud_percent, at, epoch_ms + at * 1000);
         }))
        scenes.push_back(std::move(scene));
    double seconds = 10;
    for (int round = 0; round < rounds; ++round) {
        for (auto &scene : scenes) {
            const double told = seconds - scene.ago;
            if (!scene.event.empty()) panels.event(hud, scene.event, told, epoch_ms + told * 1000);
            for (int frame = -settle; frame < frames; ++frame) {
                seconds += frame_seconds;
                backdrop.draw();
                timer.begin();
                const auto start = Clock::now();
                hud.frame_begin(width, height, seconds, false);
                scene.draw(seconds);
                hud.frame_end();
                const double processor = std::chrono::duration<double, std::milli>(Clock::now() - start).count();
                const double graphics = timer.end_ms();
                if (frame < 0) continue;
                scene.cost.processor.push_back(processor);
                scene.cost.graphics.push_back(graphics);
            }
            // The menu closes by the event that opened it; the others end by themselves or here.
            if (scene.event.contains("guns")) panels.event(hud, scene.event, seconds, epoch_ms + seconds * 1000);
            panels.event(hud, {{"restart", true}}, seconds, epoch_ms + seconds * 1000);
            // A notice is gone before the next scene that draws the panels.
            seconds += 10;
        }
    }
    std::printf("%s\n", costs(scenes).dump().c_str());
}

std::vector<char> read_picture(native::Gl &gl, int width, int height) {
    constexpr GLenum pack_alignment = 0x0D05;
    std::vector<char> pixels(size_t(width) * size_t(height) * 3);
    gl.PixelStorei(pack_alignment, 1);
    gl.ReadPixels(0, 0, width, height, GL_RGB, GL_UNSIGNED_BYTE, pixels.data());
    return pixels;
}

// The presentation smoke's pictures, bottom row first like the clips.
void pictures(native::Gl &gl, native::NativeHud &hud, int width, int height, const std::string &directory) {
    native::hud_parity_smoke(gl, hud, width, height, [&](std::string_view name) {
        const auto pixels = read_picture(gl, width, height);
        std::ofstream file(directory + "/" + std::string(name) + ".rgb", std::ios::binary);
        file.write(pixels.data(), std::streamsize(pixels.size()));
        if (!file) throw std::runtime_error("Cannot write the HUD picture");
    });
}

// Pictures for the players: raw RGBA squares as the menu page sends them, one after the other in one file.
void add_avatars(native::NativeHud &hud, const std::string &file) {
    if (file.empty()) return;
    std::ifstream input(file, std::ios::binary);
    std::vector<uint8_t> pixels(native::UiAvatars::picture_bytes);
    for (size_t index = 0; input.read(reinterpret_cast<char *>(pixels.data()), std::streamsize(pixels.size())); ++index)
        hud.avatars().add(native::avatar_key("picture-" + std::to_string(index)), pixels);
}

// One thing that happens in a clip's chat: a line that arrives, the chat opening or closing, or what is typed.
void chat_event(native::Chat &chat, const Json &event, double now) {
    if (event.contains("say")) {
        const auto &line = event["say"];
        chat.push(
                line.at("text"),
                line.value("name", std::string()),
                line.value("kind", std::string("player")),
                now,
                line.value("seconds", 0.),
                native::chat_decoration(line)
        );
    }
    if (event.value("open", false)) chat.open(false);
    if (event.contains("type")) chat.insert(event["type"].get<std::string>());
    if (event.contains("suggest")) chat.suggestions = event["suggest"].get<std::vector<std::string>>();
    if (event.contains("scroll")) chat.scroll(event["scroll"]);
    if (event.contains("select")) chat.position(event["select"].get<size_t>(), true);
    if (event.contains("compose")) chat.composition = event["compose"];
    if (event.contains("keyLine")) chat.key_line = event["keyLine"];
    if (event.value("send", false)) chat.submit();
}

void clip(native::Gl &gl, native::NativeHud &hud, Backdrop &backdrop, int width, int height, const Json &spec) {
    constexpr double frames_per_second = 60, epoch_ms = 1e12;
    Stage stage(hud, width, height);
    const double length = spec.value("seconds", 2.);
    const double open_at = spec.value("open", .25), close_at = spec.value("close", 1.6);
    const float percent = spec.value("percent", hud_percent);
    size_t next = 0;
    add_avatars(hud, spec.value("avatars", std::string()));
    const Json changes = spec.value("changes", Json::array());
    Json message = board_message(spec.value("players", size_t(12)), epoch_ms);
    stage.board.contract(message);
    std::ofstream output(spec.at("out").get<std::string>(), std::ios::binary);
    const Json chat_events = spec.value("chat", Json::array());
    size_t next_chat = 0;
    if (!chat_events.empty()) stage.chat() = {};
    native::StagePanels panels;
    const Json panel_events = spec.value("panels", Json::array());
    size_t next_panel = 0;
    for (int frame = 0; frame < int(length * frames_per_second); ++frame) {
        const double at = double(frame) / frames_per_second;
        for (; next_chat < chat_events.size() && chat_events[next_chat].at("at").get<double>() <= at; ++next_chat)
            chat_event(stage.chat(), chat_events[next_chat], 20 + at);
        for (; next_panel < panel_events.size() && panel_events[next_panel].at("at").get<double>() <= at; ++next_panel)
            panels.event(hud, panel_events[next_panel], 20 + at, epoch_ms + at * 1000);
        for (; next < changes.size() && changes[next].at("at").get<double>() <= at; ++next) {
            message["rows"] = changes[next].at("rows").is_array()
                                      ? changes[next].at("rows")
                                      : message["rows"].patch(changes[next].at("rows").at("patch"));
            stage.board.contract(message);
        }
        backdrop.draw();
        hud.frame_begin(width, height, 20 + at, spec.value("reducedMotion", false));
        panels.draw_under(hud, width, height, percent, 20 + at);
        stage.play(20 + at, true);
        stage.draw_chat(chat_events.empty() ? 2 : 20 + at, percent);
        stage.scoreboard(20 + at, epoch_ms + at * 1000, at >= open_at && at < close_at, percent);
        panels.draw(hud, width, height, percent, 20 + at, epoch_ms + at * 1000);
        hud.frame_end();
        const auto pixels = read_picture(gl, width, height);
        output.write(pixels.data(), std::streamsize(pixels.size()));
    }
}
}  // namespace

int main(int argc, char **argv) {
    if (argc != 3) {
        std::fprintf(stderr, "usage: hud-stage ASSETS SPEC.json\n");
        return 2;
    }
    try {
        Json spec;
        std::ifstream(argv[2]) >> spec;
        const int width = spec.value("width", 1920), height = spec.value("height", 1080);
        SDL_SetHint(SDL_HINT_MAC_BACKGROUND_APP, "1");
        if (!SDL_Init(SDL_INIT_VIDEO)) throw std::runtime_error(SDL_GetError());
        Sdl sdl;
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_MAJOR_VERSION, 3);
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_MINOR_VERSION, 3);
        SDL_GL_SetAttribute(SDL_GL_CONTEXT_PROFILE_MASK, SDL_GL_CONTEXT_PROFILE_CORE);
        const std::unique_ptr<SDL_Window, decltype(&SDL_DestroyWindow)> window(
                SDL_CreateWindow("HUD stage", 64, 64, SDL_WINDOW_OPENGL | SDL_WINDOW_HIDDEN), SDL_DestroyWindow
        );
        if (!window) throw std::runtime_error(SDL_GetError());
        Context context{SDL_GL_CreateContext(window.get())};
        if (!context.value) throw std::runtime_error(SDL_GetError());
        native::Gl gl;
        gl.load();
        std::fprintf(stderr, "%s\n", reinterpret_cast<const char *>(gl.GetString(GL_RENDERER)));
        Target target(gl, width, height);
        Backdrop backdrop(gl, spec.value("backdrop", std::string()), width, height);
        native::NativeHud hud(gl, argv[1]);
        const auto mode = spec.at("mode").get<std::string>();
        if (mode == "bench")
            bench(hud, backdrop, width, height);
        else if (mode == "clip")
            clip(gl, hud, backdrop, width, height, spec);
        else
            pictures(gl, hud, width, height, spec.at("out").get<std::string>());
        if (gl.GetError() != GL_NO_ERROR) throw std::runtime_error("GL error on the HUD stage");
    } catch (const std::exception &error) {
        std::fprintf(stderr, "HUD stage: %s\n", error.what());
        return 1;
    }
    return 0;
}
