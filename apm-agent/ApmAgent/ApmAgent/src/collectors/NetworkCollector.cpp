#include <winsock2.h>
#include <ws2tcpip.h>
#include <iphlpapi.h>
#include <windows.h>
#include <pdh.h>
#include <pdhmsg.h>

#include <chrono>
#include <vector>
#include <string>
#include <memory>

#include "NetworkCollector.h"
#include <spdlog/spdlog.h>

#pragma comment(lib, "ws2_32.lib")
#pragma comment(lib, "iphlpapi.lib")
#pragma comment(lib, "pdh.lib")



namespace apm {
    namespace collectors {

        NetworkCollector::NetworkCollector(const std::string& agentId)
            : agentId_(agentId)
            , enabled_(true)
            , initialized_(false)
            , networkQuery_(nullptr)
            , bytesSentCounter_(nullptr)
            , bytesReceivedCounter_(nullptr)
        {
            initialized_ = initialize();
        }

        NetworkCollector::~NetworkCollector() {
            cleanup();
        }

        bool NetworkCollector::initialize() {
            PDH_STATUS status = PdhOpenQuery(NULL, NULL, &networkQuery_);
            if (status != ERROR_SUCCESS) {
                spdlog::error("Failed to open PDH query for network: {}", status);
                return false;
            }

            // Network Bytes Sent/sec
            status = PdhAddEnglishCounter(networkQuery_,
                L"\\Network Interface(*)\\Bytes Sent/sec", NULL, &bytesSentCounter_);
            if (status != ERROR_SUCCESS) {
                spdlog::warn("Failed to add Network Bytes Sent counter: {}", status);
            }

            // Network Bytes Received/sec
            status = PdhAddEnglishCounter(networkQuery_,
                L"\\Network Interface(*)\\Bytes Received/sec", NULL, &bytesReceivedCounter_);
            if (status != ERROR_SUCCESS) {
                spdlog::warn("Failed to add Network Bytes Received counter: {}", status);
            }

            // Первый сбор для инициализации
            PdhCollectQueryData(networkQuery_);

            spdlog::info("Network Collector initialized successfully");
            return true;
        }

        void NetworkCollector::cleanup() {
            if (networkQuery_) {
                PdhCloseQuery(networkQuery_);
                networkQuery_ = nullptr;
            }
        }

        std::vector<NetworkInterfaceInfo> NetworkCollector::getNetworkInterfaces() {
            std::vector<NetworkInterfaceInfo> interfaces;

            ULONG bufferSize = 0;
            // Первый вызов для получения размера
            GetAdaptersAddresses(AF_UNSPEC, 0, NULL, NULL, &bufferSize);

            std::vector<BYTE> buffer(bufferSize);
            PIP_ADAPTER_ADDRESSES pAddresses = (IP_ADAPTER_ADDRESSES*)buffer.data();

            ULONG result = GetAdaptersAddresses(
                AF_UNSPEC,
                GAA_FLAG_INCLUDE_PREFIX,
                NULL,
                pAddresses,
                &bufferSize
            );

            if (result != NO_ERROR) {
                spdlog::error("GetAdaptersAddresses failed: {}", result);
                return interfaces;
            }

            PIP_ADAPTER_ADDRESSES pCurrAddresses = pAddresses;
            while (pCurrAddresses) {
                if (pCurrAddresses->IfType != IF_TYPE_SOFTWARE_LOOPBACK &&
                    pCurrAddresses->OperStatus == IfOperStatusUp) {

                    NetworkInterfaceInfo info;

                    // FriendlyName -> UTF-8
                    int size = WideCharToMultiByte(CP_UTF8, 0,
                        pCurrAddresses->FriendlyName, -1, NULL, 0, NULL, NULL);
                    std::string friendlyName(size - 1, 0);
                    WideCharToMultiByte(CP_UTF8, 0,
                        pCurrAddresses->FriendlyName, -1, friendlyName.data(), size, NULL, NULL);

                    info.name = friendlyName;

                    if (pCurrAddresses->Description) {
                        int size2 = WideCharToMultiByte(CP_UTF8, 0,
                            pCurrAddresses->Description, -1, NULL, 0, NULL, NULL);
                        std::string desc(size2 - 1, 0);
                        WideCharToMultiByte(CP_UTF8, 0,
                            pCurrAddresses->Description, -1, desc.data(), size2, NULL, NULL);
                        info.description = desc;
                    }

                    MIB_IF_ROW2 row = {};
                    row.InterfaceLuid = pCurrAddresses->Luid;

                    if (GetIfEntry2(&row) == NO_ERROR) {
                        info.bytesSent = row.OutOctets;
                        info.bytesReceived = row.InOctets;
                        info.speed = row.TransmitLinkSpeed / 1000000; // Mbps
                    }

                    info.isUp = (pCurrAddresses->OperStatus == IfOperStatusUp);
                    interfaces.push_back(info);
                }

                pCurrAddresses = pCurrAddresses->Next;
            }

            return interfaces;
        }

        double NetworkCollector::getNetworkBytesSentPerSec() {
            if (!initialized_ || !bytesSentCounter_) return -1.0;

            PdhCollectQueryData(networkQuery_);

            PDH_FMT_COUNTERVALUE counterVal;
            PDH_STATUS status = PdhGetFormattedCounterValue(
                bytesSentCounter_, PDH_FMT_DOUBLE, NULL, &counterVal);

            if (status == ERROR_SUCCESS) {
                return counterVal.doubleValue;
            }
            return -1.0;
        }

        double NetworkCollector::getNetworkBytesReceivedPerSec() {
            if (!initialized_ || !bytesReceivedCounter_) return -1.0;

            PDH_FMT_COUNTERVALUE counterVal;
            PDH_STATUS status = PdhGetFormattedCounterValue(
                bytesReceivedCounter_, PDH_FMT_DOUBLE, NULL, &counterVal);

            if (status == ERROR_SUCCESS) {
                return counterVal.doubleValue;
            }
            return -1.0;
        }

        std::vector<Metric> NetworkCollector::collect() {
            std::vector<Metric> metrics;

            if (!enabled_) {
                return metrics;
            }

            auto timestamp = std::chrono::system_clock::now();

            // 1. Информация о сетевых интерфейсах
            auto interfaces = getNetworkInterfaces();
            for (const auto& iface : interfaces) {
                // Bytes sent (cumulative)
                Metric sentMetric;
                sentMetric.agentId = agentId_;
                sentMetric.metricName = "network.bytes.sent";
                sentMetric.type = MetricType::NETWORK;
                sentMetric.value = static_cast<double>(iface.bytesSent);
                sentMetric.timestamp = timestamp;
                sentMetric.metadata["interface"] = iface.name;
                metrics.push_back(sentMetric);

                // Bytes received (cumulative)
                Metric recvMetric;
                recvMetric.agentId = agentId_;
                recvMetric.metricName = "network.bytes.received";
                recvMetric.type = MetricType::NETWORK;
                recvMetric.value = static_cast<double>(iface.bytesReceived);
                recvMetric.timestamp = timestamp;
                recvMetric.metadata["interface"] = iface.name;
                metrics.push_back(recvMetric);

                // Link speed
                Metric speedMetric;
                speedMetric.agentId = agentId_;
                speedMetric.metricName = "network.speed.mbps";
                speedMetric.type = MetricType::NETWORK;
                speedMetric.value = static_cast<double>(iface.speed);
                speedMetric.timestamp = timestamp;
                speedMetric.metadata["interface"] = iface.name;
                metrics.push_back(speedMetric);

                spdlog::debug("Network {}: Speed {} Mbps, Sent {} MB, Received {} MB",
                    iface.name,
                    iface.speed,
                    iface.bytesSent / (1024.0 * 1024.0),
                    iface.bytesReceived / (1024.0 * 1024.0));
            }

            // 2. Bandwidth usage (rate)
            if (initialized_) {
                double bytesSent = getNetworkBytesSentPerSec();
                if (bytesSent >= 0) {
                    Metric sentRateMetric;
                    sentRateMetric.agentId = agentId_;
                    sentRateMetric.metricName = "network.bytes.sent.persec";
                    sentRateMetric.type = MetricType::NETWORK;
                    sentRateMetric.value = bytesSent;
                    sentRateMetric.timestamp = timestamp;
                    metrics.push_back(sentRateMetric);
                }

                double bytesReceived = getNetworkBytesReceivedPerSec();
                if (bytesReceived >= 0) {
                    Metric recvRateMetric;
                    recvRateMetric.agentId = agentId_;
                    recvRateMetric.metricName = "network.bytes.received.persec";
                    recvRateMetric.type = MetricType::NETWORK;
                    recvRateMetric.value = bytesReceived;
                    recvRateMetric.timestamp = timestamp;
                    metrics.push_back(recvRateMetric);
                }

                spdlog::debug("Network Rate: Sent {:.2f} KB/s, Received {:.2f} KB/s",
                    bytesSent / 1024.0, bytesReceived / 1024.0);
            }

            return metrics;
        }

    } // namespace collectors
} // namespace apm