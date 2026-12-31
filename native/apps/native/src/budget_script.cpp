#include "budget_script.hpp"
#include "menu_webview.hpp"
#include <SDL3/SDL.h>
#include <algorithm>
#include <nlohmann/json.hpp>
#include <stdexcept>

namespace native {
namespace {

constexpr const char *painted_message = R"({"type":"budgetPainted"})";

// Two animation frames: the second one runs after the first was drawn.
constexpr const char *paint_probe =
        "requestAnimationFrame(()=>requestAnimationFrame(()=>"
        "window.webkit.messageHandlers.bunnyhop.postMessage('{\"type\":\"budgetPainted\"}')))";

int64_t unix_milliseconds() {
    const auto now = std::chrono::system_clock::now().time_since_epoch();
    return std::chrono::duration_cast<std::chrono::milliseconds>(now).count();
}

}  // namespace

BudgetScript::BudgetScript(const std::filesystem::path &steps, const std::filesystem::path &output) : output_(output) {
    std::ifstream input(steps);
    if (!input || !output_) throw std::runtime_error("Cannot open the budget script or its output");
    std::string line;
    while (std::getline(input, line)) {
        if (!line.empty() && line.back() == '\r') line.pop_back();
        if (!line.empty() && line.front() != '#') steps_.push_back(line);
    }
}

std::vector<std::string> BudgetScript::messages(std::vector<std::string> from_menu) {
    if (std::erase(from_menu, painted_message)) painted_ = true;
    for (auto &message : pending_)
        from_menu.push_back(std::move(message));
    pending_.clear();
    return from_menu;
}

void BudgetScript::frame(const Frame &frame) {
    const auto now = Clock::now();
    longest_frame_ms_ =
            std::max(longest_frame_ms_, std::chrono::duration<double, std::milli>(now - last_frame_).count());
    last_frame_ = now;
    ++frames_;
    while (!steps_.empty()) {
        const auto step = steps_.front();
        if (!advance(step, frame)) return;
        output_ << unix_milliseconds() << ' ' << frames_ << ' ' << longest_frame_ms_ << ' ' << step << std::endl;
        longest_frame_ms_ = 0;
        steps_.pop_front();
        step_started_ = Clock::now();
        paint_asked_ = false;
        painted_ = false;
    }
}

bool BudgetScript::advance(const std::string &step, const Frame &frame) {
    const auto space = step.find(' ');
    const auto verb = step.substr(0, space);
    const auto value = space == std::string::npos ? std::string() : step.substr(space + 1);
    if (verb == "wait") return wait(value, frame);
    if (verb == "paint") return paint(frame.menu);
    if (verb == "sleep") return Clock::now() - step_started_ >= std::chrono::duration<double>(std::stod(value));
    if (verb == "mark") return true;
    if (verb == "map")
        pending_.push_back(nlohmann::json{{"type", "selectMap"}, {"id", value}, {"remember", false}}.dump());
    else if (verb == "send")
        pending_.push_back(value);
    else if (verb == "resume")
        pending_.push_back(R"({"type":"resume"})");
    else if (verb == "menu")
        frame.open_menu();
    else if (verb == "minimize")
        SDL_MinimizeWindow(frame.window);
    else if (verb == "restore")
        SDL_RestoreWindow(frame.window);
    else if (verb == "quit")
        frame.running = false;
    else
        throw std::runtime_error("Unknown budget step: " + step);
    return true;
}

bool BudgetScript::wait(const std::string &what, const Frame &frame) {
    if (what == "ready") return frame.menu_ready;
    if (what == "play") return !frame.map.empty() && (!frame.menu || !frame.menu->visible());
    if (what.starts_with("map ")) return frame.map == what.substr(4);
    throw std::runtime_error("Unknown budget wait: " + what);
}

bool BudgetScript::paint(MenuWebView *menu) {
    if (!menu) return true;
    if (!paint_asked_) menu->evaluate_js(paint_probe);
    paint_asked_ = true;
    return painted_;
}

}  // namespace native
