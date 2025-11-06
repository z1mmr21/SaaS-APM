# APM Platform Implementation Guide

## Project Status: Phase 2 (Enhanced Features) - In Progress

This guide provides a comprehensive roadmap for completing the SaaS APM platform implementation based on Technical Specification v2.0.

---

## 📋 Current Implementation Status

### ✅ Completed (Phase 1 - Foundation)

#### Infrastructure Setup
- [x] Docker Compose orchestration with all services
- [x] TimescaleDB (PostgreSQL 16 + TimescaleDB extension)
- [x] Redis for caching
- [x] RabbitMQ for message queuing
- [x] Nginx reverse proxy with rate limiting
- [x] Prometheus + Grafana for monitoring
- [x] Health checks for all services
- [x] Dockerfiles for Backend, Workers, Frontend

#### Database Entities
- [x] Agent entity
- [x] SystemMetric entity (time-series)
- [x] ProcessMetric entity (time-series)
- [x] AgentMode entity
- [x] User entity (authentication)
- [x] RefreshToken entity (JWT refresh)
- [x] AuditLog entity (security logging)
- [x] Alert entity (monitoring alerts)
- [x] AlertRule entity (alert configuration)

#### Backend Structure
- [x] Clean Architecture (Core, Application, Infrastructure, API layers)
- [x] Entity Framework Core 9 with PostgreSQL
- [x] Swagger/OpenAPI documentation
- [x] Basic API controllers (Agents, Metrics, Processes, Analytics)
- [x] NuGet packages added (JWT, SignalR, Redis, RabbitMQ, ML.NET, etc.)

#### C++ Agent
- [x] Core agent structure
- [x] CPU metrics collection (PDH)
- [x] Memory metrics collection (PDH)
- [x] Disk I/O metrics collection (PDH)
- [x] Network metrics collection (PDH)
- [x] Process metrics collection (WinAPI + PDH)
- [x] HTTP client for data transmission
- [x] Basic buffering and configuration

#### Frontend
- [x] React 18 + TypeScript setup
- [x] Material-UI v5 components
- [x] ECharts for visualization
- [x] Zustand state management
- [x] Basic pages (Dashboard, Agents, TaskManager, Settings)
- [x] API service layer with Axios

### 🔄 In Progress (Phase 2 - Enhanced Features)

#### Authentication & Authorization
- [ ] **Create Authentication DTOs**
  - LoginRequest, RegisterRequest, TokenResponse
  - UserDto, CreateUserRequest, UpdateUserRequest
  - ChangePasswordRequest, ForgotPasswordRequest

- [ ] **Implement JWT Token Service**
  - Generate access tokens
  - Generate refresh tokens
  - Validate and decode tokens
  - Token revocation logic

- [ ] **Implement Authentication Service**
  - User registration with email validation
  - Login with JWT + refresh token
  - Token refresh endpoint
  - Password hashing (BCrypt)
  - Forgot password / reset password

- [ ] **Create AuthController**
  - POST /api/auth/register
  - POST /api/auth/login
  - POST /api/auth/refresh
  - POST /api/auth/logout
  - POST /api/auth/change-password

- [ ] **Configure JWT in Program.cs**
  - Add Authentication middleware
  - Configure JWT Bearer tokens
  - Add Authorization policies
  - Configure CORS properly

### 📝 Pending (Phase 2 & 3)

#### Real-time Communication (SignalR)
- [ ] Create MetricsHub for live metrics
- [ ] Create AlertsHub for live alerts
- [ ] Create DashboardHub for dashboard updates
- [ ] Configure SignalR in Program.cs
- [ ] Add authentication to SignalR hubs

#### Background Workers
- [ ] **MetricsAggregationWorker**
  - Aggregate 1s → 1m → 5m → 1h → 1d
  - Store aggregates in separate tables

- [ ] **AlertEvaluationWorker**
  - Fetch alert rules
  - Evaluate conditions
  - Create alerts when thresholds exceeded
  - Send notifications

- [ ] **AnomalyDetectionWorker** (ML.NET)
  - Load historical metrics
  - Train/update anomaly detection model
  - Detect anomalies in real-time
  - Create alerts for anomalies

- [ ] **HealthCheckWorker**
  - Monitor agent last_seen_at
  - Update is_online status
  - Create alerts for offline agents

- [ ] **DataRetentionWorker**
  - Apply retention policies
  - Clean old data based on configuration

- [ ] **ReportGenerationWorker**
  - Generate scheduled reports
  - Send email reports

#### Notification System
- [ ] **Email Service** (MailKit)
  - SMTP configuration
  - Email templates
  - Send alert emails

- [ ] **Telegram Bot Service**
  - Bot API integration
  - Send messages to channels/users

- [ ] **Slack Webhook Service**
  - Webhook integration
  - Format messages for Slack

- [ ] **Discord Webhook Service**
  - Webhook integration
  - Format messages for Discord

#### ML.NET Anomaly Detection
- [ ] Create AnomalyDetectionService
- [ ] Implement Time Series Anomaly Detection
- [ ] Baseline learning for normal behavior
- [ ] Spike/Dip/Change Point detection
- [ ] Store anomalies in database

#### Extended API Endpoints
- [ ] **GET /api/metrics/compare** - Compare multiple agents
- [ ] **GET /api/metrics/anomalies** - Get detected anomalies
- [ ] **GET /api/metrics/forecast** - Get forecasted metrics
- [ ] **GET /api/metrics/correlation** - Correlation analysis
- [ ] **POST /api/metrics/export** - Export to CSV/JSON/Parquet
- [ ] **Alert Management APIs**
  - CRUD for alert rules
  - Acknowledge/resolve alerts
  - Get alert history
- [ ] **User Management APIs** (Admin only)
  - List users
  - Create/Update/Delete users
  - Manage roles

#### C++ Agent Enhancements
- [ ] **GPU Monitoring**
  - NVIDIA GPU support (NVML)
  - AMD GPU support (ADL)
  - GPU usage, memory, temperature

- [ ] **Temperature Monitoring**
  - CPU temperature (WMI)
  - Motherboard sensors

- [ ] **Battery Monitoring**
  - Battery level, status
  - Power consumption
  - Charging state

- [ ] **Disk Health (S.M.A.R.T.)**
  - Read S.M.A.R.T. attributes via WMI
  - Predict disk failures

- [ ] **Per-Adapter Network Metrics**
  - Separate stats for each network adapter
  - Wi-Fi signal strength
  - Connection quality

- [ ] **Extended Process Metrics**
  - Handle count
  - I/O operations per process
  - Network connections per process
  - Process tree (parent-child)
  - Command line arguments

- [ ] **Compression (zstd)**
  - Compress metrics before sending
  - Reduce bandwidth usage

- [ ] **SQLite Local Cache**
  - Replace file-based buffer
  - Persistent queue for offline resilience

- [ ] **Certificate Pinning**
  - Pin backend SSL certificate
  - Prevent MITM attacks

- [ ] **Hot Reload Configuration**
  - Watch config file for changes
  - Reload without restart

- [ ] **Remote Configuration**
  - Fetch config from backend
  - Dynamic feature flags

#### Frontend Enhancements
- [ ] **WebSocket Integration**
  - Connect to SignalR hubs
  - Real-time metrics updates
  - Live alerts notifications

- [ ] **Dark/Light Theme**
  - Theme toggle switch
  - Persist theme preference
  - System theme detection

- [ ] **Advanced Analytics Pages**
  - Comparison View (compare agents)
  - Heatmap View (resource usage over time)
  - Anomalies Page (ML-detected anomalies)
  - Forecasting Page (predictions)
  - Correlation Matrix

- [ ] **Notification Center**
  - In-app notification dropdown
  - Browser push notifications
  - Sound alerts for critical events

- [ ] **Custom Dashboards**
  - Drag-n-drop dashboard builder
  - Save/load dashboard layouts
  - Share dashboards via links

- [ ] **Export Functionality**
  - Export charts to PNG/PDF
  - Export data to CSV/JSON
  - Scheduled report exports

- [ ] **User Management UI** (Admin)
  - User list with roles
  - Create/Edit/Delete users
  - Role assignment

- [ ] **Alert Management UI**
  - Alert rules CRUD
  - Alert history with filtering
  - Acknowledge/resolve alerts
  - Notification channel configuration

---

## 🚀 Implementation Steps (Recommended Order)

### Step 1: Complete Authentication System (2-3 days)

```csharp
// 1. Create DTOs in ApmBackend.Application/DTOs/Auth/
- LoginRequestDto.cs
- RegisterRequestDto.cs
- TokenResponseDto.cs
- UserDto.cs
- ChangePasswordDto.cs

// 2. Create Services in ApmBackend.Application/Services/
- ITokenService.cs (interface)
- TokenService.cs (JWT generation/validation)
- IAuthService.cs (interface)
- AuthService.cs (authentication logic)
- IPasswordHasher.cs (interface)
- PasswordHasher.cs (BCrypt hashing)

// 3. Create Controller in ApmBackend.API/Controllers/
- AuthController.cs

// 4. Update Program.cs
- Add JWT authentication
- Configure authorization policies
- Add password hashing service
```

### Step 2: Implement SignalR Real-time Updates (1-2 days)

```csharp
// 1. Create Hubs in ApmBackend.API/Hubs/
- MetricsHub.cs
- AlertsHub.cs
- DashboardHub.cs

// 2. Update Program.cs
- AddSignalR()
- MapHub<MetricsHub>("/ws/metrics")
- MapHub<AlertsHub>("/ws/alerts")
- MapHub<DashboardHub>("/ws/dashboard")

// 3. Frontend WebSocket Client
- Create services/websocketService.ts
- Connect to hubs
- Subscribe to real-time events
```

### Step 3: Implement Background Workers (3-4 days)

```csharp
// 1. Create Workers in ApmBackend.Application/Workers/
- MetricsAggregationWorker.cs (IHostedService)
- AlertEvaluationWorker.cs
- HealthCheckWorker.cs
- DataRetentionWorker.cs

// 2. Create Worker project (optional, separate service)
- ApmBackend.Workers/Program.cs
- Configure all workers

// 3. Update Program.cs (if in same project)
- AddHostedService<MetricsAggregationWorker>()
- AddHostedService<AlertEvaluationWorker>()
- etc.
```

### Step 4: Implement Notification System (2-3 days)

```csharp
// 1. Create Notification Services in ApmBackend.Infrastructure/Services/
- IEmailService.cs + EmailService.cs (MailKit)
- ITelegramService.cs + TelegramService.cs
- ISlackService.cs + SlackService.cs
- INotificationService.cs + NotificationService.cs (orchestrator)

// 2. Configure in appsettings.json
- SMTP settings
- Telegram bot token
- Slack webhook URL

// 3. Integrate with AlertEvaluationWorker
- Call notification service when alert triggered
```

### Step 5: Implement ML.NET Anomaly Detection (2-3 days)

```csharp
// 1. Create ML Service in ApmBackend.Application/Services/ML/
- IAnomalyDetectionService.cs
- AnomalyDetectionService.cs

// 2. Create Worker
- AnomalyDetectionWorker.cs
- Runs every 5-10 minutes
- Analyzes recent metrics
- Creates alerts for anomalies

// 3. Create API endpoint
- GET /api/metrics/anomalies
```

### Step 6: Enhance C++ Agent (5-7 days)

```cpp
// 1. Add GPU Monitoring
- Create GpuCollector.cpp/h
- Integrate NVML/ADL libraries
- Collect GPU metrics

// 2. Add Temperature Monitoring
- Create TemperatureCollector.cpp/h
- Use WMI to read sensors

// 3. Add Compression
- Integrate zstd library
- Compress JSON before sending

// 4. Add SQLite Cache
- Replace file buffer with SQLite
- Implement persistent queue

// 5. Implement Hot Reload
- Watch config.json for changes
- Reload configuration dynamically
```

### Step 7: Enhance Frontend (4-5 days)

```typescript
// 1. Add WebSocket Service
- services/websocketService.ts
- Connect to SignalR hubs

// 2. Implement Dark/Light Theme
- Create theme context
- Add theme toggle button
- Persist preference

// 3. Create Advanced Analytics Pages
- pages/Comparison.tsx
- pages/Anomalies.tsx
- pages/Heatmap.tsx

// 4. Add Notification Center
- components/NotificationCenter.tsx
- In-app notifications
- Browser push notifications

// 5. Implement Alert Management UI
- pages/Alerts.tsx
- pages/AlertRules.tsx
```

### Step 8: Testing & Documentation (3-4 days)

```bash
# 1. Unit Tests
- Backend: xUnit tests for services
- Frontend: Vitest tests for components
- Agent: GoogleTest for collectors

# 2. Integration Tests
- API endpoint tests
- Database integration tests
- WebSocket connection tests

# 3. Load Tests
- k6 load testing scripts
- Simulate 1000+ agents

# 4. Documentation
- Complete API documentation
- User manual
- Deployment guide
- Architecture diagrams (UML)
```

---

## 📦 Quick Start for Development

### 1. Start Infrastructure

```bash
# Start all services with Docker Compose
docker-compose up -d

# Check services are running
docker-compose ps

# View logs
docker-compose logs -f backend-api
```

### 2. Apply Database Migrations

```bash
cd apm-backend/ApmBackend.API

# Create migration
dotnet ef migrations add InitialCreate

# Update database
dotnet ef database update
```

### 3. Run Backend API

```bash
cd apm-backend/ApmBackend.API
dotnet run
# API will be available at http://localhost:5000
# Swagger at http://localhost:5000/swagger
```

### 4. Run Frontend

```bash
cd apm-frontend
npm install
npm run dev
# Frontend will be available at http://localhost:3000
```

### 5. Build and Run Agent (Windows)

```bash
cd apm-agent/ApmAgent
# Open ApmAgent.sln in Visual Studio 2022
# Build solution (Ctrl+Shift+B)
# Run as Administrator
```

---

## 🔧 Configuration Files

### Backend appsettings.json

```json
{
  "ConnectionStrings": {
    "DefaultConnection": "Host=localhost;Port=5432;Database=apm_db;Username=postgres;Password=your_password"
  },
  "Redis": {
    "Configuration": "localhost:6379,password=redis_password"
  },
  "RabbitMQ": {
    "Host": "localhost",
    "Port": 5672,
    "Username": "rabbitmq",
    "Password": "rabbitmq_password"
  },
  "JWT": {
    "Secret": "your-super-secret-jwt-key-minimum-32-characters-long",
    "Issuer": "ApmBackend",
    "Audience": "ApmFrontend",
    "AccessTokenExpirationMinutes": 60,
    "RefreshTokenExpirationDays": 7
  },
  "Email": {
    "SmtpHost": "smtp.gmail.com",
    "SmtpPort": 587,
    "SmtpUsername": "your-email@gmail.com",
    "SmtpPassword": "your-app-password",
    "FromEmail": "noreply@yourdomain.com",
    "FromName": "APM Platform"
  },
  "Telegram": {
    "BotToken": "your-telegram-bot-token",
    "DefaultChatId": "your-chat-id"
  },
  "Slack": {
    "WebhookUrl": "https://hooks.slack.com/services/YOUR/WEBHOOK/URL"
  },
  "Serilog": {
    "MinimumLevel": {
      "Default": "Information",
      "Override": {
        "Microsoft": "Warning",
        "System": "Warning"
      }
    }
  }
}
```

### Frontend .env

```bash
VITE_API_URL=http://localhost:5000
VITE_WS_URL=ws://localhost:5000
```

### Agent config.json

```json
{
  "agentId": "auto",
  "serverUrl": "http://localhost:5000/api",
  "collectionIntervalMs": 1000,
  "sendIntervalMs": 5000,
  "enableSystemMetrics": true,
  "enableProcessMetrics": true,
  "enableGpuMetrics": true,
  "enableTemperature": true,
  "topProcessCount": 10,
  "compressionEnabled": true,
  "cacheEnabled": true
}
```

---

## 🧪 Testing Strategy

### Unit Tests (Backend)

```bash
cd apm-backend/ApmBackend.Tests
dotnet test --logger "console;verbosity=detailed"
```

### Integration Tests

```bash
# Use TestContainers for database testing
dotnet test --filter "Category=Integration"
```

### Load Testing

```bash
# Install k6
# Run load test
k6 run scripts/load-test.js
```

### Frontend Tests

```bash
cd apm-frontend
npm test
npm run test:coverage
```

---

## 📊 Performance Targets

| Metric | Target | Status |
|--------|--------|--------|
| Agent CPU Usage | < 2% | ⏳ To verify |
| Agent RAM Usage | < 50 MB | ⏳ To verify |
| API Response Time (p95) | < 200ms | ⏳ To verify |
| API Throughput | 10,000+ req/min | ⏳ To verify |
| Dashboard Load Time | < 2s | ⏳ To verify |
| WebSocket Latency | < 50ms | ⏳ To verify |
| Concurrent Agents | 1,000+ | ⏳ To verify |
| Data Retention | Raw: 7d, Agg: 5y | ⏳ To configure |

---

## 🚨 Common Issues & Solutions

### Issue 1: Database Connection Failed

```bash
# Check if PostgreSQL is running
docker-compose ps timescaledb

# Check logs
docker-compose logs timescaledb

# Restart service
docker-compose restart timescaledb
```

### Issue 2: Agent Can't Connect to Backend

```bash
# Check if backend API is running
curl http://localhost:5000/health

# Check agent logs
# Verify serverUrl in config.json
# Check firewall settings
```

### Issue 3: Redis Connection Error

```bash
# Test Redis connection
redis-cli -h localhost -p 6379 -a redis_password ping

# Should return PONG
```

### Issue 4: RabbitMQ Not Accessible

```bash
# Check RabbitMQ management UI
# http://localhost:15672
# Username: rabbitmq
# Password: rabbitmq_password
```

---

## 📚 Additional Resources

### Documentation
- [TimescaleDB Docs](https://docs.timescale.com/)
- [SignalR Docs](https://docs.microsoft.com/en-us/aspnet/core/signalr/)
- [ML.NET Docs](https://docs.microsoft.com/en-us/dotnet/machine-learning/)
- [ECharts Docs](https://echarts.apache.org/en/index.html)

### Tools
- **Postman**: For API testing
- **Redis Insight**: For Redis debugging
- **PgAdmin**: For PostgreSQL management
- **RabbitMQ Management**: For queue monitoring

---

## 🎯 Success Criteria

### For Diploma Defense

1. ✅ **Working Demo**
   - Agent collecting and sending metrics
   - Backend receiving and storing data
   - Frontend displaying real-time charts
   - Alerts triggering correctly

2. ✅ **Documentation**
   - Architecture diagrams (UML)
   - API documentation (Swagger)
   - Database ER diagram
   - Deployment guide
   - User manual

3. ✅ **Testing Results**
   - Unit test coverage > 70%
   - Load test results (1000 agents)
   - Performance benchmarks

4. ✅ **Advanced Features** (For high grade)
   - ML anomaly detection working
   - Real-time WebSocket updates
   - Multi-channel notifications
   - GPU monitoring

---

## 📅 Estimated Timeline

- **Week 1-2**: Authentication + SignalR
- **Week 3-4**: Background Workers + Notifications
- **Week 5-6**: ML.NET + Extended API
- **Week 7-8**: C++ Agent Enhancements
- **Week 9-10**: Frontend Enhancements
- **Week 11-12**: Testing + Documentation
- **Week 13-14**: Polish + Presentation Prep

**Total: ~14 weeks (3.5 months)**

---

## 🤝 Need Help?

If you encounter issues:
1. Check logs: `docker-compose logs [service-name]`
2. Review this guide for troubleshooting
3. Check GitHub Issues
4. Consult documentation links above

---

**Version**: 2.0
**Last Updated**: 2025-11-06
**Status**: Phase 2 In Progress (30% complete)

Good luck with your implementation! 🚀
