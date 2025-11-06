#pragma once
#include "Config.h"
#include "AgentMode.h"
#include "../collectors/IMetricCollector.h"
#include "../collectors/ProcessCollector.h"
#include "../transport/MetricBuffer.h"
#include "../transport/HttpClient.h"
#include <vector>
#include <memory>
#include <atomic>
#include <thread>

namespace apm {
    namespace core {

        class Agent {
        public:
            Agent(const Config& config);
            ~Agent();

            // Запуск агента
            bool start();

            // Остановка агента
            void stop();

            // Проверка работает ли агент
            bool isRunning() const { return running_; }

            // Добавить коллектор
            void addCollector(std::unique_ptr<collectors::IMetricCollector> collector);

            // Установить Process Collector (отдельно т.к. управляем им)
            void setProcessCollector(std::unique_ptr<collectors::ProcessCollector> collector);

        private:
            // Основной цикл агента
            void mainLoop();

            // Сбор метрик (системных)
            void collectSystemMetrics();

            // Сбор метрик процессов (в зависимости от режима)
            void collectProcessMetrics();

            // Отправка системных метрик
            void sendSystemMetrics();

            // Отправка снимка процессов
            void sendProcessSnapshot();

            // Проверка режима работы с сервера
            void checkAgentMode();

            Config config_;
            AgentMode agentMode_;

            // Коллекторы
            std::vector<std::unique_ptr<collectors::IMetricCollector>> systemCollectors_;
            std::unique_ptr<collectors::ProcessCollector> processCollector_;

            // Буферы
            std::unique_ptr<transport::MetricBuffer> systemBuffer_;
            std::unique_ptr<transport::MetricBuffer> processBuffer_;

            std::unique_ptr<transport::HttpClient> httpClient_;

            std::atomic<bool> running_;
            std::thread workerThread_;

            // Тайминги
            std::chrono::system_clock::time_point lastSystemCollection_;
            std::chrono::system_clock::time_point lastProcessCollection_;
        };

    } // namespace core
} // namespace apm