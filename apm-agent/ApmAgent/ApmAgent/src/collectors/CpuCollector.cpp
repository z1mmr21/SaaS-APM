#include "CpuCollector.h"
#include <spdlog/spdlog.h>

namespace apm {
    namespace collectors {

        CpuCollector::CpuCollector(const std::string& agentId)
            : agentId_(agentId)
            , enabled_(true)
            , initialized_(false)
            , cpuQuery_(nullptr)
            , cpuTotal_(nullptr)
        {
            initialized_ = initialize();
        }

        CpuCollector::~CpuCollector() {
            cleanup();
        }

        bool CpuCollector::initialize() {
            PDH_STATUS status = PdhOpenQuery(NULL, NULL, &cpuQuery_);
            if (status != ERROR_SUCCESS) {
                spdlog::error("Failed to open PDH query: {}", status);
                return false;
            }

            // Добавляем счетчик для общего использования CPU
            status = PdhAddEnglishCounter(cpuQuery_, L"\\Processor(_Total)\\% Processor Time", NULL, &cpuTotal_);
            if (status != ERROR_SUCCESS) {
                spdlog::error("Failed to add CPU counter: {}", status);
                PdhCloseQuery(cpuQuery_);
                return false;
            }

            // Первый сбор для инициализации
            PdhCollectQueryData(cpuQuery_);

            spdlog::info("CPU Collector initialized successfully");
            return true;
        }

        void CpuCollector::cleanup() {
            if (cpuQuery_) {
                PdhCloseQuery(cpuQuery_);
                cpuQuery_ = nullptr;
            }
        }

        double CpuCollector::getCpuUsage() {
            if (!initialized_) {
                return -1.0;
            }

            PDH_STATUS status = PdhCollectQueryData(cpuQuery_);
            if (status != ERROR_SUCCESS) {
                spdlog::error("Failed to collect query data: {}", status);
                return -1.0;
            }

            PDH_FMT_COUNTERVALUE counterVal;
            status = PdhGetFormattedCounterValue(cpuTotal_, PDH_FMT_DOUBLE, NULL, &counterVal);
            if (status != ERROR_SUCCESS) {
                spdlog::error("Failed to get formatted counter value: {}", status);
                return -1.0;
            }

            return counterVal.doubleValue;
        }

        std::vector<Metric> CpuCollector::collect() {
            std::vector<Metric> metrics;

            if (!enabled_ || !initialized_) {
                return metrics;
            }

            double cpuUsage = getCpuUsage();
            if (cpuUsage >= 0) {
                Metric metric;
                metric.agentId = agentId_;
                metric.metricName = "cpu.usage.percent";
                metric.type = MetricType::CPU;
                metric.value = cpuUsage;
                metric.timestamp = std::chrono::system_clock::now();
                metric.metadata = nlohmann::json::object();

                metrics.push_back(metric);
                spdlog::debug("CPU Usage: {:.2f}%", cpuUsage);
            }

            return metrics;
        }

    } // namespace collectors
} // namespace apm