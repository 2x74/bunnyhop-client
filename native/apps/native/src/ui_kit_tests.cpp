// The interface kit without a window: the font's outlines and fit, text layout, clips and pixel snapping on the
// canvas (with OpenGL calls that do nothing), and motion that is the same at every frame rate.
#include "ui_canvas.hpp"
#include "ui_font.hpp"
#include "ui_list.hpp"
#include "ui_motion.hpp"
#include "ui_number.hpp"
#include "ui_text.hpp"
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <new>
#include <string>

static size_t allocations = 0;

void *operator new(size_t size) {
    ++allocations;
    if (void *memory = std::malloc(size ? size : 1)) return memory;
    throw std::bad_alloc();
}

void operator delete(void *memory) noexcept {
    std::free(memory);
}

void operator delete(void *memory, size_t) noexcept {
    std::free(memory);
}

namespace {
using namespace native;

// OpenGL entry points that do nothing but count the work a frame hands over.
struct Calls {
    size_t uploads = 0;
    size_t textures = 0;
    size_t draws = 0;
    GLsizei instances = 0;
};

Calls calls;

template <class Function>
struct Nothing;

template <class Result, class... Arguments>
struct Nothing<Result(APIENTRY *)(Arguments...)> {
    static Result APIENTRY call(Arguments...) {
        if constexpr (!std::is_void_v<Result>) return Result{};
    }
};

Gl silent_gl() {
    Gl gl;
#define SILENCE(ret, name, args) gl.name = &Nothing<decltype(gl.name)>::call;
    GL_FUNCTIONS(SILENCE)
#undef SILENCE
    gl.GetShaderiv = [](GLuint, GLenum, GLint *value) {
        *value = 1;
    };
    gl.GetProgramiv = [](GLuint, GLenum, GLint *value) {
        *value = 1;
    };
    gl.GenTextures = [](GLsizei, GLuint *name) {
        *name = 1;
    };
    gl.TexSubImage2D = [](GLenum, GLint, GLint, GLint, GLsizei, GLsizei, GLenum, GLenum, const void *) {
        ++calls.uploads;
    };
    gl.TexImage2D = [](GLenum, GLint, GLint, GLsizei, GLsizei, GLint, GLenum, GLenum, const void *) {
        ++calls.textures;
    };
    gl.DrawArraysInstanced = [](GLenum, GLint, GLsizei, GLsizei count) {
        ++calls.draws;
        calls.instances = count;
    };
    return gl;
}

bool close_to(float a, float b, float slack) {
    return std::abs(a - b) <= slack;
}

void check_coverage() {
    // A 4 x 3 box from (1.5, 1) to (5.5, 4): full inside, half at its left and right edges.
    UiCoverage box(8, 6);
    box.line(1.5f, 1, 1.5f, 4);
    box.line(1.5f, 4, 5.5f, 4);
    box.line(5.5f, 4, 5.5f, 1);
    box.line(5.5f, 1, 1.5f, 1);
    const auto pixels = box.coverage();
    const auto at = [&](int x, int y) {
        return int(pixels[size_t(y * 8 + x)]);
    };
    assert(at(0, 2) == 0 && at(6, 2) == 0 && at(3, 0) == 0 && at(3, 4) == 0);
    assert(at(3, 2) == 255 && at(1, 2) == 128 && at(5, 2) == 128);
    // Two boxes over each other stay solid.
    UiCoverage twice(8, 6);
    for (int pass = 0; pass < 2; ++pass) {
        twice.line(1, 1, 1, 4);
        twice.line(5, 4, 5, 1);
    }
    assert(twice.coverage()[size_t(2 * 8 + 3)] == 255);
    // A shallow diagonal covers half of the box it crosses.
    UiCoverage slope(16, 4);
    slope.line(0, 0, 16, 4);
    slope.line(16, 4, 16, 0);
    float area = 0;
    for (const uint8_t value : slope.coverage())
        area += float(value) / 255;
    assert(close_to(area, 32, .3f));
}

void check_font(const UiFont &font) {
    assert(font.loaded());
    assert(font.glyph(U'A') != UiFont::no_glyph && font.glyph(U'Ж') != UiFont::no_glyph);
    assert(font.glyph(U'観') == UiFont::no_glyph && font.glyph(U'\u2192') != UiFont::no_glyph);
    for (const auto weight : {UiWeight::body, UiWeight::strong, UiWeight::display}) {
        const float digit = font.advance(weight, font.glyph(UiFont::tabular_zero));
        for (char32_t offset = 1; offset < 10; ++offset)
            assert(close_to(font.advance(weight, font.glyph(UiFont::tabular_zero + offset)), digit, .002f));
    }
    assert(font.kerning(U'A', U'V') < 0 && font.kerning(U'H', U'H') == 0);
    // Heavier weights put more ink on the page.
    const auto ink = [&](UiWeight weight) {
        size_t sum = 0;
        for (const uint8_t value : font.draw(weight, font.glyph(U'n'), 40, 0).coverage)
            sum += value;
        return sum;
    };
    assert(ink(UiWeight::body) < ink(UiWeight::strong) && ink(UiWeight::strong) < ink(UiWeight::display));
    // Capitals and flat letters end on whole pixels at every size: their first and last rows are full.
    for (int pixels = 10; pixels <= 60; ++pixels) {
        for (const char32_t letter : {U'E', U'z'}) {
            const auto bitmap = font.draw(UiWeight::strong, font.glyph(letter), float(pixels), 0);
            assert(bitmap.top + bitmap.height == 0);
            uint8_t top = 0;
            for (int x = 0; x < bitmap.width; ++x)
                top = std::max(top, bitmap.coverage[size_t(x)]);
            assert(top > 240);
        }
    }
    assert(font.draw(UiWeight::strong, font.glyph(U' '), 20, 0).width == 0);
    assert(!UiFont::load("no-such-file").loaded());
}

void check_text(Gl &gl, const std::filesystem::path &file) {
    UiCanvas canvas(gl);
    UiText text(canvas, UiFont::load(file));
    canvas.begin(1920, 1080);
    const UiTextStyle clock{20, UiWeight::strong, true};
    // A running clock keeps its width, and its letters are drawn once.
    const float width = text.width("00:11.111", clock);
    assert(text.width("08:46.920", clock) == width);
    for (int value = 0; value < 100; ++value) {
        char label[16];
        std::snprintf(label, sizeof(label), "%02d:%02d.%03d", value % 60, value % 60, value * 9);
        text.draw(100, 200, label, clock, {1, 1, 1, 1}, .8f);
    }
    canvas.flush();
    const auto before = allocations;
    const auto letters = text.letters_drawn();
    const auto uploads = calls.uploads;
    const auto textures = calls.textures;
    for (int frame = 0; frame < 600; ++frame) {
        canvas.begin(1920, 1080);
        char label[16];
        std::snprintf(label, sizeof(label), "%02d:%02d.%03d", frame % 60, frame % 60, frame % 1000);
        text.draw(100, 200, label, clock, {1, 1, 1, 1}, .8f);
        canvas.shape({{10, 10, 300, 40}, {0, 0, 0, .8f}, 6, 1, {1, 1, 1, .1f}});
        canvas.flush();
    }
    assert(allocations == before);
    assert(text.letters_drawn() == letters && calls.uploads == uploads && calls.textures == textures);
    // One draw a frame: the panel, nine letters and their shadows.
    assert(calls.instances == 19);
    // A line that stays is laid out once and drawn the same way again.
    canvas.begin(1920, 1080);
    const UiTextStyle steady{18, UiWeight::body, false};
    const float once = text.draw(40.25f, 300, "A line that stays", steady, {1, 1, 1, 1});
    const size_t line_letters = canvas.instance_count();
    const auto settled = allocations;
    assert(text.draw(40.25f, 300, "A line that stays", steady, {1, 1, 1, 1}) == once);
    assert(canvas.instance_count() == 2 * line_letters && allocations == settled);
    assert(close_to(text.draw(40.75f, 300, "A line that stays", steady, {1, 1, 1, 1}), once, .001f));
    assert(text.width("A line that stayt", steady) != once);
    // Kerning pulls a pair together in running text and never moves a number's digits.
    const UiTextStyle words{40, UiWeight::strong, false};
    assert(text.width("AV", words) < text.width("A", words) + text.width("V", words));
    // Colour runs along the line, letter by letter.
    canvas.begin(1920, 1080);
    float last = 1;
    text.draw_ink(0, 100, "rainbow", words, 0, [&](float along) {
        assert(along >= 0 && along <= 1);
        last = along;
        return UiColor{along, 0, 0, 1};
    });
    assert(last > .9f);
    // Carets stand between letters and end at the line's width.
    const std::string line = "h\u00e9llo";
    const auto stops = text.carets(line, words);
    assert(stops.size() == 6 && stops.front().x == 0 && stops[1].byte == 1 && stops[2].byte == 3);
    assert(close_to(stops.back().x, text.width(line, words), .01f));
    const auto boxes = text.ranges(line, words, 1, 3);
    assert(boxes.size() == 1 && close_to(boxes[0].x, stops[1].x, .01f)
           && close_to(boxes[0].width, stops[2].x - stops[1].x, .01f));
    // More letters than the sheet holds: it starts over and the text is still there.
    const size_t drawn = canvas.instance_count();
    for (int pixels = 12; pixels < 150; ++pixels)
        text.draw(
                0, 500, "The quick brown fox jumps over 0123456789", {pixels, UiWeight::display, false}, {1, 1, 1, 1}
        );
    assert(canvas.sheet().height() == UiSheet::largest_height_px);
    assert(canvas.instance_count() > 0 && drawn > 0);
    canvas.begin(1920, 1080);
    text.draw(0, 500, "still here", words, {1, 1, 1, 1});
    assert(canvas.instance_count() == 9);
}

void check_canvas(Gl &gl) {
    UiCanvas canvas(gl);
    canvas.begin(800, 600);
    canvas.push_clip({100, 100, 200, 200});
    canvas.rect({0, 0, 50, 50}, {1, 1, 1, 1});
    assert(canvas.instance_count() == 0);
    canvas.rect({120, 120, 50, 50}, {1, 1, 1, 1});
    // A clip inside a clip only ever shrinks it.
    canvas.push_clip({0, 0, 110, 110});
    canvas.rect({150, 150, 10, 10}, {1, 1, 1, 1});
    assert(canvas.instance_count() == 1);
    canvas.pop_clip();
    canvas.pop_clip();
    canvas.rect({0, 0, 50, 50}, {1, 1, 1, 1});
    assert(canvas.instance_count() == 2);
    canvas.push_pose({.opacity = 0});
    canvas.rect({0, 0, 50, 50}, {1, 1, 1, 1});
    assert(canvas.instance_count() == 2);
    canvas.pop_pose();
    // A pose inside a pose: half as large about (100, 100), then 40 of those to the right.
    canvas.push_pose({.pivot_x = 100, .pivot_y = 100, .scale = .5f});
    canvas.push_pose({.x = 40});
    canvas.push_clip({100, 100, 20, 20});
    canvas.pop_pose();
    canvas.pop_pose();
    canvas.rect({0, 0, 119, 600}, {1, 1, 1, 1});
    canvas.rect({131, 0, 400, 600}, {1, 1, 1, 1});
    assert(canvas.instance_count() == 2);
    canvas.rect({121, 101, 2, 2}, {1, 1, 1, 1});
    assert(canvas.instance_count() == 3);
    canvas.pop_clip();
    // A panel that fills the screen is a rim and a plain middle; its shadow has no middle.
    canvas.begin(800, 600);
    canvas.shape({{100, 100, 500, 400}, {0, 0, 0, .9f}, 8, 1, {1, 1, 1, .1f}});
    assert(canvas.instance_count() == 5);
    canvas.shadow({100, 100, 500, 400}, 8, {.drop = 10, .blur = 20, .color = {0, 0, 0, .5f}});
    assert(canvas.instance_count() == 9);
    canvas.shape({{100, 100, 200, 30}, {0, 0, 0, .9f}, 8});
    assert(canvas.instance_count() == 10);
    const auto draws = calls.draws;
    canvas.flush();
    canvas.flush();
    assert(calls.draws == draws + 1);
}

// Turned things are left out only when no corner of theirs can reach the clip, and nothing invisible is sent.
void check_medal_shapes(Gl &gl) {
    constexpr UiColor white{1, 1, 1, 1}, nothing{1, 1, 1, 0};
    UiCanvas canvas(gl);
    canvas.begin(800, 600);
    canvas.push_clip({0, 0, 800, 600});
    canvas.medal({-90, 100, 80, 80}, 0, .8f, 1);
    assert(canvas.instance_count() == 1);
    canvas.medal({-100, 100, 80, 80}, 0, .8f, 1);
    canvas.medal({100, 100, 80, 80}, 0, 0, 0);
    assert(canvas.instance_count() == 1);
    canvas.shard(100, 100, 20, 8, 1, white);
    canvas.shard(100, 100, 20, 8, 1, nothing);
    canvas.shard(100, 700, 20, 8, 1, white);
    assert(canvas.instance_count() == 2);
    canvas.glow({100, 100, 200, 200}, white, nothing, .5f);
    canvas.rays({100, 100, 200, 200}, 0, .4f, .1f, white);
    canvas.glow({900, 100, 200, 200}, white, nothing, .5f);
    assert(canvas.instance_count() == 4);
    // A pose moves and scales them like everything else.
    canvas.push_pose({.x = -800});
    canvas.medal({700, 100, 80, 80}, 0, 0, 1);
    canvas.shard(700, 100, 20, 8, 1, white);
    assert(canvas.instance_count() == 4);
    canvas.pop_pose();
    canvas.pop_clip();
}

float settle(const UiSpring &spring, int frames_per_second, float seconds, float &rest) {
    UiMotion motion(0);
    motion.aim(1, spring);
    rest = 0;
    for (int frame = 1; frame <= int(float(frames_per_second) * seconds + .5f); ++frame) {
        motion.step(1.f / float(frames_per_second));
        if (!motion.moving() && rest == 0) rest = float(frame) / float(frames_per_second);
    }
    return motion.value();
}

void check_springs() {
    for (const auto &spring :
         {ui_springs::pop,
          ui_springs::land,
          ui_springs::bouncy,
          ui_springs::calm,
          ui_springs::glide,
          ui_springs::open}) {
        float slow_rest = 0, fast_rest = 0;
        for (const float seconds : {.05f, .1f, .2f, .35f}) {
            const float slow = settle(spring, 60, seconds, slow_rest);
            const float fast = settle(spring, 3000, seconds, fast_rest);
            assert(close_to(slow, fast, .003f));
        }
        assert(settle(spring, 60, 1.5f, slow_rest) == 1 && settle(spring, 3000, 1.5f, fast_rest) == 1);
        assert(slow_rest > 0 && slow_rest < 1 && close_to(slow_rest, fast_rest, .04f));
    }
    // Turning round mid-way keeps the speed: the value goes on a little before it comes back.
    UiMotion motion(0);
    motion.aim(1, ui_springs::pop);
    for (int frame = 0; frame < 4; ++frame)
        motion.step(1.f / 60);
    const float turned = motion.value();
    motion.aim(0, ui_springs::pop);
    motion.step(1.f / 240);
    assert(motion.value() > turned);
    // Reduced motion lands at once.
    const UiMotionPreference still{true};
    still.aim(motion, 5, ui_springs::pop);
    assert(motion.value() == 5 && !motion.moving());
}

void check_curves() {
    assert(ui_curves::ease_out.at(0) == 0 && ui_curves::ease_out.at(1) == 1);
    assert(close_to(ui_curves::linear.at(.3f), .3f, .001f));
    assert(ui_curves::ease_out.at(.3f) > .8f && ui_curves::ease_in.at(.3f) < .2f);
    float most = 0;
    for (int step = 0; step <= 100; ++step)
        most = std::max(most, ui_curves::land.at(float(step) / 100));
    assert(most > 1.02f && most < 1.2f);
    // A move in parts; past its end it goes on as far as the spring that drives it.
    constexpr std::array drop = {UiKey{0, 3}, UiKey{.5f, 2}, UiKey{1, 1}};
    assert(along(drop, -1) == 3 && close_to(along(drop, .25f), 2.5f, .001f) && close_to(along(drop, 1.1f), .8f, .001f));
    assert(spring_progress(ui_springs::pop, 0) == 0 && spring_progress(ui_springs::pop, 1) == 1);
    assert(close_to(spring_progress(ui_springs::pop, .2f), settle(ui_springs::pop, 60, .2f, most), .003f));
    UiFade fade;
    fade.set(true);
    for (int frame = 0; frame < 6; ++frame)
        fade.step(.01f, .12f, .2f);
    assert(close_to(fade.progress(), .5f, .001f));
    fade.set(false);
    fade.step(.05f, .12f, .2f);
    assert(close_to(fade.progress(), .25f, .001f) && !fade.idle());
    fade.step(1, .12f, .2f);
    assert(fade.progress() == 0 && fade.idle());
    // A long pause between frames counts as a short one.
    UiClock clock;
    assert(clock.step(10) == 0 && close_to(clock.step(10.25), .1f, 1e-5f) && close_to(clock.step(10.26), .01f, 1e-5f));
}

using Names = UiList<std::string>;

void list_frame(Names &list, std::initializer_list<const char *> names, float seconds) {
    list.begin_frame();
    float place = 0;
    for (const char *name : names)
        list.keep(uint64_t(name[0]), place++).value = name;
    list.end_frame(seconds);
}

void check_list() {
    Names list(8);
    const auto item = [&](char key) {
        const auto &items = list.items();
        return std::find_if(items.begin(), items.end(), [&](const auto &one) { return one.key == uint64_t(key); });
    };
    list_frame(list, {"anna", "ben", "cleo"}, 0);
    list.settle();
    assert(!list.moving() && item('c')->place.value() == 2 && item('c')->presence.progress() == 1);
    // Two trade places: both glide, and the one that stayed doesn't move.
    list_frame(list, {"ben", "anna", "cleo"}, .03f);
    assert(item('a')->place.value() > 0 && item('a')->place.value() < 1);
    assert(close_to(item('a')->place.value() + item('b')->place.value(), 1, .001f) && !item('c')->place.moving());
    // One leaves with its last contents where it stood, the next moves up, a new one fades in at its place.
    list_frame(list, {"ben", "anna", "dora"}, .03f);
    assert(item('c') != list.items().end() && item('c')->value == "cleo" && item('c')->place.value() == 2);
    assert(item('d')->place.value() == 2 && item('d')->presence.progress() > 0 && item('d')->presence.progress() < 1);
    for (int frame = 0; frame < 60; ++frame)
        list_frame(list, {"ben", "anna", "dora"}, 1.f / 60);
    assert(list.items().size() == 3 && !list.moving() && item('a')->place.value() == 1);
    // A steady list takes no memory.
    const auto before = allocations;
    for (int frame = 0; frame < 600; ++frame)
        list_frame(list, {"ben", "anna", "dora"}, 1.f / 600);
    assert(allocations == before);
}

void check_rolling_number(Gl &gl, const std::filesystem::path &file) {
    UiCanvas canvas(gl);
    UiText text(canvas, UiFont::load(file));
    const UiTextStyle style{24};
    const auto drawn = [&](const UiRollingNumber &number) {
        canvas.begin(1920, 1080);
        const float width = number.draw(canvas, text, 40, 100, style, {1, 1, 1, 1});
        assert(close_to(width, text.width(number.value(), style), .01f));
        return canvas.instance_count();
    };
    UiRollingNumber number;
    number.show("1:09.31", true);
    assert(!number.moving() && drawn(number) == 7);
    // Only the digits that changed turn, each showing two at a time.
    number.show("1:08.34", false);
    assert(number.moving() && number.value() == "1:08.34");
    size_t most = 0;
    for (int frame = 0; frame < 90; ++frame) {
        number.step(1.f / 60);
        most = std::max(most, drawn(number));
    }
    assert(most == 9 && !number.moving() && drawn(number) == 7);
    // From 9 to 10 there is nothing to roll through, and reduced motion never rolls.
    number.jump("9");
    number.show("10", true);
    assert(!number.moving() && number.value() == "10");
    number.show("12", true, {true});
    assert(!number.moving() && number.value() == "12");
}
}  // namespace

int main(int argc, char **argv) {
    assert(argc == 2);
    const std::filesystem::path font = std::filesystem::path(argv[1]) / "ui-font.bin";
    check_coverage();
    check_font(UiFont::load(font));
    Gl gl = silent_gl();
    check_canvas(gl);
    check_medal_shapes(gl);
    check_text(gl, font);
    check_springs();
    check_curves();
    check_list();
    check_rolling_number(gl, font);
    std::puts("Interface kit: font, text, canvas and motion as expected");
}
