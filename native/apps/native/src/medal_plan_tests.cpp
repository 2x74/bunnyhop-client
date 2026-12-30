#include "medal_plan.hpp"
#include <cassert>
#include <cmath>
#include <fstream>
#include <iostream>
#include <nlohmann/json.hpp>
#include <string>

namespace {
using native::Medal;

std::optional<uint32_t> maybe(const nlohmann::json &value) {
    return value.is_null() ? std::nullopt : std::optional(value.get<uint32_t>());
}

Medal medal_of(const nlohmann::json &value) {
    return value.is_null() ? Medal::none : native::medal_named(value.get<std::string>());
}

std::string text_of(const native::MedalLine &line) {
    std::string text;
    text += line.before.view();
    text += line.at.view();
    text += line.after.view();
    text += line.left.view();
    text += line.end.view();
    return text;
}

native::MedalResult result_of(const nlohmann::json &vector) {
    native::MedalResult result;
    for (size_t i = 0; i < result.times.ms.size(); ++i)
        result.times.ms[i] = vector.at("times").at(i).get<uint32_t>();
    result.before = medal_of(vector.at("before"));
    result.now = medal_of(vector.at("now"));
    result.ms = vector.at("ms").get<uint32_t>();
    result.best = maybe(vector.at("best"));
    result.record = maybe(vector.at("record"));
    return result;
}

bool close(double a, double b) {
    return std::abs(a - b) < 1e-9;
}

void test_against_the_website(const nlohmann::json &vector) {
    const auto result = result_of(vector);
    const auto plan = native::medal_plan(result);
    const auto kind = plan.kind == native::MedalKind::fresh    ? "new"
                      : plan.kind == native::MedalKind::better ? "best"
                                                               : "slower";
    assert(vector.at("kind") == kind && vector.at("swell") == plan.swell && vector.at("crowned") == plan.crowned);
    assert(vector.at("marks").size() == plan.rail.count && vector.at("steps").size() == plan.step_count);
    for (size_t i = 0; i < plan.rail.count; ++i) {
        assert(close(vector.at("marks").at(i), plan.rail.marks[i].x));
        assert(close(plan.rail.at(plan.rail.marks[i].ms), plan.rail.marks[i].x));
    }
    for (size_t i = 0; i < plan.step_count; ++i) {
        const auto &step = vector.at("steps").at(i);
        assert(close(step.at(0), plan.steps[i].from) && close(step.at(1), plan.steps[i].to));
        assert(step.at(2) == plan.steps[i].ms);
    }
    assert(vector.at("passes").size() == plan.pass_count);
    for (size_t i = 0; i < plan.pass_count; ++i) {
        const auto &pass = vector.at("passes").at(i);
        assert(medal_of(pass.at(0)) == plan.passes[i].medal && pass.at(1) == plan.passes[i].at);
        assert(plan.passes[i].last == (i + 1 == plan.pass_count));
    }
    assert(vector.at("hit").is_null() ? !plan.hit : vector.at("hit") == *plan.hit);
    assert(vector.at("numbers") == plan.numbers);
    const bool held = plan.crowned && plan.kind == native::MedalKind::slower;
    const auto line = native::medal_line(result.now, result.ms, result.times, result.record, held);
    assert(vector.at("line") == text_of(line));
}

void test_the_dot() {
    const native::MedalResult result{
            {{26'270, 19'910, 15'970, 14'100}}, Medal::gold, Medal::diamond, 13'982, 15'383, 13'766
    };
    const auto plan = native::medal_plan(result);
    assert(close(plan.dot(0), plan.rail.at(15'383)));
    const double at_the_carrot = plan.rail.marks[3].x;
    assert(plan.dot(native::medal_times::swell - 1) < at_the_carrot);
    assert(std::abs(plan.dot(native::medal_times::swell + 60) - at_the_carrot) < 1e-6);
    assert(close(plan.dot(plan.length_ms()), plan.rail.at(13'982)));
    double last = 0;
    for (int ms = 0; ms <= plan.length_ms(); ++ms) {
        assert(plan.dot(ms) >= last - 1e-7);
        last = plan.dot(ms);
    }
}

void test_words() {
    const native::MedalTimes times{{26'270, 19'910, 15'970, 14'100}};
    assert(text_of(native::medal_aim_line(Medal::silver, times)) == "Gold at 15.970");
    assert(text_of(native::medal_aim_line(Medal::none, times)) == "Bronze at 26.270");
    assert(text_of(native::medal_aim_line(Medal::diamond, times)).empty());
    assert(text_of(native::medal_line(Medal::diamond, 13'982, times, std::nullopt)) == "The highest medal on this map");
    assert(text_of(native::medal_line(Medal::diamond, 13'702, times, 13'766)) == "Record 13.766, 0.064 faster");
    native::HudLabel<24> time;
    const std::array<std::pair<int64_t, std::string_view>, 5> written = {
            {{283, "0.283"}, {14'100, "14.100"}, {84'330, "1:24.330"}, {3'725'004, "1:02:05.004"}, {-4, "0.000"}}
    };
    for (const auto &[ms, text] : written) {
        native::format_short_time(time, ms);
        assert(time.view() == text);
    }
}
}  // namespace

int main(int argument_count, char **arguments) {
    assert(argument_count == 2);
    std::ifstream file(arguments[1]);
    const auto vectors = nlohmann::json::parse(file);
    assert(vectors.size() > 200);
    for (const auto &vector : vectors)
        test_against_the_website(vector);
    test_the_dot();
    test_words();
    std::cout << "Medal plan passed\n";
}
