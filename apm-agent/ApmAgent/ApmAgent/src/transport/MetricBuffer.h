#pragma once
#include "../models/Metric.h"
#include <vector>
#include <deque>
#include <mutex>
#include <chrono>

namespace apm {
    namespace transport {

        class MetricBuffer {
        public:
            MetricBuffer(size_t maxSize = 1000);
            void add(const Metric& metric);
            void add(const std::vector<Metric>& metrics);
            std::vector<Metric> flush();
            std::vector<Metric> peek() const;
            bool isFull() const;
            bool isEmpty() const;
            size_t size() const;
            bool shouldFlush(int flushIntervalSeconds) const;
            void clear();

        private:
            std::deque<Metric> buffer_;
            size_t maxSize_;
            mutable std::mutex mutex_;
            std::chrono::system_clock::time_point lastFlushTime_;
        };

    } 
} 