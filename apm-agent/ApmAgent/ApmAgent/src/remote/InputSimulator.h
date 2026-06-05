#pragma once
#include <Windows.h>
#include <string>
#include <nlohmann/json.hpp>

namespace apm {
    namespace remote {

        class InputSimulator {
        public:
            void handleInput(const nlohmann::json& input);

        private:
            void moveMouse(int x, int y);
            void mouseDown(int x, int y, int button);
            void mouseUp(int x, int y, int button);
            void mouseScroll(int x, int y, int deltaY);
            void keyDown(int vkCode);
            void keyUp(int vkCode);

            void setMousePosition(int x, int y);
        };

    }
}
