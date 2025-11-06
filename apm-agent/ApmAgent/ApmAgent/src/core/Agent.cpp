#include "Agent.h"
#include <spdlog/spdlog.h>
#include <chrono>
#include <thread>

namespace apm {
    namespace core {

        Agent::Agent(const Config& config)
            : config_(config)
            , running_(false)
        {
            // Буферы ТОЛЬКО для retry (небольшие)
            systemBuffer_ = std::make_unique<transport::MetricBuffer>(500);
            processBuffer_ = std::make_unique<transport::MetricBuffer>(2000);

            // HTTP клиент
            httpClient_ = std::make_unique<transport::HttpClient>(
                config_.getServerConfig().url,
                config_.getServerConfig().timeoutSeconds
            );

            httpClient_->setHeader("X-Agent-Id", config_.getAgentId());
            httpClient_->setHeader("X-Agent-Name", config_.getAgentConfig().name);
        }

        Agent::~Agent() {
            stop();
        }

        void Agent::addCollector(std::unique_ptr<collectors::IMetricCollector> collector) {
            systemCollectors_.push_back(std::move(collector));
        }

        void Agent::setProcessCollector(std::unique_ptr<collectors::ProcessCollector> collector) {
            processCollector_ = std::move(collector);
        }

        bool Agent::start() {
            if (running_) {
                spdlog::warn("Agent is already running");
                return false;
            }

            spdlog::info("Starting APM Agent...");
            spdlog::info("Agent ID: {}", config_.getAgentId());
            spdlog::info("System collectors: {}", systemCollectors_.size());

            running_ = true;
            lastSystemCollection_ = std::chrono::system_clock::now();
            lastProcessCollection_ = std::chrono::system_clock::now();

            workerThread_ = std::thread(&Agent::mainLoop, this);

            spdlog::info("APM Agent started successfully");
            return true;
        }

        void Agent::stop() {
            if (!running_) {
                return;
            }

            spdlog::info("Stopping APM Agent...");
            running_ = false;

            if (workerThread_.joinable()) {
                workerThread_.join();
            }

            // Отправляем оставшиеся метрики из retry-буфера
            if (!systemBuffer_->isEmpty()) {
                spdlog::info("Flushing remaining system metrics...");
                sendSystemMetrics();
            }

            if (!processBuffer_->isEmpty()) {
                spdlog::info("Flushing remaining process metrics...");
                sendProcessSnapshot();
            }

            spdlog::info("APM Agent stopped");
        }

        void Agent::mainLoop() {
            spdlog::info("Agent main loop started");

            const int MODE_CHECK_INTERVAL = 30; // Проверяем режим каждые 30 секунд

            while (running_) {
                auto now = std::chrono::system_clock::now();

                // Проверяем режим для Process Collector
                if (agentMode_.shouldCheckMode(MODE_CHECK_INTERVAL)) {
                    checkAgentMode();
                }

                auto modeConfig = agentMode_.getModeConfig();

                // === СБОР И ОТПРАВКА СИСТЕМНЫХ МЕТРИК ===
                auto elapsedSystem = std::chrono::duration_cast<std::chrono::seconds>(
                    now - lastSystemCollection_).count();

                if (elapsedSystem >= config_.getAgentConfig().collectIntervalSeconds) {
                    collectSystemMetrics();
                    sendSystemMetrics(); // Отправляем сразу!
                    lastSystemCollection_ = now;
                }

                // === СБОР И ОТПРАВКА МЕТРИК ПРОЦЕССОВ ===
                if (processCollector_) {
                    auto elapsedProcess = std::chrono::duration_cast<std::chrono::seconds>(
                        now - lastProcessCollection_).count();

                    int processInterval = modeConfig.intervalSeconds;
                    if (elapsedProcess >= processInterval) {
                        collectProcessMetrics();
                        sendProcessSnapshot(); // Отправляем сразу!
                        lastProcessCollection_ = now;
                    }
                }

                // Спим 1 секунду
                std::this_thread::sleep_for(std::chrono::seconds(1));
            }

            spdlog::info("Agent main loop stopped");
        }

        void Agent::collectSystemMetrics() {
            spdlog::info("Collecting system metrics...");

            int totalMetrics = 0;
            auto startTime = std::chrono::high_resolution_clock::now();

            for (auto& collector : systemCollectors_) {
                if (!collector->isEnabled()) {
                    continue;
                }

                try {
                    auto metrics = collector->collect();
                    systemBuffer_->add(metrics);
                    totalMetrics += metrics.size();

                    spdlog::debug("{} collected {} metrics",
                        collector->getName(), metrics.size());
                }
                catch (const std::exception& e) {
                    spdlog::error("Error collecting from {}: {}",
                        collector->getName(), e.what());
                }
            }

            auto endTime = std::chrono::high_resolution_clock::now();
            auto duration = std::chrono::duration_cast<std::chrono::milliseconds>(
                endTime - startTime).count();

            spdlog::info("Collected {} system metrics in {} ms", totalMetrics, duration);
        }

        void Agent::collectProcessMetrics() {
            if (!processCollector_) {
                return;
            }

            auto modeConfig = agentMode_.getModeConfig();
            auto startTime = std::chrono::high_resolution_clock::now();

            // Настраиваем Process Collector в зависимости от режима
            if (modeConfig.mode == CollectionMode::ACTIVE) {
                spdlog::info("Collecting ALL processes (ACTIVE mode)...");
                processCollector_->setCollectAll(true);
            }
            else {
                spdlog::info("Collecting top {} processes (PASSIVE mode)...",
                    modeConfig.topProcessCount);
                processCollector_->setCollectAll(false);
                processCollector_->setTopN(modeConfig.topProcessCount);
            }

            try {
                auto metrics = processCollector_->collect();
                processBuffer_->add(metrics);

                auto endTime = std::chrono::high_resolution_clock::now();
                auto duration = std::chrono::duration_cast<std::chrono::milliseconds>(
                    endTime - startTime).count();

                spdlog::info("Collected {} process metrics in {} ms",
                    metrics.size(), duration);
            }
            catch (const std::exception& e) {
                spdlog::error("Error collecting processes: {}", e.what());
            }
        }

        void Agent::sendSystemMetrics() {
            if (systemBuffer_->isEmpty()) {
                return;
            }

            auto metrics = systemBuffer_->flush();
            spdlog::info("Sending {} system metrics...", metrics.size());

            nlohmann::json jsonArray = nlohmann::json::array();
            for (const auto& metric : metrics) {
                jsonArray.push_back(metric.toJson());
            }

            nlohmann::json payload;
            payload["agentId"] = config_.getAgentId();
            payload["timestamp"] = std::chrono::system_clock::to_time_t(
                std::chrono::system_clock::now());
            payload["metrics"] = jsonArray;

            auto startTime = std::chrono::high_resolution_clock::now();

            try {
                auto response = httpClient_->post("/api/metrics", payload);

                auto endTime = std::chrono::high_resolution_clock::now();
                auto duration = std::chrono::duration_cast<std::chrono::milliseconds>(
                    endTime - startTime).count();

                if (response.success) {
                    spdlog::info("✓ System metrics sent in {} ms (status: {})",
                        duration, response.statusCode);
                }
                else {
                    spdlog::error("✗ Failed to send system metrics (status: {}, {} ms)",
                        response.statusCode, duration);

                    // Retry буфер (макс 500 метрик)
                    if (systemBuffer_->size() < 400) {
                        systemBuffer_->add(metrics);
                        spdlog::info("→ Metrics queued for retry (buffer: {})",
                            systemBuffer_->size());
                    }
                    else {
                        spdlog::warn("→ Retry buffer full, dropping {} metrics",
                            metrics.size());
                    }
                }
            }
            catch (const std::exception& e) {
                spdlog::error("✗ Exception sending metrics: {}", e.what());

                if (systemBuffer_->size() < 400) {
                    systemBuffer_->add(metrics);
                }
            }
        }

        void Agent::sendProcessSnapshot() {
            if (processBuffer_->isEmpty()) {
                return;
            }

            auto metrics = processBuffer_->flush();
            auto modeConfig = agentMode_.getModeConfig();

            spdlog::info("Sending {} process metrics...", metrics.size());

            nlohmann::json jsonArray = nlohmann::json::array();
            for (const auto& metric : metrics) {
                jsonArray.push_back(metric.toJson());
            }

            nlohmann::json payload;
            payload["agentId"] = config_.getAgentId();
            payload["timestamp"] = std::chrono::system_clock::to_time_t(
                std::chrono::system_clock::now());
            payload["mode"] = (modeConfig.mode == CollectionMode::ACTIVE) ?
                "active" : "passive";
            payload["processes"] = jsonArray;

            auto startTime = std::chrono::high_resolution_clock::now();

            try {
                auto response = httpClient_->post("/api/processes/snapshot", payload);

                auto endTime = std::chrono::high_resolution_clock::now();
                auto duration = std::chrono::duration_cast<std::chrono::milliseconds>(
                    endTime - startTime).count();

                if (response.success) {
                    spdlog::info("✓ Process snapshot sent in {} ms (status: {})",
                        duration, response.statusCode);
                }
                else {
                    spdlog::error("✗ Failed to send process snapshot (status: {}, {} ms)",
                        response.statusCode, duration);

                    // В PASSIVE режиме пытаемся retry
                    // В ACTIVE режиме данные быстро устаревают - не возвращаем
                    if (modeConfig.mode == CollectionMode::PASSIVE) {
                        if (processBuffer_->size() < 1500) {
                            processBuffer_->add(metrics);
                            spdlog::info("→ Process metrics queued for retry (buffer: {})",
                                processBuffer_->size());
                        }
                        else {
                            spdlog::warn("→ Retry buffer full, dropping process metrics");
                        }
                    }
                    else {
                        spdlog::debug("→ ACTIVE mode: skipping retry (fresh data soon)");
                    }
                }
            }
            catch (const std::exception& e) {
                spdlog::error("✗ Exception sending process snapshot: {}", e.what());

                if (modeConfig.mode == CollectionMode::PASSIVE &&
                    processBuffer_->size() < 1500) {
                    processBuffer_->add(metrics);
                }
            }
        }

        void Agent::checkAgentMode() {
            spdlog::debug("Checking agent mode from server...");

            try {
                std::string path = "/api/agents/" + config_.getAgentId() + "/mode";
                auto response = httpClient_->get(path);

                if (response.success) {
                    agentMode_.updateFromJson(response.body);
                    agentMode_.markModeChecked();
                }
                else {
                    spdlog::debug("Mode check returned status: {}", response.statusCode);
                }
            }
            catch (const std::exception& e) {
                spdlog::debug("Mode check failed: {}", e.what());
            }
        }

    } // namespace core
} // namespace apm
