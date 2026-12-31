// The chat as the game draws it: what a player reads, where it stands and what moves.
#include "chat_view.hpp"
#include "kit_probe.hpp"
#include <cassert>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <new>
#include <string>

namespace {
size_t allocations = 0;
}  // namespace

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
constexpr float frame_seconds = 1.f / 60;
constexpr float log_width = 500;

struct Screen {
    native::KitProbe probe;
    native::ChatView view;
    native::Chat chat;
    double now = 100;

    Screen() { probe.step_seconds = frame_seconds; }

    void frame() {
        now += frame_seconds;
        probe.clear();
        view.update(probe, {.chat = chat, .now = now, .width = log_width, .most_rows = chat.active ? 14.f : 8.f});
        view.paint(probe, chat, now, native::panel_colors(probe));
    }

    void frames(int count) {
        for (int i = 0; i < count; ++i)
            frame();
    }

    void say(std::string text, std::string name = "Bunny", nlohmann::json look = nlohmann::json::object()) {
        chat.push(std::move(text), std::move(name), "player", now, 0, native::chat_decoration(look));
    }

    float y(std::string_view text) const {
        const auto *label = probe.find(text);
        assert(label);
        return label->y;
    }

    float opacity(std::string_view text) const {
        const auto *label = probe.find(text);
        return label ? label->opacity : 0;
    }
};

constexpr int settled = 60;

void check_a_new_line() {
    Screen screen;
    screen.say("first");
    screen.frames(settled);
    const float place = screen.y(": first");
    screen.say("second");
    screen.frame();
    // It comes from below while the older one makes room, and never lies over it.
    assert(screen.opacity(": second") < .5f);
    for (int i = 0; i < settled; ++i) {
        screen.frame();
        assert(screen.y(": second") - screen.y(": first") > native::chat_look::row - .1f);
    }
    assert(std::abs(screen.y(": second") - place) < .01f && screen.opacity(": second") == 1);
    assert(screen.probe.has("Bunny"));
    // Twelve seconds later it fades where it stands.
    const float stood = screen.y(": second");
    screen.now += 11.2;
    screen.frame();
    while (screen.probe.has(": second") && screen.now < 130) {
        assert(std::abs(screen.y(": second") - stood) < .01f);
        screen.frame();
    }
    assert(!screen.probe.has(": second") && screen.now < 115);
}

void check_a_line_from_before() {
    // What came while the chat was off the screen is simply there.
    Screen screen;
    screen.say("one");
    screen.frame();
    assert(screen.opacity(": one") == 1);
    screen.now += 2;
    screen.say("two");
    screen.frame();
    assert(screen.opacity(": two") == 1);
    const float place = screen.y(": two");
    screen.frames(settled);
    assert(screen.y(": two") == place);
}

void check_rows() {
    Screen screen;
    screen.say("a message much longer than the log is wide goes on to the next row between two of its words, as here");
    screen.frame();
    const auto *first = screen.probe.find(": a message"), *second = screen.probe.find("two of its");
    assert(first && second && second->y - first->y == native::chat_look::row);
    assert(second->x < first->x && first->text.view().back() != ' ');
    // One word wider than the log is cut, and nothing of it is lost.
    screen.say(std::string(150, 'w'));
    screen.frame();
    size_t letters = 0;
    for (size_t i = 0; i < screen.probe.texts; ++i)
        for (const char letter : screen.probe.labels[i].text.view())
            letters += letter == 'w' && screen.probe.labels[i].text.view().find("ww") != std::string_view::npos;
    assert(letters == 150);
    // More rows than the log holds: the oldest messages go, whole.
    for (int i = 0; i < 7; ++i)
        screen.say("short " + std::to_string(i));
    screen.frames(settled);
    assert(screen.probe.has("short 6") && screen.probe.has("short 0") && !screen.probe.has("two of its"));
    assert(screen.view.height() <= 8 * (native::chat_look::row + native::chat_look::gap));
}

void check_links() {
    Screen screen;
    screen.chat.open();
    screen.say(
            "see https://bunnyhop.lol/maps/bhop_eazy and https://example.com", "Guide", {{"nativeProfileId", "guide"}}
    );
    screen.frame();
    std::vector<std::string> targets;
    screen.view.log().each_link([&](const native::UiRect &box, const native::ChatTarget &target, uint64_t sequence) {
        assert(box.width > 0 && box.height > 0 && box.y < 0 && box.right() <= log_width && sequence == 1);
        targets.push_back(target.kind);
    });
    assert((targets == std::vector<std::string>{"profile", "map"}));
    const auto accent = native::PanelColors{}.accent;
    assert(screen.probe.find("https://bunnyhop.lol/maps/bhop_eazy")->color == accent);
    assert(screen.probe.find("example.com")->color != accent);
}

void check_right_to_left() {
    Screen screen;
    // KitProbe takes any letter \xd8 begins for a right-to-left one. The colon stays with the name, the link is found.
    screen.say("\xd8\xb4 https://bunnyhop.lol/maps/bhop_eazy \xd8\xb4");
    screen.frame();
    const auto *words = screen.probe.find("bhop_eazy");
    assert(words && words->text.view().starts_with("\xd8\xb4") && words->text.view().ends_with("\xd8\xb4"));
    assert(screen.probe.find(":")->x < words->x);
    size_t links = 0;
    screen.view.log().each_link([&](const native::UiRect &box, const native::ChatTarget &, uint64_t) {
        ++links;
        assert(box.x > words->x);
    });
    assert(links == 1);
}

void check_typing() {
    Screen screen;
    screen.say("hello");
    screen.frames(settled);
    const float closed = screen.y(": hello");
    screen.chat.open();
    screen.frame();
    assert(screen.probe.has("Say:") && screen.probe.has("Enter to send"));
    screen.frames(settled);
    // The log stands above the line, which takes what is typed the same frame.
    assert(screen.y(": hello") < closed - native::ChatInputView::height);
    screen.chat.insert("gg w");
    screen.frame();
    assert(screen.probe.has("gg w") && !screen.probe.has("Enter to send"));
    assert(screen.view.input().carets().size() == 5);
    screen.chat.suggestions = {"!wr", "!watch"};
    screen.frame();
    assert(screen.probe.has("!wr   !watch"));
    // Text being composed stands at the cursor.
    screen.chat.position(size_t(3));
    screen.chat.composition = "xy";
    screen.frame();
    assert(screen.probe.has("gg xyw") && screen.view.input().carets().empty());
    screen.chat.composition.clear();
    // A line wider than its field scrolls so the caret stays in it.
    screen.chat.insert(std::string(200, 'm'));
    screen.frames(settled);
    const auto &input = screen.view.input();
    const float caret = input.text_left() + input.carets()[screen.chat.cursor].x;
    assert(caret > input.field().x && caret <= input.field().right());
    screen.chat.submit();
    screen.frames(settled);
    assert(!screen.probe.has("Say:") && std::abs(screen.y(": hello") - closed) < .01f);
}

void check_scrolling() {
    Screen screen;
    for (int i = 0; i < 30; ++i)
        screen.say("line " + std::to_string(i));
    screen.chat.open();
    screen.frames(settled);
    assert(screen.probe.has("line 29") && !screen.probe.has("line 21"));
    const float bottom = screen.y("line 29");
    screen.chat.scroll(3);
    screen.frame();
    // It scrolls there; the lines that come in at the top are part of the move.
    assert(screen.y("line 26") < bottom && screen.y("line 20") < screen.y("line 21"));
    screen.frames(settled);
    assert(std::abs(screen.y("line 26") - bottom) < .01f && !screen.probe.has("line 27"));
}

void check_reduced_motion() {
    Screen screen;
    screen.probe.preference.reduced = true;
    screen.say("one");
    screen.frames(settled);
    const float place = screen.y(": one");
    screen.say("two");
    screen.frame();
    assert(screen.y(": two") == place && screen.opacity(": two") < 1);
}

void check_memory() {
    Screen screen;
    for (int i = 0; i < 12; ++i)
        screen.say("steady line " + std::to_string(i));
    screen.frames(settled);
    const size_t before = allocations;
    screen.frames(10);
    assert(allocations == before);
    screen.chat.open();
    screen.chat.insert("typing");
    screen.frames(settled);
    const size_t typing = allocations;
    screen.frames(10);
    assert(allocations == typing);
}
}  // namespace

int main() {
    check_a_new_line();
    check_a_line_from_before();
    check_rows();
    check_links();
    check_right_to_left();
    check_typing();
    check_scrolling();
    check_reduced_motion();
    check_memory();
    std::puts("chat view: ok");
    return 0;
}
