#pragma once
#include <string>
#include <nlohmann/json.hpp>

namespace apm {
    namespace core {

        struct AgentConfig {
            std::string id;
            std::string name;
            int collectIntervalSeconds;
            int batchSize;
        };

        struct ServerConfig {
            std::string url;
            int timeoutSeconds;
            int retryAttempts;
        };

        struct CollectorConfig {
            bool cpuEnabled;
            bool memoryEnabled;
            bool diskEnabled;
            bool networkEnabled;
        };

        struct BufferConfig {
            int maxSize;
            int flushIntervalSeconds;
        };

        struct LoggingConfig {
            std::string level;
            std::string file;
        };

        class Config {
        public:
            Config();
    
            bool loadFromFile(const std::string& filePath);
            bool loadFromJson(const nlohmann::json& json);
    
            const AgentConfig& getAgentConfig() const { return agentConfig_; }
            const ServerConfig& getServerConfig() const { return serverConfig_; }
            const CollectorConfig& getCollectorConfig() const { return collectorConfig_; }
            const BufferConfig& getBufferConfig() const { return bufferConfig_; }
            const LoggingConfig& getLoggingConfig() const { return loggingConfig_; }
    
            void setAgentId(const std::string& id) { agentConfig_.id = id; }
            std::string getAgentId() const { return agentConfig_.id; }

        private:
            AgentConfig agentConfig_;
            ServerConfig serverConfig_;
            CollectorConfig collectorConfig_;
            BufferConfig bufferConfig_;
            LoggingConfig loggingConfig_;
    
            void setDefaults();
        };

    } 
} 
