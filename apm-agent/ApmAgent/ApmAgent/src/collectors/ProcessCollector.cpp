#include "ProcessCollector.h"
#include "../utils/StringUtils.h"
#include <spdlog/spdlog.h>
#include <algorithm>

namespace apm {
    namespace collectors {

        ProcessCollector::ProcessCollector(const std::string& agentId, bool collectAll, int topN)
            : agentId_(agentId)
            , enabled_(true)
            , collectAll_(collectAll)
            , topN_(topN)
            , systemCpuCount_(0)
        {
            // Получаем количество CPU в системе
            SYSTEM_INFO sysInfo;
            GetSystemInfo(&sysInfo);
            systemCpuCount_ = sysInfo.dwNumberOfProcessors;

            if (collectAll_) {
                spdlog::info("Process Collector initialized (collecting ALL processes)");
            }
            else {
                spdlog::info("Process Collector initialized (Top {} processes)", topN_);
            }
        }

        std::string ProcessCollector::getProcessUsername(HANDLE hProcess) {
            HANDLE hToken = NULL;
            if (!OpenProcessToken(hProcess, TOKEN_QUERY, &hToken)) {
                return "";
            }

            DWORD dwSize = 0;
            GetTokenInformation(hToken, TokenUser, NULL, 0, &dwSize);

            std::vector<BYTE> buffer(dwSize);
            PTOKEN_USER pTokenUser = (PTOKEN_USER)buffer.data();

            if (!GetTokenInformation(hToken, TokenUser, pTokenUser, dwSize, &dwSize)) {
                CloseHandle(hToken);
                return "";
            }

            wchar_t userName[256];
            wchar_t domainName[256];
            DWORD userNameSize = 256;
            DWORD domainNameSize = 256;
            SID_NAME_USE sidType;

            if (LookupAccountSidW(NULL, pTokenUser->User.Sid,
                userName, &userNameSize,
                domainName, &domainNameSize,
                &sidType)) {
                CloseHandle(hToken);
                return utils::StringUtils::wideToUtf8(std::wstring(domainName) + L"\\" + userName);
            }

            CloseHandle(hToken);
            return "";
        }

        std::string ProcessCollector::getProcessCommandLine(DWORD pid) {
            // Requires more privileges, simplified version
            return "";
        }

        unsigned long long ProcessCollector::getProcessUptime(HANDLE hProcess) {
            FILETIME createTime, exitTime, kernelTime, userTime;
            if (!GetProcessTimes(hProcess, &createTime, &exitTime, &kernelTime, &userTime)) {
                return 0;
            }

            FILETIME nowTime;
            GetSystemTimeAsFileTime(&nowTime);

            ULARGE_INTEGER now, create;
            now.LowPart = nowTime.dwLowDateTime;
            now.HighPart = nowTime.dwHighDateTime;
            create.LowPart = createTime.dwLowDateTime;
            create.HighPart = createTime.dwHighDateTime;

            // Convert to seconds
            return (now.QuadPart - create.QuadPart) / 10000000ULL;
        }

        double ProcessCollector::getProcessCpuUsage(HANDLE hProcess, DWORD pid) {
            FILETIME createTime, exitTime, kernelTime, userTime;
            if (!GetProcessTimes(hProcess, &createTime, &exitTime, &kernelTime, &userTime)) {
                return 0.0;
            }

            FILETIME nowTime;
            GetSystemTimeAsFileTime(&nowTime);

            // Проверяем есть ли предыдущие данные
            auto it = cpuCache_.find(pid);
            if (it == cpuCache_.end()) {
                // Первый замер - сохраняем данные
                CpuUsageData data;
                data.lastKernelTime = kernelTime;
                data.lastUserTime = userTime;
                data.lastSampleTime = nowTime;
                data.lastCpuPercent = 0.0;
                cpuCache_[pid] = data;
                return 0.0;
            }

            // Вычисляем разницу времени
            ULARGE_INTEGER nowKernel, nowUser, nowSample;
            ULARGE_INTEGER lastKernel, lastUser, lastSample;

            nowKernel.LowPart = kernelTime.dwLowDateTime;
            nowKernel.HighPart = kernelTime.dwHighDateTime;
            nowUser.LowPart = userTime.dwLowDateTime;
            nowUser.HighPart = userTime.dwHighDateTime;
            nowSample.LowPart = nowTime.dwLowDateTime;
            nowSample.HighPart = nowTime.dwHighDateTime;

            lastKernel.LowPart = it->second.lastKernelTime.dwLowDateTime;
            lastKernel.HighPart = it->second.lastKernelTime.dwHighDateTime;
            lastUser.LowPart = it->second.lastUserTime.dwLowDateTime;
            lastUser.HighPart = it->second.lastUserTime.dwHighDateTime;
            lastSample.LowPart = it->second.lastSampleTime.dwLowDateTime;
            lastSample.HighPart = it->second.lastSampleTime.dwHighDateTime;

            unsigned long long kernelDiff = nowKernel.QuadPart - lastKernel.QuadPart;
            unsigned long long userDiff = nowUser.QuadPart - lastUser.QuadPart;
            unsigned long long timeDiff = nowSample.QuadPart - lastSample.QuadPart;

            if (timeDiff == 0) {
                return it->second.lastCpuPercent;
            }

            // CPU usage в процентах
            double cpuPercent = ((kernelDiff + userDiff) * 100.0) / timeDiff;

            // Нормализуем на количество CPU
            cpuPercent /= systemCpuCount_;

            // Обновляем кеш
            it->second.lastKernelTime = kernelTime;
            it->second.lastUserTime = userTime;
            it->second.lastSampleTime = nowTime;
            it->second.lastCpuPercent = cpuPercent;

            return cpuPercent;
        }

        bool ProcessCollector::getProcessDetails(HANDLE hProcess, DWORD pid, ProcessInfo& info) {
            info.pid = pid;

            // Memory info
            PROCESS_MEMORY_COUNTERS_EX pmc;
            if (GetProcessMemoryInfo(hProcess, (PROCESS_MEMORY_COUNTERS*)&pmc, sizeof(pmc))) {
                info.workingSetBytes = pmc.WorkingSetSize;
                info.privateBytes = pmc.PrivateUsage;

                // Virtual memory
                MEMORY_BASIC_INFORMATION mbi;
                SIZE_T address = 0;
                SIZE_T virtualSize = 0;
                while (VirtualQueryEx(hProcess, (LPCVOID)address, &mbi, sizeof(mbi)) == sizeof(mbi)) {
                    if (mbi.State == MEM_COMMIT) {
                        virtualSize += mbi.RegionSize;
                    }
                    address += mbi.RegionSize;
                    if (address >= 0x7FFFFFFFFFFF) break; // Prevent infinite loop
                }
                info.virtualBytes = virtualSize;
            }

            // I/O info
            IO_COUNTERS ioCounters;
            if (GetProcessIoCounters(hProcess, &ioCounters)) {
                info.ioReadBytes = ioCounters.ReadTransferCount;
                info.ioWriteBytes = ioCounters.WriteTransferCount;
                info.ioReadOperations = ioCounters.ReadOperationCount;
                info.ioWriteOperations = ioCounters.WriteOperationCount;
            }

            // Handle count
            GetProcessHandleCount(hProcess, &info.handleCount);

            // CPU time
            FILETIME createTime, exitTime, kernelTime, userTime;
            if (GetProcessTimes(hProcess, &createTime, &exitTime, &kernelTime, &userTime)) {
                ULARGE_INTEGER kernel, user;
                kernel.LowPart = kernelTime.dwLowDateTime;
                kernel.HighPart = kernelTime.dwHighDateTime;
                user.LowPart = userTime.dwLowDateTime;
                user.HighPart = userTime.dwHighDateTime;

                // Convert to milliseconds
                info.cpuTime = (kernel.QuadPart + user.QuadPart) / 10000ULL;

                // Creation time
                ULARGE_INTEGER create;
                create.LowPart = createTime.dwLowDateTime;
                create.HighPart = createTime.dwHighDateTime;
                info.creationTime = create.QuadPart / 10000000ULL - 11644473600ULL; // Convert to Unix timestamp
            }

            // CPU usage
            info.cpuPercent = getProcessCpuUsage(hProcess, pid);

            // Uptime
            info.uptime = getProcessUptime(hProcess);

            // Priority
            info.priority = GetPriorityClass(hProcess);

            // Username
            info.username = getProcessUsername(hProcess);

            return true;
        }

        std::vector<ProcessInfo> ProcessCollector::getAllProcesses() {
            std::vector<ProcessInfo> processes;

            HANDLE snapshot = CreateToolhelp32Snapshot(TH32CS_SNAPPROCESS, 0);
            if (snapshot == INVALID_HANDLE_VALUE) {
                spdlog::error("Failed to create process snapshot");
                return processes;
            }

            PROCESSENTRY32W pe32;
            pe32.dwSize = sizeof(PROCESSENTRY32W);

            if (!Process32FirstW(snapshot, &pe32)) {
                CloseHandle(snapshot);
                return processes;
            }

            do {
                HANDLE hProcess = OpenProcess(
                    PROCESS_QUERY_INFORMATION | PROCESS_VM_READ,
                    FALSE, pe32.th32ProcessID
                );

                if (hProcess) {
                    ProcessInfo info;
                    info.name = utils::StringUtils::wideToUtf8(pe32.szExeFile);
                    info.threadCount = pe32.cntThreads;
                    info.pid = pe32.th32ProcessID;

                    // Получаем детальную информацию
                    if (getProcessDetails(hProcess, pe32.th32ProcessID, info)) {
                        processes.push_back(info);
                    }

                    CloseHandle(hProcess);
                }
                else {
                    // Даже если не можем открыть процесс, добавляем базовую информацию
                    ProcessInfo info;
                    info.pid = pe32.th32ProcessID;
                    info.name = utils::StringUtils::wideToUtf8(pe32.szExeFile);
                    info.threadCount = pe32.cntThreads;
                    info.cpuPercent = 0.0;
                    info.workingSetBytes = 0;
                    processes.push_back(info);
                }

            } while (Process32NextW(snapshot, &pe32));

            CloseHandle(snapshot);

            // Сортируем по использованию памяти (по убыванию)
            std::sort(processes.begin(), processes.end(),
                [](const ProcessInfo& a, const ProcessInfo& b) {
                    return a.workingSetBytes > b.workingSetBytes;
                });

            return processes;
        }

        std::vector<Metric> ProcessCollector::collect() {
            std::vector<Metric> metrics;

            if (!enabled_) {
                return metrics;
            }

            auto timestamp = std::chrono::system_clock::now();

            // Получаем все процессы
            auto allProcesses = getAllProcesses();

            // Определяем сколько процессов отправлять
            std::vector<ProcessInfo> processesToReport;
            if (collectAll_) {
                processesToReport = allProcesses;
            }
            else {
                // Берем только топ N
                int count = min(topN_, (int)allProcesses.size());
                processesToReport.assign(allProcesses.begin(), allProcesses.begin() + count);
            }

            spdlog::info("Collecting metrics for {} processes (total: {})",
                processesToReport.size(), allProcesses.size());

            for (const auto& proc : processesToReport) {
                nlohmann::json metadata;
                metadata["pid"] = proc.pid;
                metadata["name"] = proc.name;
                metadata["username"] = proc.username;
                metadata["threads"] = proc.threadCount;
                metadata["handles"] = proc.handleCount;
                metadata["priority"] = proc.priority;
                metadata["uptime"] = proc.uptime;

                // CPU Usage
                Metric cpuMetric;
                cpuMetric.agentId = agentId_;
                cpuMetric.metricName = "process.cpu.percent";
                cpuMetric.type = MetricType::PROCESS;
                cpuMetric.value = proc.cpuPercent;
                cpuMetric.timestamp = timestamp;
                cpuMetric.metadata = metadata;
                metrics.push_back(cpuMetric);

                // CPU Time
                Metric cpuTimeMetric;
                cpuTimeMetric.agentId = agentId_;
                cpuTimeMetric.metricName = "process.cpu.time.ms";
                cpuTimeMetric.type = MetricType::PROCESS;
                cpuTimeMetric.value = static_cast<double>(proc.cpuTime);
                cpuTimeMetric.timestamp = timestamp;
                cpuTimeMetric.metadata = metadata;
                metrics.push_back(cpuTimeMetric);

                // Working Set Memory
                Metric wsMetric;
                wsMetric.agentId = agentId_;
                wsMetric.metricName = "process.memory.workingset.bytes";
                wsMetric.type = MetricType::PROCESS;
                wsMetric.value = static_cast<double>(proc.workingSetBytes);
                wsMetric.timestamp = timestamp;
                wsMetric.metadata = metadata;
                metrics.push_back(wsMetric);

                // Private Memory
                Metric privMetric;
                privMetric.agentId = agentId_;
                privMetric.metricName = "process.memory.private.bytes";
                privMetric.type = MetricType::PROCESS;
                privMetric.value = static_cast<double>(proc.privateBytes);
                privMetric.timestamp = timestamp;
                privMetric.metadata = metadata;
                metrics.push_back(privMetric);

                // Virtual Memory
                Metric virtMetric;
                virtMetric.agentId = agentId_;
                virtMetric.metricName = "process.memory.virtual.bytes";
                virtMetric.type = MetricType::PROCESS;
                virtMetric.value = static_cast<double>(proc.virtualBytes);
                virtMetric.timestamp = timestamp;
                virtMetric.metadata = metadata;
                metrics.push_back(virtMetric);

                // I/O Read Bytes
                Metric ioReadMetric;
                ioReadMetric.agentId = agentId_;
                ioReadMetric.metricName = "process.io.read.bytes";
                ioReadMetric.type = MetricType::PROCESS;
                ioReadMetric.value = static_cast<double>(proc.ioReadBytes);
                ioReadMetric.timestamp = timestamp;
                ioReadMetric.metadata = metadata;
                metrics.push_back(ioReadMetric);

                // I/O Write Bytes
                Metric ioWriteMetric;
                ioWriteMetric.agentId = agentId_;
                ioWriteMetric.metricName = "process.io.write.bytes";
                ioWriteMetric.type = MetricType::PROCESS;
                ioWriteMetric.value = static_cast<double>(proc.ioWriteBytes);
                ioWriteMetric.timestamp = timestamp;
                ioWriteMetric.metadata = metadata;
                metrics.push_back(ioWriteMetric);

                // I/O Read Operations
                Metric ioReadOpsMetric;
                ioReadOpsMetric.agentId = agentId_;
                ioReadOpsMetric.metricName = "process.io.read.operations";
                ioReadOpsMetric.type = MetricType::PROCESS;
                ioReadOpsMetric.value = static_cast<double>(proc.ioReadOperations);
                ioReadOpsMetric.timestamp = timestamp;
                ioReadOpsMetric.metadata = metadata;
                metrics.push_back(ioReadOpsMetric);

                // I/O Write Operations
                Metric ioWriteOpsMetric;
                ioWriteOpsMetric.agentId = agentId_;
                ioWriteOpsMetric.metricName = "process.io.write.operations";
                ioWriteOpsMetric.type = MetricType::PROCESS;
                ioWriteOpsMetric.value = static_cast<double>(proc.ioWriteOperations);
                ioWriteOpsMetric.timestamp = timestamp;
                ioWriteOpsMetric.metadata = metadata;
                metrics.push_back(ioWriteOpsMetric);
            }

            return metrics;
        }

    } // namespace collectors
} // namespace apm