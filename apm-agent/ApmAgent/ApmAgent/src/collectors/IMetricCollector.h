#pragma once
#include <vector>
#include "../models/Metric.h"

namespace apm {
    namespace collectors {

        class IMetricCollector {
        public:
            virtual ~IMetricCollector() = default;
            virtual std::vector<Metric> collect() = 0;
            virtual bool isEnabled() const = 0;
            virtual std::string getName() const = 0;
        };

    } // namespace collectors
} // namespace apm