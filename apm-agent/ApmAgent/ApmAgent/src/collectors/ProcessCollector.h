#pragma once
#include "IMetricCollector.h"
#include <windows.h>
#include <psapi.h>
#include <tlhelp32.h>
#include <string>
#include <vector>
#include <map>

#pragma comment(lib, "psapi.lib")

namespace apm {
    namespace collectors {

        struct ProcessInfo {
            DWORD pid;
            std::string name;
            std::string username;
            std::string commandLine;

            // CPU
            double cpuPercent;
            unsigned long long cpuTime; // in milliseconds

            // Memory
            unsigned long long workingSetBytes;
            unsigned long long privateBytes;
            unsigned long long virtualBytes;

            // I/O
            unsigned long long ioReadBytes;
            unsigned long long ioWriteBytes;
            unsigned long long ioReadOperations;
            unsigned long long ioWriteOperations;

            // Handles & Threads
            DWORD handleCount;
            DWORD threadCount;

            // Status
            DWORD priority;
            unsigned long long creationTime; // timestamp
            unsigned long long uptime; // seconds
        };

        struct CpuUsageData {
            FILETIME lastKernelTime;
            FILETIME lastUserTime;
            FILETIME lastSampleTime;
            double lastCpuPercent;
        };

        class ProcessCollector : public IMetricCollector {
        public:
            ProcessCollector(const std::string& agentId, bool collectAll = true, int topN = 10);

            std::vector<Metric> collect() override;
            bool isEnabled() const override { return enabled_; }
            std::string getName() const override { return "Process Collector"; }

            void setEnabled(bool enabled) { enabled_ = enabled; }
            void setCollectAll(bool collectAll) { collectAll_ = collectAll; }
            void setTopN(int topN) { topN_ = topN; }

        private:
            // Получить все процессы с полной информацией
            std::vector<ProcessInfo> getAllProcesses();

            // Получить детальную информацию о процессе
            bool getProcessDetails(HANDLE hProcess, DWORD pid, ProcessInfo& info);

            // Получить CPU usage для процесса
            double getProcessCpuUsage(HANDLE hProcess, DWORD pid);

            // Получить username процесса
            std::string getProcessUsername(HANDLE hProcess);

            // Получить command line процесса
            std::string getProcessCommandLine(DWORD pid);

            // Получить uptime процесса
            unsigned long long getProcessUptime(HANDLE hProcess);

            std::string agentId_;
            bool enabled_;
            bool collectAll_; // Собирать все процессы или только топ N
            int topN_;

            // Кеш для расчета CPU usage
            std::map<DWORD, CpuUsageData> cpuCache_;
            int systemCpuCount_;
        };

    } // namespace collectors
} // namespace apm