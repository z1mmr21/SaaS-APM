#pragma once
#include <string>
#include <chrono>
#include <nlohmann/json.hpp>

namespace apm {

    enum class MetricType {
        CPU,
        MEMORY,
        DISK,
        NETWORK,
        PROCESS
    };

    struct Metric {
        std::string agentId;
        std::string metricName;
        MetricType type;
        double value;
        std::chrono::system_clock::time_point timestamp;
        nlohmann::json metadata;

        nlohmann::json toJson() const {
            nlohmann::json j;
            j["agentId"] = agentId;
            j["metricName"] = metricName;
            j["type"] = static_cast<int>(type);
            j["value"] = value;
            j["timestamp"] = std::chrono::system_clock::to_time_t(timestamp);
            j["metadata"] = metadata;
            return j;
        }
    };

} // namespace apm