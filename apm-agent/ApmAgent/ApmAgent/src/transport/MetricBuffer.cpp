#include "MetricBuffer.h"
#include <spdlog/spdlog.h>

namespace apm {
    namespace transport {

        MetricBuffer::MetricBuffer(size_t maxSize)
            : maxSize_(maxSize)
            , lastFlushTime_(std::chrono::system_clock::now())
        {
        }

        void MetricBuffer::add(const Metric& metric) {
            std::lock_guard<std::mutex> lock(mutex_);

            if (buffer_.size() >= maxSize_) {
                size_t dropCount = maxSize_ / 10;
                if (dropCount < 1) dropCount = 1;
                buffer_.erase(buffer_.begin(), buffer_.begin() + dropCount);
                spdlog::debug("Buffer full ({}/{}), dropped {} oldest metrics", buffer_.size(), maxSize_, dropCount);
            }

            buffer_.push_back(metric);
        }

        void MetricBuffer::add(const std::vector<Metric>& metrics) {
            std::lock_guard<std::mutex> lock(mutex_);

            size_t spaceNeeded = (buffer_.size() + metrics.size() > maxSize_)
                ? (buffer_.size() + metrics.size() - maxSize_)
                : 0;

            if (spaceNeeded > 0) {
                size_t dropCount = spaceNeeded;
                if (dropCount > buffer_.size()) dropCount = buffer_.size();
                buffer_.erase(buffer_.begin(), buffer_.begin() + dropCount);
                spdlog::debug("Buffer overflow: dropped {} old metrics to fit {} new (capacity: {})",
                    dropCount, metrics.size(), maxSize_);
            }

            if (metrics.size() > maxSize_) {
                size_t skip = metrics.size() - maxSize_;
                buffer_.clear();
                buffer_.insert(buffer_.end(), metrics.begin() + skip, metrics.end());
                spdlog::debug("Batch ({}) exceeds buffer capacity ({}), kept latest {} metrics",
                    metrics.size(), maxSize_, buffer_.size());
            }
            else {
                buffer_.insert(buffer_.end(), metrics.begin(), metrics.end());
            }
        }

        std::vector<Metric> MetricBuffer::flush() {
            std::lock_guard<std::mutex> lock(mutex_);

            std::vector<Metric> result(buffer_.begin(), buffer_.end());
            buffer_.clear();
            lastFlushTime_ = std::chrono::system_clock::now();

            return result;
        }

        std::vector<Metric> MetricBuffer::peek() const {
            std::lock_guard<std::mutex> lock(mutex_);
            return std::vector<Metric>(buffer_.begin(), buffer_.end());
        }

        bool MetricBuffer::isFull() const {
            std::lock_guard<std::mutex> lock(mutex_);
            return buffer_.size() >= maxSize_;
        }

        bool MetricBuffer::isEmpty() const {
            std::lock_guard<std::mutex> lock(mutex_);
            return buffer_.empty();
        }

        size_t MetricBuffer::size() const {
            std::lock_guard<std::mutex> lock(mutex_);
            return buffer_.size();
        }

        bool MetricBuffer::shouldFlush(int flushIntervalSeconds) const {
            std::lock_guard<std::mutex> lock(mutex_);

            if (buffer_.empty()) {
                return false;
            }

            auto now = std::chrono::system_clock::now();
            auto elapsed = std::chrono::duration_cast<std::chrono::seconds>(now - lastFlushTime_).count();

            return elapsed >= flushIntervalSeconds;
        }

        void MetricBuffer::clear() {
            std::lock_guard<std::mutex> lock(mutex_);
            buffer_.clear();
        }

    } 
}