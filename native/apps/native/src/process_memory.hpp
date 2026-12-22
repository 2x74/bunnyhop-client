#pragma once

namespace native {

// Settings of the C allocator that keep the process small after a map load. Call first thing in main(), before any
// thread starts.
void configure_allocator();

// Hands the pages that a load left empty back to the system. About 10 ms, so only while a map or scene is loading.
void release_unused_memory();

}  // namespace native
