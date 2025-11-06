#include "MetricBuffer.h"
#include <spdlog/spdlog.h>

namespace apm {
    namespace transport {

        MetricBuffer::MetricBuffer(size_t maxSize)
            : maxSize_(maxSize)
            , lastFlushTime_(std::chrono::system_clock::now())
        {
            buffer_.reserve(maxSize);
        }

        void MetricBuffer::add(const Metric& metric) {
            std::lock_guard<std::mutex> lock(mutex_);

            if (buffer_.size() >= maxSize_) {
                spdlog::warn("Buffer is full, dropping oldest metric");
                buffer_.erase(buffer_.begin());
            }

            buffer_.push_back(metric);
        }

        void MetricBuffer::add(const std::vector<Metric>& metrics) {
            std::lock_guard<std::mutex> lock(mutex_);

            for (const auto& metric : metrics) {
                if (buffer_.size() >= maxSize_) {
                    spdlog::warn("Buffer is full, dropping oldest metric");
                    buffer_.erase(buffer_.begin());
                }
                buffer_.push_back(metric);
            }
        }

        std::vector<Metric> MetricBuffer::flush() {
            std::lock_guard<std::mutex> lock(mutex_);

            std::vector<Metric> result = buffer_;
            buffer_.clear();
            lastFlushTime_ = std::chrono::system_clock::now();

            return result;
        }

        std::vector<Metric> MetricBuffer::peek() const {
            std::lock_guard<std::mutex> lock(mutex_);
            return buffer_;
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

    } // namespace transport
} // namespace apm