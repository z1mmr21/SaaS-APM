#pragma once
#include "IMetricCollector.h"
#include <windows.h>

namespace apm {
    namespace collectors {

        class MemoryCollector : public IMetricCollector {
        public:
            MemoryCollector(const std::string& agentId);

            std::vector<Metric> collect() override;
            bool isEnabled() const override { return enabled_; }
            std::string getName() const override { return "Memory Collector"; }

            void setEnabled(bool enabled) { enabled_ = enabled; }

        private:
            std::string agentId_;
            bool enabled_;
        };

    } // namespace collectors
} // namespace apm