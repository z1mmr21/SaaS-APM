#pragma once
#include "Config.h"
#include "AgentMode.h"
#include "../collectors/IMetricCollector.h"
#include "../collectors/ProcessCollector.h"
#include "../models/Metric.h"
#include "../transport/MetricBuffer.h"
#include "../transport/HttpClient.h"
#include "../transport/WebSocketClient.h"
#include "../commands/CommandExecutor.h"
#include "../remote/RemoteDesktopHandler.h"
#include "../remote/ShellSession.h"
#include <vector>
#include <memory>
#include <atomic>
#include <thread>
#include <future>
#include <mutex>

namespace apm {
    namespace core {

        class Agent {
        public:
            Agent(const Config& config, const std::string& authToken);
            ~Agent();

            bool start();
            void stop();
            bool isRunning() const { return running_; }
            bool wasDeregistered() const { return deregistered_; }

            void addCollector(std::unique_ptr<collectors::IMetricCollector> collector);
            void setProcessCollector(std::unique_ptr<collectors::ProcessCollector> collector);

            void setLocalMaxTier(int tier) { policy_.setLocalMaxTier(tier); }

        private:
            void mainLoop();

            void collectSystemMetrics();
            void collectProcessMetrics();

            void sendSystemMetrics();
            void sendProcessSnapshot();
            void sendProcessBatch(const std::vector<Metric>& metrics);

            void reportSystemInfo();

            void onWebSocketMessage(const std::string& message);
            void connectWebSocket();

            void handleCommand(const nlohmann::json& json);
            void sendCommandResult(const commands::CommandResult& result);

            Config config_;
            std::string authToken_;
            AgentPolicy policy_;

            std::vector<std::unique_ptr<collectors::IMetricCollector>> systemCollectors_;
            std::unique_ptr<collectors::ProcessCollector> processCollector_;

            std::unique_ptr<transport::MetricBuffer> systemBuffer_;
            std::unique_ptr<transport::MetricBuffer> processBuffer_;

            std::unique_ptr<transport::HttpClient> httpClient_;
            std::unique_ptr<transport::WebSocketClient> wsClient_;
            std::atomic<bool> useWebSocket_;

            std::unique_ptr<commands::CommandExecutor> commandExecutor_;

            std::unique_ptr<remote::RemoteDesktopHandler> remoteDesktop_;

            std::unique_ptr<remote::ShellSession> shellSession_;

            std::atomic<bool> running_;
            std::atomic<bool> deregistered_;
            std::thread workerThread_;

            std::chrono::system_clock::time_point lastSystemCollection_;
            std::chrono::system_clock::time_point lastProcessCollection_;
            std::chrono::system_clock::time_point lastWsReconnectAttempt_;
            int wsReconnectInterval_ = 10;

            std::vector<std::future<void>> commandFutures_;
            std::mutex commandFuturesMutex_;
        };

    }
} 
