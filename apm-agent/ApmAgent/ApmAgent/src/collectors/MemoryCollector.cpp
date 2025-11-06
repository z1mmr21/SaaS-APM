#include "MemoryCollector.h"
#include <spdlog/spdlog.h>

namespace apm {
    namespace collectors {

        MemoryCollector::MemoryCollector(const std::string& agentId)
            : agentId_(agentId)
            , enabled_(true)
        {
            spdlog::info("Memory Collector initialized");
        }

        std::vector<Metric> MemoryCollector::collect() {
            std::vector<Metric> metrics;

            if (!enabled_) {
                return metrics;
            }

            MEMORYSTATUSEX memInfo;
            memInfo.dwLength = sizeof(MEMORYSTATUSEX);

            if (!GlobalMemoryStatusEx(&memInfo)) {
                spdlog::error("Failed to get memory status");
                return metrics;
            }

            auto timestamp = std::chrono::system_clock::now();

            // Total Physical Memory
            Metric totalMem;
            totalMem.agentId = agentId_;
            totalMem.metricName = "memory.total.bytes";
            totalMem.type = MetricType::MEMORY;
            totalMem.value = static_cast<double>(memInfo.ullTotalPhys);
            totalMem.timestamp = timestamp;
            metrics.push_back(totalMem);

            // Available Physical Memory
            Metric availMem;
            availMem.agentId = agentId_;
            availMem.metricName = "memory.available.bytes";
            availMem.type = MetricType::MEMORY;
            availMem.value = static_cast<double>(memInfo.ullAvailPhys);
            availMem.timestamp = timestamp;
            metrics.push_back(availMem);

            // Memory Usage Percentage
            Metric usagePercent;
            usagePercent.agentId = agentId_;
            usagePercent.metricName = "memory.usage.percent";
            usagePercent.type = MetricType::MEMORY;
            usagePercent.value = static_cast<double>(memInfo.dwMemoryLoad);
            usagePercent.timestamp = timestamp;
            metrics.push_back(usagePercent);

            spdlog::debug("Memory Usage: {}%, Available: {} MB",
                memInfo.dwMemoryLoad,
                memInfo.ullAvailPhys / (1024 * 1024));

            return metrics;
        }

    } // namespace collectors
} // namespace apm