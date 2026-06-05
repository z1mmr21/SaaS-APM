#include "Config.h"
#include <fstream>
#include <iostream>

namespace apm {
    namespace core {

        Config::Config() {
            setDefaults();
        }

        void Config::setDefaults() {
            agentConfig_.id = "";
            agentConfig_.name = "Windows-Agent-Default";
            agentConfig_.collectIntervalSeconds = 60;
            agentConfig_.batchSize = 100;

            serverConfig_.url = "http://localhost:5000/";
            serverConfig_.timeoutSeconds = 30;
            serverConfig_.retryAttempts = 3;

            collectorConfig_.cpuEnabled = true;
            collectorConfig_.memoryEnabled = true;
            collectorConfig_.diskEnabled = true;
            collectorConfig_.networkEnabled = true;

            bufferConfig_.maxSize = 1000;
            bufferConfig_.flushIntervalSeconds = 300;

            loggingConfig_.level = "info";
            loggingConfig_.file = "logs/agent.log";
        }

        bool Config::loadFromFile(const std::string& filePath) {
            try {
                std::ifstream file(filePath);
                if (!file.is_open()) {
                    std::cerr << "Failed to open config file: " << filePath << std::endl;
                    return false;
                }

                nlohmann::json json;
                file >> json;
                return loadFromJson(json);

            } catch (const std::exception& e) {
                std::cerr << "Error loading config: " << e.what() << std::endl;
                return false;
            }
        }

        bool Config::loadFromJson(const nlohmann::json& json) {
            try {
                if (json.contains("agent")) {
                    auto agent = json["agent"];
                    if (agent.contains("id")) agentConfig_.id = agent["id"].get<std::string>();
                    if (agent.contains("name")) agentConfig_.name = agent["name"].get<std::string>();
                    if (agent.contains("collect_interval_seconds")) 
                        agentConfig_.collectIntervalSeconds = agent["collect_interval_seconds"].get<int>();
                    if (agent.contains("batch_size")) 
                        agentConfig_.batchSize = agent["batch_size"].get<int>();
                }

                if (json.contains("server")) {
                    auto server = json["server"];
                    if (server.contains("url")) serverConfig_.url = server["url"].get<std::string>();
                    if (server.contains("timeout_seconds")) 
                        serverConfig_.timeoutSeconds = server["timeout_seconds"].get<int>();
                    if (server.contains("retry_attempts")) 
                        serverConfig_.retryAttempts = server["retry_attempts"].get<int>();
                }

                if (json.contains("collectors")) {
                    auto collectors = json["collectors"];
                    if (collectors.contains("cpu") && collectors["cpu"].contains("enabled"))
                        collectorConfig_.cpuEnabled = collectors["cpu"]["enabled"].get<bool>();
                    if (collectors.contains("memory") && collectors["memory"].contains("enabled"))
                        collectorConfig_.memoryEnabled = collectors["memory"]["enabled"].get<bool>();
                    if (collectors.contains("disk") && collectors["disk"].contains("enabled"))
                        collectorConfig_.diskEnabled = collectors["disk"]["enabled"].get<bool>();
                    if (collectors.contains("network") && collectors["network"].contains("enabled"))
                        collectorConfig_.networkEnabled = collectors["network"]["enabled"].get<bool>();
                }

                if (json.contains("buffer")) {
                    auto buffer = json["buffer"];
                    if (buffer.contains("max_size")) 
                        bufferConfig_.maxSize = buffer["max_size"].get<int>();
                    if (buffer.contains("flush_interval_seconds")) 
                        bufferConfig_.flushIntervalSeconds = buffer["flush_interval_seconds"].get<int>();
                }

                if (json.contains("logging")) {
                    auto logging = json["logging"];
                    if (logging.contains("level")) loggingConfig_.level = logging["level"].get<std::string>();
                    if (logging.contains("file")) loggingConfig_.file = logging["file"].get<std::string>();
                }

                return true;

            } catch (const std::exception& e) {
                std::cerr << "Error parsing config JSON: " << e.what() << std::endl;
                return false;
            }
        }

    } 
} 
