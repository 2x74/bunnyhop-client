#pragma once

namespace native {

// Settings of the C allocator that keep the process small after a map load. Call first thing in main(), before any
// thread starts.
void configure_allocator();

}  // namespace native
