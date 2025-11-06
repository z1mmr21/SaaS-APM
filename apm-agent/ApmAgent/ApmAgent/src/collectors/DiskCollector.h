#pragma once
#include "IMetricCollector.h"
#include <windows.h>
#include <pdh.h>
#include <string>
#include <vector>

#pragma comment(lib, "pdh.lib")

namespace apm {
    namespace collectors {

        struct DiskInfo {
            std::string driveLetter;
            unsigned long long totalBytes;
            unsigned long long freeBytes;
            unsigned long long usedBytes;
            double usagePercent;
        };

        class DiskCollector : public IMetricCollector {
        public:
            DiskCollector(const std::string& agentId);
            ~DiskCollector();

            std::vector<Metric> collect() override;
            bool isEnabled() const override { return enabled_; }
            std::string getName() const override { return "Disk Collector"; }

            void setEnabled(bool enabled) { enabled_ = enabled; }

        private:
            bool initialize();
            void cleanup();

            // Получить информацию о дисках
            std::vector<DiskInfo> getDiskInfo();

            // Получить метрики I/O через PDH
            double getDiskReadBytesPerSec();
            double getDiskWriteBytesPerSec();
            double getDiskQueueLength();

            std::string agentId_;
            bool enabled_;
            bool initialized_;

            // PDH counters для I/O метрик
            PDH_HQUERY diskQuery_;
            PDH_HCOUNTER diskReadCounter_;
            PDH_HCOUNTER diskWriteCounter_;
            PDH_HCOUNTER diskQueueCounter_;
        };

    } // namespace collectors
} // namespace apm