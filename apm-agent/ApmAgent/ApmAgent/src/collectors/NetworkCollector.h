#pragma once
#include "IMetricCollector.h"
#include <windows.h>
#include <pdh.h>
#include <iphlpapi.h>
#include <string>
#include <vector>

#pragma comment(lib, "pdh.lib")
#pragma comment(lib, "iphlpapi.lib")

namespace apm {
    namespace collectors {

        struct NetworkInterfaceInfo {
            std::string name;
            std::string description;
            unsigned long long bytesSent;
            unsigned long long bytesReceived;
            unsigned long speed; // Mbps
            bool isUp;
        };

        class NetworkCollector : public IMetricCollector {
        public:
            NetworkCollector(const std::string& agentId);
            ~NetworkCollector();

            std::vector<Metric> collect() override;
            bool isEnabled() const override { return enabled_; }
            std::string getName() const override { return "Network Collector"; }

            void setEnabled(bool enabled) { enabled_ = enabled; }

        private:
            bool initialize();
            void cleanup();

            // Получить информацию о сетевых интерфейсах
            std::vector<NetworkInterfaceInfo> getNetworkInterfaces();

            // Получить bandwidth через PDH
            double getNetworkBytesSentPerSec();
            double getNetworkBytesReceivedPerSec();
            double getNetworkBandwidthUsagePercent();

            std::string agentId_;
            bool enabled_;
            bool initialized_;

            // PDH counters
            PDH_HQUERY networkQuery_;
            PDH_HCOUNTER bytesSentCounter_;
            PDH_HCOUNTER bytesReceivedCounter_;
        };

    } // namespace collectors
} // namespace apm