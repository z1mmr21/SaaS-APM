#pragma once
#include <string>

namespace apm {

    struct SystemInfo {
        std::string hostname;
        std::string os_version;
        std::string architecture;
        int cpu_cores;
        unsigned long long total_memory_mb;
        std::string ip_address;
    };

} // namespace apm