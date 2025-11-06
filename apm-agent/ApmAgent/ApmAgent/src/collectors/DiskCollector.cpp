#include "DiskCollector.h"
#include <spdlog/spdlog.h>
#include <algorithm>

namespace apm {
    namespace collectors {

        DiskCollector::DiskCollector(const std::string& agentId)
            : agentId_(agentId)
            , enabled_(true)
            , initialized_(false)
            , diskQuery_(nullptr)
            , diskReadCounter_(nullptr)
            , diskWriteCounter_(nullptr)
            , diskQueueCounter_(nullptr)
        {
            initialized_ = initialize();
        }

        DiskCollector::~DiskCollector() {
            cleanup();
        }

        bool DiskCollector::initialize() {
            PDH_STATUS status = PdhOpenQuery(NULL, NULL, &diskQuery_);
            if (status != ERROR_SUCCESS) {
                spdlog::error("Failed to open PDH query for disk: {}", status);
                return false;
            }

            // Disk Read Bytes/sec
            status = PdhAddEnglishCounter(diskQuery_,
                L"\\PhysicalDisk(_Total)\\Disk Read Bytes/sec", NULL, &diskReadCounter_);
            if (status != ERROR_SUCCESS) {
                spdlog::warn("Failed to add Disk Read counter: {}", status);
            }

            // Disk Write Bytes/sec
            status = PdhAddEnglishCounter(diskQuery_,
                L"\\PhysicalDisk(_Total)\\Disk Write Bytes/sec", NULL, &diskWriteCounter_);
            if (status != ERROR_SUCCESS) {
                spdlog::warn("Failed to add Disk Write counter: {}", status);
            }

            // Disk Queue Length
            status = PdhAddEnglishCounter(diskQuery_,
                L"\\PhysicalDisk(_Total)\\Current Disk Queue Length", NULL, &diskQueueCounter_);
            if (status != ERROR_SUCCESS) {
                spdlog::warn("Failed to add Disk Queue counter: {}", status);
            }

            // Первый сбор для инициализации
            PdhCollectQueryData(diskQuery_);

            spdlog::info("Disk Collector initialized successfully");
            return true;
        }

        void DiskCollector::cleanup() {
            if (diskQuery_) {
                PdhCloseQuery(diskQuery_);
                diskQuery_ = nullptr;
            }
        }

        std::vector<DiskInfo> DiskCollector::getDiskInfo() {
            std::vector<DiskInfo> disks;

            // Получаем все логические диски
            DWORD drives = GetLogicalDrives();

            for (int i = 0; i < 26; i++) {
                if (drives & (1 << i)) {
                    char driveLetter = 'A' + i;
                    std::string drivePath = std::string(1, driveLetter) + ":\\";

                    // Проверяем тип диска (пропускаем CD-ROM и т.д.)
                    UINT driveType = GetDriveTypeA(drivePath.c_str());
                    if (driveType != DRIVE_FIXED && driveType != DRIVE_REMOVABLE) {
                        continue;
                    }

                    ULARGE_INTEGER freeBytesAvailable, totalBytes, totalFreeBytes;

                    if (GetDiskFreeSpaceExA(
                        drivePath.c_str(),
                        &freeBytesAvailable,
                        &totalBytes,
                        &totalFreeBytes
                    )) {
                        DiskInfo info;
                        info.driveLetter = std::string(1, driveLetter);
                        info.totalBytes = totalBytes.QuadPart;
                        info.freeBytes = totalFreeBytes.QuadPart;
                        info.usedBytes = totalBytes.QuadPart - totalFreeBytes.QuadPart;
                        info.usagePercent = (double)info.usedBytes / (double)info.totalBytes * 100.0;

                        disks.push_back(info);
                    }
                }
            }

            return disks;
        }

        double DiskCollector::getDiskReadBytesPerSec() {
            if (!initialized_ || !diskReadCounter_) return -1.0;

            PdhCollectQueryData(diskQuery_);

            PDH_FMT_COUNTERVALUE counterVal;
            PDH_STATUS status = PdhGetFormattedCounterValue(
                diskReadCounter_, PDH_FMT_DOUBLE, NULL, &counterVal);

            if (status == ERROR_SUCCESS) {
                return counterVal.doubleValue;
            }
            return -1.0;
        }

        double DiskCollector::getDiskWriteBytesPerSec() {
            if (!initialized_ || !diskWriteCounter_) return -1.0;

            PDH_FMT_COUNTERVALUE counterVal;
            PDH_STATUS status = PdhGetFormattedCounterValue(
                diskWriteCounter_, PDH_FMT_DOUBLE, NULL, &counterVal);

            if (status == ERROR_SUCCESS) {
                return counterVal.doubleValue;
            }
            return -1.0;
        }

        double DiskCollector::getDiskQueueLength() {
            if (!initialized_ || !diskQueueCounter_) return -1.0;

            PDH_FMT_COUNTERVALUE counterVal;
            PDH_STATUS status = PdhGetFormattedCounterValue(
                diskQueueCounter_, PDH_FMT_DOUBLE, NULL, &counterVal);

            if (status == ERROR_SUCCESS) {
                return counterVal.doubleValue;
            }
            return -1.0;
        }

        std::vector<Metric> DiskCollector::collect() {
            std::vector<Metric> metrics;

            if (!enabled_) {
                return metrics;
            }

            auto timestamp = std::chrono::system_clock::now();

            // 1. Информация о дисках (usage, free space)
            auto disks = getDiskInfo();
            for (const auto& disk : disks) {
                // Total space
                Metric totalMetric;
                totalMetric.agentId = agentId_;
                totalMetric.metricName = "disk.total.bytes";
                totalMetric.type = MetricType::DISK;
                totalMetric.value = static_cast<double>(disk.totalBytes);
                totalMetric.timestamp = timestamp;
                totalMetric.metadata["drive"] = disk.driveLetter;
                metrics.push_back(totalMetric);

                // Free space
                Metric freeMetric;
                freeMetric.agentId = agentId_;
                freeMetric.metricName = "disk.free.bytes";
                freeMetric.type = MetricType::DISK;
                freeMetric.value = static_cast<double>(disk.freeBytes);
                freeMetric.timestamp = timestamp;
                freeMetric.metadata["drive"] = disk.driveLetter;
                metrics.push_back(freeMetric);

                // Usage percent
                Metric usageMetric;
                usageMetric.agentId = agentId_;
                usageMetric.metricName = "disk.usage.percent";
                usageMetric.type = MetricType::DISK;
                usageMetric.value = disk.usagePercent;
                usageMetric.timestamp = timestamp;
                usageMetric.metadata["drive"] = disk.driveLetter;
                metrics.push_back(usageMetric);

                spdlog::debug("Disk {}: Usage {:.2f}%, Free {} GB",
                    disk.driveLetter,
                    disk.usagePercent,
                    disk.freeBytes / (1024.0 * 1024.0 * 1024.0));
            }

            // 2. I/O Metrics
            if (initialized_) {
                double readBytes = getDiskReadBytesPerSec();
                if (readBytes >= 0) {
                    Metric readMetric;
                    readMetric.agentId = agentId_;
                    readMetric.metricName = "disk.read.bytespersec";
                    readMetric.type = MetricType::DISK;
                    readMetric.value = readBytes;
                    readMetric.timestamp = timestamp;
                    metrics.push_back(readMetric);
                }

                double writeBytes = getDiskWriteBytesPerSec();
                if (writeBytes >= 0) {
                    Metric writeMetric;
                    writeMetric.agentId = agentId_;
                    writeMetric.metricName = "disk.write.bytespersec";
                    writeMetric.type = MetricType::DISK;
                    writeMetric.value = writeBytes;
                    writeMetric.timestamp = timestamp;
                    metrics.push_back(writeMetric);
                }

                double queueLength = getDiskQueueLength();
                if (queueLength >= 0) {
                    Metric queueMetric;
                    queueMetric.agentId = agentId_;
                    queueMetric.metricName = "disk.queue.length";
                    queueMetric.type = MetricType::DISK;
                    queueMetric.value = queueLength;
                    queueMetric.timestamp = timestamp;
                    metrics.push_back(queueMetric);
                }

                spdlog::debug("Disk I/O: Read {:.2f} KB/s, Write {:.2f} KB/s",
                    readBytes / 1024.0, writeBytes / 1024.0);
            }

            return metrics;
        }

    } // namespace collectors
} // namespace apm