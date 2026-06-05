#include "InputSimulator.h"
#include <spdlog/spdlog.h>

namespace apm {
    namespace remote {

        void InputSimulator::handleInput(const nlohmann::json& input) {
            std::string inputType = input.value("inputType", "");

            int x = input.value("x", 0);
            int y = input.value("y", 0);

            if (inputType == "mouse_move") {
                moveMouse(x, y);
            }
            else if (inputType == "mouse_down") {
                int button = input.value("button", 0);
                mouseDown(x, y, button);
            }
            else if (inputType == "mouse_up") {
                int button = input.value("button", 0);
                mouseUp(x, y, button);
            }
            else if (inputType == "mouse_scroll") {
                int deltaY = input.value("deltaY", 0);
                mouseScroll(x, y, deltaY);
            }
            else if (inputType == "key_down") {
                int keyCode = input.value("keyCode", 0);
                keyDown(keyCode);
            }
            else if (inputType == "key_up") {
                int keyCode = input.value("keyCode", 0);
                keyUp(keyCode);
            }
        }

        void InputSimulator::setMousePosition(int x, int y) {
            int screenWidth = GetSystemMetrics(SM_CXSCREEN);
            int screenHeight = GetSystemMetrics(SM_CYSCREEN);

            int absX = static_cast<int>((static_cast<float>(x) / screenWidth) * 65535.0f);
            int absY = static_cast<int>((static_cast<float>(y) / screenHeight) * 65535.0f);

            INPUT inp = {};
            inp.type = INPUT_MOUSE;
            inp.mi.dx = absX;
            inp.mi.dy = absY;
            inp.mi.dwFlags = MOUSEEVENTF_ABSOLUTE | MOUSEEVENTF_MOVE;
            SendInput(1, &inp, sizeof(INPUT));
        }

        void InputSimulator::moveMouse(int x, int y) {
            setMousePosition(x, y);
        }

        void InputSimulator::mouseDown(int x, int y, int button) {
            setMousePosition(x, y);

            INPUT inp = {};
            inp.type = INPUT_MOUSE;

            switch (button) {
            case 0: inp.mi.dwFlags = MOUSEEVENTF_LEFTDOWN; break;
            case 1: inp.mi.dwFlags = MOUSEEVENTF_MIDDLEDOWN; break;
            case 2: inp.mi.dwFlags = MOUSEEVENTF_RIGHTDOWN; break;
            default: return;
            }

            SendInput(1, &inp, sizeof(INPUT));
        }

        void InputSimulator::mouseUp(int x, int y, int button) {
            setMousePosition(x, y);

            INPUT inp = {};
            inp.type = INPUT_MOUSE;

            switch (button) {
            case 0: inp.mi.dwFlags = MOUSEEVENTF_LEFTUP; break;
            case 1: inp.mi.dwFlags = MOUSEEVENTF_MIDDLEUP; break;
            case 2: inp.mi.dwFlags = MOUSEEVENTF_RIGHTUP; break;
            default: return;
            }

            SendInput(1, &inp, sizeof(INPUT));
        }

        void InputSimulator::mouseScroll(int x, int y, int deltaY) {
            setMousePosition(x, y);

            INPUT inp = {};
            inp.type = INPUT_MOUSE;
            inp.mi.dwFlags = MOUSEEVENTF_WHEEL;
            inp.mi.mouseData = static_cast<DWORD>(-deltaY);
            SendInput(1, &inp, sizeof(INPUT));
        }

        void InputSimulator::keyDown(int vkCode) {
            INPUT inp = {};
            inp.type = INPUT_KEYBOARD;
            inp.ki.wVk = static_cast<WORD>(vkCode);
            inp.ki.dwFlags = 0;

            if (vkCode >= 0x21 && vkCode <= 0x2E) {
                inp.ki.dwFlags |= KEYEVENTF_EXTENDEDKEY;
            }

            SendInput(1, &inp, sizeof(INPUT));
        }

        void InputSimulator::keyUp(int vkCode) {
            INPUT inp = {};
            inp.type = INPUT_KEYBOARD;
            inp.ki.wVk = static_cast<WORD>(vkCode);
            inp.ki.dwFlags = KEYEVENTF_KEYUP;

            if (vkCode >= 0x21 && vkCode <= 0x2E) {
                inp.ki.dwFlags |= KEYEVENTF_EXTENDEDKEY;
            }

            SendInput(1, &inp, sizeof(INPUT));
        }

    }
}
