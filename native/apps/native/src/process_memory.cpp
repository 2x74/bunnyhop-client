#include "process_memory.hpp"
#include <cstdlib>  // __GLIBC__
#ifdef __GLIBC__
#include <malloc.h>
#endif

namespace native {

void configure_allocator() {
#ifdef __GLIBC__
    // A map load reads, decodes and drops hundreds of MB on several threads. glibc answers by raising the size from
    // which a buffer gets pages of its own up to 32 MB, so that map files and textures land in per-thread heaps that
    // small allocations then keep from shrinking: about 60 MB more for every map played. A fixed size keeps the big
    // buffers out, and fewer heaps leave less behind. Nothing in the frame loop allocates this much.
    constexpr int own_pages_bytes = 128 * 1024;
    constexpr int trim_bytes = 256 * 1024;
    constexpr int most_heaps = 4;
    mallopt(M_MMAP_THRESHOLD, own_pages_bytes);
    mallopt(M_TRIM_THRESHOLD, trim_bytes);
    mallopt(M_ARENA_MAX, most_heaps);
#endif
}

void release_unused_memory() {
#ifdef __GLIBC__
    malloc_trim(0);
#endif
}

}  // namespace native
