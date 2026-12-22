#include "gl_error_check.hpp"
#include <cassert>

namespace {

using Action = native::GraphicsFailures::Action;
constexpr uint32_t invalid_operation = 0x0502;
constexpr uint32_t out_of_memory = 0x0505;
constexpr uint64_t second_ns = 1'000'000'000;

void test_one_error_does_not_close_the_game() {
    native::GraphicsFailures failures;
    assert(failures.gl(0, 0) == Action::carry_on);
    assert(failures.gl(invalid_operation, second_ns) == Action::report);
    assert(failures.gl(0, 2 * second_ns) == Action::carry_on);
    // Another one minutes later is a new one, not the same failure going on.
    assert(failures.gl(invalid_operation, 300 * second_ns) == Action::report);
    assert(failures.swap(false, 300 * second_ns) == Action::report);
    assert(failures.swap(true, 301 * second_ns) == Action::carry_on);
}

void test_errors_that_go_on_close_it() {
    native::GraphicsFailures failures;
    assert(failures.gl(invalid_operation, 0) == Action::report);
    // Said once per kind of error, not on every check.
    assert(failures.gl(invalid_operation, 4 * second_ns) == Action::carry_on);
    assert(failures.gl(out_of_memory, 5 * second_ns) == Action::report);
    assert(failures.gl(invalid_operation, 10 * second_ns) == Action::stop);
    native::GraphicsFailures swaps;
    assert(swaps.swap(false, 0) == Action::report);
    assert(swaps.swap(false, 9 * second_ns) == Action::carry_on);
    assert(swaps.swap(false, 10 * second_ns) == Action::stop);
}

void test_a_lost_context_closes_it() {
    native::GraphicsFailures failures;
    assert(failures.gl(native::GraphicsFailures::context_lost, 0) == Action::stop);
}

}  // namespace

int main() {
    test_one_error_does_not_close_the_game();
    test_errors_that_go_on_close_it();
    test_a_lost_context_closes_it();
}
