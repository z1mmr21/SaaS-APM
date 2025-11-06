void Agent::sendProcessSnapshot() {
    if (processBuffer_->isEmpty()) {
        return;
    }

    auto metrics = processBuffer_->flush();
    auto modeConfig = agentMode_.getModeConfig();

    // В ACTIVE режиме отправляем батчами по 500 метрик
    if (modeConfig.mode == CollectionMode::ACTIVE && metrics.size() > 500) {
        spdlog::info("ACTIVE mode: Sending {} process metrics in batches...", metrics.size());
        
        const size_t BATCH_SIZE = 500;
        for (size_t i = 0; i < metrics.size(); i += BATCH_SIZE) {
            size_t end = std::min(i + BATCH_SIZE, metrics.size());
            std::vector<data::Metric> batch(metrics.begin() + i, metrics.begin() + end);
            
            sendProcessBatch(batch, modeConfig);
            
            // Небольшая пауза между батчами
            std::this_thread::sleep_for(std::chrono::milliseconds(50));
        }
        return;
    }

    // PASSIVE режим или маленький батч - отправляем как обычно
    sendProcessBatch(metrics, modeConfig);
}

void Agent::sendProcessBatch(const std::vector<data::Metric>& metrics, const ModeConfig& modeConfig) {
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
