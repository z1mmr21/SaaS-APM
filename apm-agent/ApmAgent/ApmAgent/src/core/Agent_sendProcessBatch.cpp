#include "Agent.h"
#include <spdlog/spdlog.h>
#include <chrono>
#include <thread>
#include <algorithm>

namespace apm {
    namespace core {

        void Agent::sendProcessSnapshot() {
            if (processBuffer_->isEmpty()) {
                return;
            }

            auto metrics = processBuffer_->flush();

            if (metrics.size() > 500) {
                spdlog::debug("Sending {} process metrics in batches...", metrics.size());

                const size_t BATCH_SIZE = 500;
                for (size_t i = 0; i < metrics.size(); i += BATCH_SIZE) {
                    size_t end = (std::min)(i + BATCH_SIZE, metrics.size());
                    std::vector<Metric> batch(metrics.begin() + i, metrics.begin() + end);

                    sendProcessBatch(batch);

                    std::this_thread::sleep_for(std::chrono::milliseconds(50));
                }
                return;
            }

            sendProcessBatch(metrics);
        }

        void Agent::sendProcessBatch(const std::vector<Metric>& metrics) {
            spdlog::debug("Sending {} process metrics...", metrics.size());

            nlohmann::json jsonArray = nlohmann::json::array();
            for (const auto& metric : metrics) {
                jsonArray.push_back(metric.toJson());
            }

            nlohmann::json payload;
            payload["agentId"] = config_.getAgentId();
            payload["timestamp"] = std::chrono::system_clock::to_time_t(
                std::chrono::system_clock::now());
            payload["mode"] = "monitoring";
            payload["metrics"] = jsonArray;

            if (useWebSocket_ && wsClient_ && wsClient_->isConnected()) {
                payload["type"] = "metrics.process";
                if (wsClient_->send(payload.dump())) {
                    spdlog::debug("WS: Process metrics sent ({} metrics)", metrics.size());
                    return;
                }
                spdlog::warn("WS: Send failed, falling back to HTTP");
                useWebSocket_ = false;
            }

            // HTTP fallback
            payload.erase("type");
            payload.erase("metrics");
            payload["processes"] = jsonArray;

            try {
                auto response = httpClient_->post("/api/processes/snapshot", payload);
                if (response.success) {
                    spdlog::debug("Process snapshot sent (status: {})", response.statusCode);
                }
                else {
                    spdlog::error("Failed to send process snapshot (status: {})", response.statusCode);
                    if (processBuffer_->size() < 1500) {
                        processBuffer_->add(metrics);
                    }
                }
            }
            catch (const std::exception& e) {
                spdlog::error("Exception sending process snapshot: {}", e.what());
                if (processBuffer_->size() < 1500) {
                    processBuffer_->add(metrics);
                }
            }
        }

    } 
} 
