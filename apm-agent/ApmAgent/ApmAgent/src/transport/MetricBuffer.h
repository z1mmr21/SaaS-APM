#pragma once
#include "../models/Metric.h"
#include <vector>
#include <mutex>
#include <chrono>

namespace apm {
    namespace transport {

        class MetricBuffer {
        public:
            MetricBuffer(size_t maxSize = 1000);

            // Добавить метрику в буфер
            void add(const Metric& metric);
            void add(const std::vector<Metric>& metrics);

            // Получить все метрики и очистить буфер
            std::vector<Metric> flush();

            // Получить метрики без очистки буфера
            std::vector<Metric> peek() const;

            // Проверки
            bool isFull() const;
            bool isEmpty() const;
            size_t size() const;

            // Автоматический flush по времени
            bool shouldFlush(int flushIntervalSeconds) const;

            // Очистить буфер
            void clear();

        private:
            std::vector<Metric> buffer_;
            size_t maxSize_;
            mutable std::mutex mutex_;
            std::chrono::system_clock::time_point lastFlushTime_;
        };

    } // namespace transport
} // namespace apm