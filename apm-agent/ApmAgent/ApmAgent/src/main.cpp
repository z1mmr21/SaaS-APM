#include <iostream>
#include <windows.h>
#include <csignal>
#include "core/Config.h"
#include "core/Agent.h"
#include "auth/RegistrationManager.h"
#include "utils/Logger.h"
#include "utils/HardwareId.h"
#include "collectors/CpuCollector.h"
#include "collectors/MemoryCollector.h"
#include "collectors/DiskCollector.h"
#include "collectors/NetworkCollector.h"
#include "collectors/ProcessCollector.h"

using namespace apm;

core::Agent* g_agent = nullptr;
std::atomic<bool> g_shutdown(false);

static const char* REG_KEY = "SOFTWARE\\ApmMonitoring";
static const char* REG_MAXTIER = "MaxTier";

static int loadMaxTierFromRegistry() {
    HKEY hKey;
    if (RegOpenKeyExA(HKEY_LOCAL_MACHINE, REG_KEY, 0, KEY_READ, &hKey) != ERROR_SUCCESS) {
        return 0; // Not set
    }

    DWORD value = 0;
    DWORD size = sizeof(value);
    DWORD type = REG_DWORD;

    if (RegQueryValueExA(hKey, REG_MAXTIER, NULL, &type, (LPBYTE)&value, &size) == ERROR_SUCCESS) {
        RegCloseKey(hKey);
        return (int)value;
    }

    RegCloseKey(hKey);
    return 0; // Not set
}

static bool saveMaxTierToRegistry(int tier) {
    HKEY hKey;
    DWORD disposition;
    if (RegCreateKeyExA(HKEY_LOCAL_MACHINE, REG_KEY, 0, NULL,
        REG_OPTION_NON_VOLATILE, KEY_WRITE, NULL, &hKey, &disposition) != ERROR_SUCCESS) {
        return false;
    }

    DWORD value = (DWORD)tier;
    bool ok = RegSetValueExA(hKey, REG_MAXTIER, 0, REG_DWORD,
        (const BYTE*)&value, sizeof(value)) == ERROR_SUCCESS;

    RegCloseKey(hKey);
    return ok;
}

static void clearMaxTierFromRegistry() {
    HKEY hKey;
    if (RegOpenKeyExA(HKEY_LOCAL_MACHINE, REG_KEY, 0, KEY_WRITE, &hKey) == ERROR_SUCCESS) {
        RegDeleteValueA(hKey, REG_MAXTIER);
        RegCloseKey(hKey);
    }
}

static void clearConsole() {
    HANDLE hConsole = GetStdHandle(STD_OUTPUT_HANDLE);
    CONSOLE_SCREEN_BUFFER_INFO csbi;
    DWORD written;

    if (GetConsoleScreenBufferInfo(hConsole, &csbi)) {
        DWORD size = csbi.dwSize.X * csbi.dwSize.Y;
        COORD topLeft = { 0, 0 };
        FillConsoleOutputCharacterA(hConsole, ' ', size, topLeft, &written);
        FillConsoleOutputAttribute(hConsole, csbi.wAttributes, size, topLeft, &written);
        SetConsoleCursorPosition(hConsole, topLeft);
    }
}

void signalHandler(int signal) {
    if (signal == SIGINT || signal == SIGTERM) {
        spdlog::info("Received shutdown signal");
        g_shutdown = true;
        if (g_agent) {
            g_agent->stop();
        }
    }
}

static bool promptForCode(auth::RegistrationManager& registration) {
    while (!g_shutdown) {
        std::cout << std::endl;
        std::cout << "========================================" << std::endl;
        std::cout << "  Agent is not registered." << std::endl;
        std::cout << "  Get a connection code from the dashboard" << std::endl;
        std::cout << "  (Settings -> Add Agent)" << std::endl;
        std::cout << "========================================" << std::endl;
        std::cout << std::endl;
        std::cout << "Enter connection code (or 'quit' to exit): ";

        std::string code;
        if (!std::getline(std::cin, code)) {
            return false;
        }

        code.erase(0, code.find_first_not_of(" \t\r\n"));
        code.erase(code.find_last_not_of(" \t\r\n") + 1);

        if (code == "quit" || code == "exit" || code == "q") {
            return false;
        }

        if (code.empty()) {
            std::cout << "No code entered. Try again." << std::endl;
            continue;
        }

        std::cout << "Registering agent..." << std::endl;

        if (registration.registerWithCode(code)) {
            std::cout << "Registration successful!" << std::endl;
            std::cout << "Agent ID: " << registration.getAgentId() << std::endl;
            std::cout << std::endl;
            return true;
        }

        std::cerr << "Registration failed. Check the code and try again." << std::endl;
    }
    return false;
}

static int promptForTier() {
    std::cout << std::endl;
    std::cout << "========================================" << std::endl;
    std::cout << "  Select security level:" << std::endl;
    std::cout << "  [1] Monitoring only (view processes, services, files)" << std::endl;
    std::cout << "  [2] Standard control (+ kill/start processes, manage services)" << std::endl;
    std::cout << "  [3] Full access (+ shell, file write - USE WITH CAUTION)" << std::endl;
    std::cout << "========================================" << std::endl;
    std::cout << std::endl;
    std::cout << "Enter choice (1-3): ";

    std::string choice;
    std::getline(std::cin, choice);

    choice.erase(0, choice.find_first_not_of(" \t\r\n"));
    choice.erase(choice.find_last_not_of(" \t\r\n") + 1);

    int maxTier;
    if (choice == "1") maxTier = 1;
    else if (choice == "2") maxTier = 2;
    else if (choice == "3") maxTier = 3;
    else {
        std::cout << "Invalid choice, defaulting to Tier 1 (monitoring only)" << std::endl;
        maxTier = 1;
    }

    if (saveMaxTierToRegistry(maxTier)) {
        std::cout << "Security level " << maxTier << " saved." << std::endl;
    }
    else {
        std::cerr << "Warning: Could not save security level to registry (run as admin)" << std::endl;
    }
    std::cout << std::endl;
    return maxTier;
}

int main() {
    std::cout << "=== APM Agent Starting ===" << std::endl;

    core::Config config;
    if (!config.loadFromFile("config/agent_config.json")) {
        std::cerr << "Failed to load config, using defaults" << std::endl;
    }

    utils::Logger::initialize(
        config.getLoggingConfig().file,
        config.getLoggingConfig().level
    );

    spdlog::info("APM Agent initializing...");

    signal(SIGINT, signalHandler);
    signal(SIGTERM, signalHandler);

    while (!g_shutdown) {

        auth::RegistrationManager registration(
            config.getServerConfig().url,
            config.getServerConfig().timeoutSeconds
        );

        bool needsRegistration = !registration.checkRegistration();

        if (!needsRegistration) {
            std::cout << "Validating existing registration..." << std::endl;
            if (!registration.validateTokenWithServer()) {
                std::cout << "Saved token is no longer valid." << std::endl;
                spdlog::warn("Saved token rejected by server, clearing registration");
                registration.clearRegistration();
                needsRegistration = true;
            }
        }

        if (needsRegistration) {
            if (!promptForCode(registration)) {
                break; 
            }
        }

        config.setAgentId(registration.getAgentId());
        std::string authToken = registration.getToken();

        spdlog::info("Agent ID: {}", config.getAgentId());
        spdlog::info("Auth token: {}...", authToken.substr(0, 8));

        int maxTier = loadMaxTierFromRegistry();
        if (maxTier == 0) {
            maxTier = promptForTier();
        }

        std::string tierNames[] = { "", "Monitoring only", "Standard control", "Full access" };
        spdlog::info("Security tier: {} ({})", maxTier, tierNames[maxTier]);

        core::Agent agent(config, authToken);
        agent.setLocalMaxTier(maxTier);
        g_agent = &agent;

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

        spdlog::info("Adding Process Collector (all processes)");
        agent.setProcessCollector(std::make_unique<collectors::ProcessCollector>(
            config.getAgentId(),
            true,   
            0      
        ));

        if (!agent.start()) {
            spdlog::error("Failed to start agent");
            break;
        }

        spdlog::info("Agent is running. Press Ctrl+C to stop.");
        spdlog::info("Monitoring mode: all metrics every 5s (configurable via dashboard)");
        spdlog::info("Remote control: tier {} max", maxTier);

        while (agent.isRunning()) {
            std::this_thread::sleep_for(std::chrono::seconds(1));
        }

        g_agent = nullptr;

        if (agent.wasDeregistered()) {
            spdlog::warn("Agent was deregistered remotely. Resetting...");

            registration.clearRegistration();
            clearMaxTierFromRegistry();

            clearConsole();

            std::cout << std::endl;
            std::cout << "================================================" << std::endl;
            std::cout << "  Agent was deleted from the dashboard." << std::endl;
            std::cout << "  Registration cleared. Waiting for new code..." << std::endl;
            std::cout << "================================================" << std::endl;

            continue;
        }

        break;
    }

    spdlog::info("APM Agent shutting down");
    utils::Logger::shutdown();

    std::cout << "=== APM Agent Stopped ===" << std::endl;
    return 0;
}
