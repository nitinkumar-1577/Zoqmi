// Keep the local server tied to the lifetime of the ZOQMI process.
// If the app crashes or is force-quit, closing stdin makes the server exit too.
#include <cstdio>
#include <cstdlib>
#include <thread>

namespace {
struct Parent {
    Parent() {
        std::thread([] {
            while (std::getchar() != EOF) {
            }
            std::_Exit(0);
        }).detach();
    }
} parent;
}
