# SaaS APM Platform - Application Performance Monitoring

Enterprise-grade Application Performance Monitoring (APM) platform with real-time metrics collection, ML-based anomaly detection, and comprehensive analytics.

## 🎯 Project Overview

This project is a comprehensive APM solution consisting of:
- **Windows Agent (C++)**: High-performance metrics collector with GPU monitoring, temperature tracking, and advanced system metrics
- **Backend API (.NET 9)**: REST API + WebSocket with ML.NET anomaly detection, background workers, and multi-channel notifications
- **Frontend Dashboard (React)**: Real-time visualization with advanced analytics, custom dashboards, and dark/light themes

## 🏗️ System Architecture

```
┌─────────────────────────────────────────────────────┐
│                  Load Balancer                      │
│              (nginx / Azure AppGW)                  │
└───────────────────┬─────────────────────────────────┘
                    │
        ┌───────────┴───────────┐
        ↓                       ↓
┌───────────────┐       ┌───────────────┐
│  Backend API  │       │  Backend API  │
│  Instance #1  │       │  Instance #2  │
└───────┬───────┘       └───────┬───────┘
        │                       │
        └───────────┬───────────┘
                    ↓
        ┌───────────────────────┐
        │   Message Queue       │
        │   (RabbitMQ)          │
        └───────────────────────┘
                    ↓
        ┌───────────────────────┐
        │  Background Workers   │
        │  (Alerts, ML, etc.)   │
        └───────────────────────┘
                    ↓
    ┌───────────────┴───────────────┐
    ↓                               ↓
┌───────────┐               ┌───────────┐
│ TimescaleDB│               │   Redis   │
│ (Primary)  │──replication─→│  (Cache)  │
└───────────┘               └───────────┘
```

## 📊 Technology Stack

### Agent (C++)
- **Language**: C++17/20
- **APIs**: WinAPI, PDH, WMI, NVML (GPU)
- **HTTP**: WinHTTP + OpenSSL
- **JSON**: nlohmann/json
- **Compression**: zstd
- **Cache**: SQLite3
- **Build**: CMake, MSVC

### Backend (.NET)
- **Framework**: .NET 9.0
- **Language**: C# 12
- **Database**: TimescaleDB (PostgreSQL extension)
- **Cache**: Redis
- **Queue**: RabbitMQ
- **WebSocket**: SignalR
- **ML**: ML.NET
- **ORM**: Entity Framework Core 9
- **Logging**: Serilog
- **API Docs**: Swagger/OpenAPI

### Frontend (React)
- **Framework**: React 18
- **Language**: TypeScript 5
- **Build**: Vite
- **State**: Zustand
- **UI**: Material-UI v5
- **Charts**: Apache ECharts
- **HTTP**: Axios
- **WebSocket**: Socket.io-client

## 🚀 Features

### Core Features (MVP)
- ✅ Real-time system metrics collection (CPU, RAM, Disk, Network)
- ✅ Process monitoring with detailed metrics
- ✅ REST API with comprehensive endpoints
- ✅ Real-time dashboard with interactive charts
- ✅ Agent management and registration
- ✅ PostgreSQL database with EF Core

### Enhanced Features (Phase 2)
- 🔄 **WebSocket real-time updates** (SignalR)
- 🔄 **JWT Authentication + RBAC**
- 🔄 **Multi-channel notifications** (Email, Telegram, Slack, Discord)
- 🔄 **Background workers** (Alerts, Aggregation, Health Check)
- 🔄 **Redis caching** for high performance
- 🔄 **RabbitMQ message queue** for async processing
- 🔄 **Dark/Light themes**
- 🔄 **Advanced analytics pages** (Comparison, Heatmaps, Trends)

### Advanced Features (Phase 3)
- 🔄 **ML.NET anomaly detection** with forecasting
- 🔄 **GPU monitoring** (NVIDIA/AMD)
- 🔄 **Temperature monitoring** (CPU/GPU)
- 🔄 **Battery stats** for laptops
- 🔄 **Disk S.M.A.R.T.** health monitoring
- 🔄 **Per-adapter network metrics**
- 🔄 **Data compression** (zstd) in agent
- 🔄 **SQLite local cache** in agent
- 🔄 **Certificate pinning** for security
- 🔄 **Hot reload configuration**
- 🔄 **Custom dashboards** (drag-n-drop)
- 🔄 **Export functionality** (CSV, JSON, PDF)

## 📁 Project Structure

```
SaaS-APM/
├── apm-agent/              # C++ Windows Agent
│   └── ApmAgent/
│       ├── src/
│       │   ├── collectors/  # Metric collectors
│       │   ├── core/        # Agent core logic
│       │   ├── transport/   # HTTP client, buffer
│       │   ├── utils/       # Utilities, logger
│       │   └── main.cpp
│       └── config/          # Configuration files
│
├── apm-backend/            # .NET Backend
│   ├── ApmBackend.API/      # Web API controllers
│   ├── ApmBackend.Core/     # Domain entities
│   ├── ApmBackend.Application/ # Business logic
│   ├── ApmBackend.Infrastructure/ # Data access, external services
│   └── ApmBackend.Tests/    # Unit & integration tests
│
├── apm-frontend/           # React Frontend
│   ├── src/
│   │   ├── components/      # Reusable components
│   │   ├── pages/           # Page components
│   │   ├── services/        # API services
│   │   ├── store/           # Zustand state management
│   │   ├── types/           # TypeScript types
│   │   └── utils/           # Utility functions
│   └── public/
│
├── docker/                 # Docker configurations
├── docs/                   # Documentation
├── scripts/                # Deployment scripts
└── docker-compose.yml      # Multi-container setup
```

## 🛠️ Getting Started

### Prerequisites

- **Agent**: Visual Studio 2022, Windows SDK, C++17
- **Backend**: .NET 9 SDK, PostgreSQL 16+
- **Frontend**: Node.js 20+, npm/yarn
- **Infrastructure**: Docker & Docker Compose (optional)

### Quick Start with Docker Compose

```bash
# Clone the repository
git clone <repository-url>
cd SaaS-APM

# Start all services
docker-compose up -d

# Access the services
# Frontend: http://localhost:3000
# Backend API: http://localhost:5000
# Swagger: http://localhost:5000/swagger
```

### Manual Setup

#### 1. Backend Setup

```bash
cd apm-backend

# Restore dependencies
dotnet restore

# Update database
dotnet ef database update --project ApmBackend.API

# Run the API
dotnet run --project ApmBackend.API
```

#### 2. Frontend Setup

```bash
cd apm-frontend

# Install dependencies
npm install

# Start development server
npm run dev
```

#### 3. Agent Setup

```bash
cd apm-agent/ApmAgent

# Open in Visual Studio 2022
# Build solution (Ctrl+Shift+B)
# Run as Administrator

# Or build from command line
msbuild ApmAgent.sln /p:Configuration=Release
```

## 🗄️ Database Setup

### PostgreSQL with TimescaleDB

```bash
# Install TimescaleDB extension
docker run -d \
  --name timescaledb \
  -p 5432:5432 \
  -e POSTGRES_PASSWORD=your_password \
  timescale/timescaledb:latest-pg16

# Connect and create database
psql -U postgres -h localhost
CREATE DATABASE apm_db;
\c apm_db
CREATE EXTENSION IF NOT EXISTS timescaledb;
```

### Connection String

```json
{
  "ConnectionStrings": {
    "DefaultConnection": "Host=localhost;Port=5432;Database=apm_db;Username=postgres;Password=your_password"
  }
}
```

## 📊 API Documentation

### Metrics Endpoints

```
POST   /api/metrics/system          - Ingest system metrics
POST   /api/metrics/process         - Ingest process metrics
GET    /api/metrics/system          - Query system metrics
GET    /api/metrics/process         - Query process metrics
GET    /api/metrics/compare         - Compare agents
GET    /api/metrics/anomalies       - Get detected anomalies
GET    /api/metrics/forecast        - Get forecasted metrics
POST   /api/metrics/export          - Export metrics (CSV/JSON)
```

### Agent Endpoints

```
POST   /api/agents/register         - Register new agent
GET    /api/agents                  - List all agents
GET    /api/agents/{id}             - Get agent details
PUT    /api/agents/{id}             - Update agent
DELETE /api/agents/{id}             - Delete agent
GET    /api/agents/{id}/health      - Get agent health status
```

### WebSocket Endpoints

```
WS     /ws/metrics/{agentId}        - Live metrics stream
WS     /ws/alerts                   - Live alerts stream
WS     /ws/dashboard                - Live dashboard updates
```

Full API documentation available at: http://localhost:5000/swagger

## 🔐 Security Features

- **JWT Authentication** with refresh tokens
- **Role-Based Access Control (RBAC)**
- **API Rate Limiting** (per user, per endpoint)
- **Certificate Pinning** for agent communication
- **IP Whitelisting** for agents
- **Audit Logging** of all operations
- **Two-Factor Authentication (2FA)** support
- **Encryption at rest** for sensitive data

## 📈 Performance Metrics

| Metric | Target | Achieved |
|--------|--------|----------|
| Agent CPU Usage | < 2% | TBD |
| Agent RAM Usage | < 50 MB | TBD |
| API Response Time (p95) | < 200ms | TBD |
| API Throughput | 10,000+ req/min | TBD |
| Dashboard Load Time | < 2s | TBD |
| WebSocket Latency | < 50ms | TBD |
| Concurrent Agents | 10,000+ | TBD |
| System Uptime | 99.9% | TBD |

## 🧪 Testing

### Backend Tests

```bash
cd apm-backend
dotnet test
```

### Frontend Tests

```bash
cd apm-frontend
npm test
```

### Load Testing

```bash
# Using k6
k6 run scripts/load-test.js
```

## 📚 Documentation

- [Architecture Documentation](docs/architecture.md)
- [API Reference](docs/api-reference.md)
- [Agent Configuration](docs/agent-configuration.md)
- [Deployment Guide](docs/deployment.md)
- [Development Guide](docs/development.md)
- [Troubleshooting](docs/troubleshooting.md)

## 🤝 Contributing

This is a thesis/diploma project. Contributions are welcome after initial release.

## 📝 License

This project is developed as part of a university thesis/diploma work.

## 👥 Authors

- [Your Name] - Initial work and thesis project

## 🙏 Acknowledgments

- Supervisor: [Supervisor Name]
- University: [University Name]
- Year: 2025

## 📞 Support

For issues and questions:
- Create an issue in the repository
- Contact: [your-email]

---

**Status**: 🚧 In Development - Phase 2 (Enhanced Features)

**Version**: 2.0.0

**Last Updated**: 2025-11-06
