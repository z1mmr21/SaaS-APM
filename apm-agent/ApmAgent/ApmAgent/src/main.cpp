#include <iostream>
#include <windows.h>
#include <csignal>
#include "core/Config.h"
#include "core/Agent.h"
#include "utils/Logger.h"
#include "utils/HardwareId.h"
#include "collectors/CpuCollector.h"
#include "collectors/MemoryCollector.h"
#include "collectors/DiskCollector.h"
#include "collectors/NetworkCollector.h"
#include "collectors/ProcessCollector.h"

using namespace apm;

core::Agent* g_agent = nullptr;

void signalHandler(int signal) {
    if (signal == SIGINT || signal == SIGTERM) {
        spdlog::info("Received shutdown signal");
        if (g_agent) {
            g_agent->stop();
        }
    }
}

int main() {
    std::cout << "=== APM Agent Starting ===" << std::endl;

    // Загрузка конфигурации
    core::Config config;
    if (!config.loadFromFile("config/agent_config.json")) {
        std::cerr << "Failed to load config, using defaults" << std::endl;
    }

    // Инициализация логгера
    utils::Logger::initialize(
        config.getLoggingConfig().file,
        config.getLoggingConfig().level
    );

    spdlog::info("APM Agent initializing...");

    // Получаем Agent ID
    if (config.getAgentId().empty()) {
        std::string agentId = utils::HardwareId::getOrCreateAgentId();
        config.setAgentId(agentId);
    }

    // Создаем агента
    core::Agent agent(config);
    g_agent = &agent;

    signal(SIGINT, signalHandler);
    signal(SIGTERM, signalHandler);

    // Добавляем системные коллекторы
    if (config.getCollectorConfig().cpuEnabled) {
        spdlog::info("Adding CPU Collector");
        agent.addCollector(std::make_unique<collectors::CpuCollector>(
            config.getAgentId()));
    }

    if (config.getCollectorConfig().memoryEnabled) {
        spdlog::info("Adding Memory Collector");
        agent.addCollector(std::make_unique<collectors::MemoryCollector>(
            config.getAgentId()));
    }

    if (config.getCollectorConfig().diskEnabled) {
        spdlog::info("Adding Disk Collector");
        agent.addCollector(std::make_unique<collectors::DiskCollector>(
            config.getAgentId()));
    }

    if (config.getCollectorConfig().networkEnabled) {
        spdlog::info("Adding Network Collector");
        agent.addCollector(std::make_unique<collectors::NetworkCollector>(
            config.getAgentId()));
    }

    // Добавляем Process Collector отдельно
    spdlog::info("Adding Process Collector (dual-mode)");
    agent.setProcessCollector(std::make_unique<collectors::ProcessCollector>(
        config.getAgentId(),
        false,  // Начинаем с passive режима
        20      // Топ-20 по умолчанию
    ));

    // Запускаем агента
    if (!agent.start()) {
        spdlog::error("Failed to start agent");
        utils::Logger::shutdown();
        return 1;
    }

    spdlog::info("Agent is running. Press Ctrl+C to stop.");
    spdlog::info("Mode: PASSIVE (top-20 processes every 60s)");
    spdlog::info("Backend can switch to ACTIVE mode via /api/agents/{id}/mode");

    while (agent.isRunning()) {
        std::this_thread::sleep_for(std::chrono::seconds(1));
    }

    spdlog::info("APM Agent shutting down");
    utils::Logger::shutdown();

    std::cout << "=== APM Agent Stopped ===" << std::endl;
    return 0;
}
