#pragma once
#include "IMetricCollector.h"
#include <windows.h>
#include <pdh.h>
#include <string>

#pragma comment(lib, "pdh.lib")

namespace apm {
    namespace collectors {

        class CpuCollector : public IMetricCollector {
        public:
            CpuCollector(const std::string& agentId);
            ~CpuCollector();

            std::vector<Metric> collect() override;
            bool isEnabled() const override { return enabled_; }
            std::string getName() const override { return "CPU Collector"; }

            void setEnabled(bool enabled) { enabled_ = enabled; }

        private:
            bool initialize();
            void cleanup();
            double getCpuUsage();

            std::string agentId_;
            bool enabled_;
            bool initialized_;

            PDH_HQUERY cpuQuery_;
            PDH_HCOUNTER cpuTotal_;
        };

    } // namespace collectors
} // namespace apm