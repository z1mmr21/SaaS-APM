#include "ShellSession.h"
#include <spdlog/spdlog.h>
#include <vector>

namespace apm {
    namespace remote {

        ShellSession::ShellSession() {}

        ShellSession::~ShellSession() {
            stop();
        }

        bool ShellSession::start(OutputCallback onOutput, short cols, short rows) {
            if (active_.load()) {
                spdlog::warn("ShellSession: Already active");
                return false;
            }

            onOutput_ = onOutput;

            HANDLE ptyInputRead = nullptr, ptyInputWrite = nullptr;
            HANDLE ptyOutputRead = nullptr, ptyOutputWrite = nullptr;

            if (!CreatePipe(&ptyInputRead, &ptyInputWrite, nullptr, 0)) {
                spdlog::error("ShellSession: Failed to create input pipe ({})", GetLastError());
                return false;
            }

            if (!CreatePipe(&ptyOutputRead, &ptyOutputWrite, nullptr, 0)) {
                spdlog::error("ShellSession: Failed to create output pipe ({})", GetLastError());
                CloseHandle(ptyInputRead);
                CloseHandle(ptyInputWrite);
                return false;
            }

            COORD size = { cols, rows };
            HRESULT hr = CreatePseudoConsole(size, ptyInputRead, ptyOutputWrite, 0, &hPC_);
            if (FAILED(hr)) {
                spdlog::error("ShellSession: CreatePseudoConsole failed (hr=0x{:08X})", static_cast<unsigned>(hr));
                CloseHandle(ptyInputRead);
                CloseHandle(ptyInputWrite);
                CloseHandle(ptyOutputRead);
                CloseHandle(ptyOutputWrite);
                return false;
            }

            CloseHandle(ptyInputRead);
            CloseHandle(ptyOutputWrite);

            hPipeOut_ = ptyInputWrite;
            hPipeIn_ = ptyOutputRead;

            SIZE_T attrListSize = 0;
            InitializeProcThreadAttributeList(nullptr, 1, 0, &attrListSize);

            auto attrList = reinterpret_cast<PPROC_THREAD_ATTRIBUTE_LIST>(HeapAlloc(GetProcessHeap(), 0, attrListSize));
            if (!attrList) {
                spdlog::error("ShellSession: HeapAlloc failed");
                stop();
                return false;
            }

            if (!InitializeProcThreadAttributeList(attrList, 1, 0, &attrListSize)) {
                spdlog::error("ShellSession: InitializeProcThreadAttributeList failed ({})", GetLastError());
                HeapFree(GetProcessHeap(), 0, attrList);
                stop();
                return false;
            }

            if (!UpdateProcThreadAttribute(attrList, 0, PROC_THREAD_ATTRIBUTE_PSEUDOCONSOLE,
                hPC_, sizeof(HPCON), nullptr, nullptr)) {
                spdlog::error("ShellSession: UpdateProcThreadAttribute failed ({})", GetLastError());
                DeleteProcThreadAttributeList(attrList);
                HeapFree(GetProcessHeap(), 0, attrList);
                stop();
                return false;
            }

            STARTUPINFOEXW si = {};
            si.StartupInfo.cb = sizeof(si);
            si.lpAttributeList = attrList;

            PROCESS_INFORMATION pi = {};
            wchar_t cmdLine[] = L"cmd.exe";
            const wchar_t* startDir = L"C:\\";

            if (!CreateProcessW(nullptr, cmdLine, nullptr, nullptr, FALSE,
                EXTENDED_STARTUPINFO_PRESENT, nullptr, startDir,
                &si.StartupInfo, &pi)) {
                spdlog::error("ShellSession: CreateProcessW failed ({})", GetLastError());
                DeleteProcThreadAttributeList(attrList);
                HeapFree(GetProcessHeap(), 0, attrList);
                stop();
                return false;
            }

            hProcess_ = pi.hProcess;
            CloseHandle(pi.hThread);
            DeleteProcThreadAttributeList(attrList);
            HeapFree(GetProcessHeap(), 0, attrList);

            active_.store(true);
            readThread_ = std::thread(&ShellSession::readLoop, this);

            spdlog::info("ShellSession: Started with ConPTY (pid={}, {}x{})", pi.dwProcessId, cols, rows);
            return true;
        }

        void ShellSession::stop() {
            if (!active_.exchange(false) && !hPC_) return;

            if (hPC_) {
                ClosePseudoConsole(hPC_);
                hPC_ = nullptr;
            }

            if (hProcess_) {
                TerminateProcess(hProcess_, 0);
                WaitForSingleObject(hProcess_, 2000);
                CloseHandle(hProcess_);
                hProcess_ = nullptr;
            }

            if (hPipeOut_) { CloseHandle(hPipeOut_); hPipeOut_ = nullptr; }
            if (hPipeIn_) { CloseHandle(hPipeIn_); hPipeIn_ = nullptr; }

            if (readThread_.joinable()) {
                readThread_.join();
            }

            onOutput_ = nullptr;
            spdlog::info("ShellSession: Stopped");
        }

        void ShellSession::sendInput(const std::string& input) {
            if (!active_.load() || !hPipeOut_) return;

            DWORD written = 0;
            if (!WriteFile(hPipeOut_, input.c_str(), static_cast<DWORD>(input.size()), &written, nullptr)) {
                spdlog::warn("ShellSession: WriteFile failed ({})", GetLastError());
            }
        }

        void ShellSession::resize(short cols, short rows) {
            if (!active_.load() || !hPC_) return;
            if (cols < 1 || rows < 1) return;

            COORD size = { cols, rows };
            HRESULT hr = ResizePseudoConsole(hPC_, size);
            if (FAILED(hr)) {
                spdlog::warn("ShellSession: ResizePseudoConsole failed (hr=0x{:08X})", static_cast<unsigned>(hr));
            } else {
                spdlog::debug("ShellSession: Resized to {}x{}", cols, rows);
            }
        }

        void ShellSession::readLoop() {
            spdlog::info("ShellSession: Read loop started");

            std::vector<char> buffer(4096);

            while (active_.load()) {
                DWORD bytesRead = 0;
                if (!ReadFile(hPipeIn_, buffer.data(), static_cast<DWORD>(buffer.size()), &bytesRead, nullptr) || bytesRead == 0) {
                    break;
                }

                std::string output(buffer.data(), bytesRead);

                if (onOutput_) {
                    onOutput_(output);
                }
            }

            active_.store(false);
            spdlog::info("ShellSession: Read loop ended");

            if (onOutput_) {
                onOutput_("\r\n[Shell session ended]\r\n");
            }
        }

    }
}
