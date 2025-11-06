# System Architecture Documentation

## 1. Overview

The SaaS APM Platform follows a **microservices-inspired** architecture with clear separation of concerns across three main components:

1. **Windows Agent (C++)** - Data collection layer
2. **Backend API (.NET)** - Business logic and data processing layer
3. **Frontend (React)** - Presentation layer

## 2. Architecture Diagram

```
┌──────────────────────────────────────────────────────────────┐
│                     Windows Agents                           │
│  ┌─────────┐  ┌─────────┐  ┌─────────┐  ┌─────────┐        │
│  │ Agent 1 │  │ Agent 2 │  │ Agent 3 │  │Agent N  │        │
│  │ (C++)   │  │ (C++)   │  │ (C++)   │  │(C++)    │        │
│  └────┬────┘  └────┬────┘  └────┬────┘  └────┬────┘        │
│       │            │            │            │               │
│       └────────────┴────────────┴────────────┘               │
│                         │ HTTPS/JSON                         │
└─────────────────────────┼──────────────────────────────────────┘
                          │
                          ↓
┌──────────────────────────────────────────────────────────────┐
│                   API Gateway / Load Balancer                │
│                  (nginx / Azure Application Gateway)         │
│  - Rate Limiting                                             │
│  - SSL Termination                                           │
│  - Request Routing                                           │
└────────────────────────┬─────────────────────────────────────┘
                         │
        ┌────────────────┴────────────────┐
        ↓                                 ↓
┌────────────────┐              ┌────────────────┐
│  Backend API   │              │  Backend API   │
│  Instance #1   │              │  Instance #2   │
│  (.NET 9)      │              │  (.NET 9)      │
│                │              │                │
│  ┌──────────┐  │              │  ┌──────────┐  │
│  │REST API  │  │              │  │REST API  │  │
│  │          │  │              │  │          │  │
│  │SignalR   │  │              │  │SignalR   │  │
│  │WebSocket │  │              │  │WebSocket │  │
│  └──────────┘  │              │  └──────────┘  │
└────┬───────┬───┘              └───┬───────┬────┘
     │       │                      │       │
     │       │   ┌──────────────────┘       │
     │       │   │                          │
     │       └───┼──────────┬───────────────┘
     │           │          │
     ↓           ↓          ↓
┌─────────┐  ┌──────────┐  ┌──────────────────┐
│  Redis  │  │ RabbitMQ │  │ Background Workers│
│  Cache  │  │  Queue   │  │                  │
│         │  │          │  │ • AlertWorker    │
│ Sessions│  │ Pub/Sub  │  │ • AggregationW.  │
│ Rate    │  │ Messages │  │ • AnomalyDetectW.│
│ Limiting│  │          │  │ • HealthCheckW.  │
└─────────┘  └────┬─────┘  │ • RetentionW.    │
                  │        │ • ReportW.       │
                  │        └────┬─────────────┘
                  │             │
                  └─────────┬───┘
                            │
                            ↓
              ┌─────────────────────────┐
              │     TimescaleDB         │
              │   (PostgreSQL 16 +      │
              │    TimescaleDB ext)     │
              │                         │
              │  • agents               │
              │  • system_metrics       │
              │  • process_metrics      │
              │  • alerts               │
              │  • notifications        │
              │  • users                │
              │  • audit_logs           │
              └─────────────────────────┘
                      │
                      ↓
              ┌─────────────────────────┐
              │  TimescaleDB Replica    │
              │  (Read-only)            │
              │  - Analytics queries    │
              │  - Reports generation   │
              └─────────────────────────┘
```

## 3. Component Details

### 3.1 Windows Agent (C++)

**Responsibilities:**
- Collect system metrics (CPU, RAM, Disk, Network, GPU, Temperature)
- Collect process metrics with extended information
- Buffer metrics locally (SQLite cache)
- Compress data before transmission (zstd)
- Send data to Backend API via HTTPS
- Self-healing and resource management

**Architecture:**

```
┌───────────────────────────────────────────────┐
│              Agent Core                       │
│  ┌─────────────────────────────────────────┐ │
│  │         Configuration Manager           │ │
│  │  - Hot Reload                          │ │
│  │  - Remote Config                       │ │
│  └─────────────────────────────────────────┘ │
│                                               │
│  ┌─────────────────────────────────────────┐ │
│  │         Collectors Manager              │ │
│  ├─────────────────────────────────────────┤ │
│  │ • CpuCollector (PDH)                    │ │
│  │ • MemoryCollector (PDH)                 │ │
│  │ • DiskCollector (PDH + WMI)             │ │
│  │ • NetworkCollector (PDH)                │ │
│  │ • ProcessCollector (WinAPI + PDH)       │ │
│  │ • GpuCollector (NVML/ADL)               │ │
│  │ • TemperatureCollector (WMI)            │ │
│  │ • BatteryCollector (WinAPI)             │ │
│  └─────────────────────────────────────────┘ │
│                    ↓                          │
│  ┌─────────────────────────────────────────┐ │
│  │         Metric Buffer                   │ │
│  │  - In-memory queue                      │ │
│  │  - SQLite persistent cache              │ │
│  │  - Compression (zstd)                   │ │
│  └─────────────────────────────────────────┘ │
│                    ↓                          │
│  ┌─────────────────────────────────────────┐ │
│  │         HTTP Transport                  │ │
│  │  - WinHTTP + OpenSSL                    │ │
│  │  - Certificate Pinning                  │ │
│  │  - Retry Logic                          │ │
│  │  - Rate Limiting                        │ │
│  └─────────────────────────────────────────┘ │
│                    ↓                          │
│               Backend API                     │
└───────────────────────────────────────────────┘
```

**Key Technologies:**
- **Language**: C++17/20, MSVC
- **APIs**: WinAPI, PDH (Performance Data Helper), WMI (Windows Management Instrumentation)
- **GPU**: NVML (NVIDIA), ADL (AMD)
- **HTTP**: WinHTTP + OpenSSL
- **JSON**: nlohmann/json
- **Compression**: zstd
- **Storage**: SQLite3
- **Build**: CMake, MSBuild

### 3.2 Backend API (.NET)

**Clean Architecture Layers:**

```
┌─────────────────────────────────────────────────┐
│              Presentation Layer                 │
│           (ApmBackend.API)                      │
│  • Controllers                                  │
│  • Middleware (Auth, Exception, Logging)        │
│  • SignalR Hubs                                 │
│  • DTOs                                         │
└────────────────────┬────────────────────────────┘
                     │
┌────────────────────▼────────────────────────────┐
│            Application Layer                    │
│        (ApmBackend.Application)                 │
│  • Services (Business Logic)                    │
│  • Interfaces                                   │
│  • Validators (FluentValidation)                │
│  • Mappings (AutoMapper)                        │
│  • Background Workers                           │
└────────────────────┬────────────────────────────┘
                     │
┌────────────────────▼────────────────────────────┐
│              Domain Layer                       │
│            (ApmBackend.Core)                    │
│  • Entities                                     │
│  • Enums                                        │
│  • Exceptions                                   │
│  • Interfaces (Repository pattern)              │
└────────────────────┬────────────────────────────┘
                     │
┌────────────────────▼────────────────────────────┐
│          Infrastructure Layer                   │
│       (ApmBackend.Infrastructure)               │
│  • Data Access (EF Core)                        │
│  • External Services                            │
│    - Redis                                      │
│    - RabbitMQ                                   │
│    - Email/SMS                                  │
│    - Telegram/Slack                             │
│  • ML.NET Services                              │
└─────────────────────────────────────────────────┘
```

**Key Endpoints:**

1. **Metrics API** (`/api/metrics`)
   - `POST /system` - Ingest system metrics
   - `POST /process` - Ingest process metrics
   - `GET /system` - Query system metrics
   - `GET /process` - Query process metrics
   - `GET /compare` - Compare agents
   - `GET /anomalies` - Get anomalies
   - `GET /forecast` - Get forecasts
   - `POST /export` - Export data

2. **Agents API** (`/api/agents`)
   - `POST /register` - Register agent
   - `GET /` - List agents
   - `GET /{id}` - Get agent
   - `PUT /{id}` - Update agent
   - `DELETE /{id}` - Delete agent
   - `GET /{id}/health` - Health check

3. **Analytics API** (`/api/analytics`)
   - `GET /summary` - Dashboard summary
   - `GET /trends` - Trend analysis
   - `GET /health` - Health scores
   - `GET /capacity` - Capacity planning

4. **Alerts API** (`/api/alerts`)
   - `POST /` - Create alert rule
   - `GET /` - List alerts
   - `GET /{id}` - Get alert
   - `PUT /{id}` - Update alert
   - `DELETE /{id}` - Delete alert

5. **Auth API** (`/api/auth`)
   - `POST /login` - User login
   - `POST /register` - User registration
   - `POST /refresh` - Refresh token
   - `POST /logout` - User logout

**Background Workers:**

```
┌──────────────────────────────────────────────┐
│         Background Workers                   │
├──────────────────────────────────────────────┤
│ 1. MetricsAggregationWorker                  │
│    - Aggregates raw metrics                  │
│    - 1m → 5m → 1h → 1d                       │
│    - Runs every minute                       │
│                                              │
│ 2. AlertEvaluationWorker                     │
│    - Evaluates alert rules                   │
│    - Triggers notifications                  │
│    - Runs every 30 seconds                   │
│                                              │
│ 3. AnomalyDetectionWorker                    │
│    - ML.NET anomaly detection                │
│    - Learns baseline behavior                │
│    - Runs every 5 minutes                    │
│                                              │
│ 4. HealthCheckWorker                         │
│    - Monitors agent health                   │
│    - Updates online/offline status           │
│    - Runs every minute                       │
│                                              │
│ 5. DataRetentionWorker                       │
│    - Cleans old data                         │
│    - Applies retention policies              │
│    - Runs daily at 2 AM                      │
│                                              │
│ 6. ReportGenerationWorker                    │
│    - Generates scheduled reports             │
│    - Sends email reports                     │
│    - Runs as scheduled                       │
└──────────────────────────────────────────────┘
```

### 3.3 Frontend (React)

**Architecture:**

```
┌─────────────────────────────────────────────┐
│              React Application              │
│                                             │
│  ┌───────────────────────────────────────┐ │
│  │          Routing Layer                │ │
│  │       (React Router DOM)              │ │
│  └───────────────────────────────────────┘ │
│                    │                        │
│  ┌────────────────┴──────────────────────┐ │
│  │           Pages                       │ │
│  ├───────────────────────────────────────┤ │
│  │ • Dashboard (Live metrics)            │ │
│  │ • Agents (Agent list)                 │ │
│  │ • TaskManager (Processes)             │ │
│  │ • Analytics (Advanced)                │ │
│  │ • Alerts (Alert management)           │ │
│  │ • Settings (User settings)            │ │
│  │ • Admin (User management)             │ │
│  └───────────────────────────────────────┘ │
│                    │                        │
│  ┌────────────────┴──────────────────────┐ │
│  │         Components                    │ │
│  ├───────────────────────────────────────┤ │
│  │ • Charts (ECharts wrappers)           │ │
│  │ • Tables (MUI DataGrid)               │ │
│  │ • Forms (React Hook Form)             │ │
│  │ • Layout (Nav, Sidebar)               │ │
│  │ • Notifications (Toast, Alerts)       │ │
│  └───────────────────────────────────────┘ │
│                    │                        │
│  ┌────────────────┴──────────────────────┐ │
│  │      State Management (Zustand)       │ │
│  ├───────────────────────────────────────┤ │
│  │ • authStore (User auth)               │ │
│  │ • metricsStore (Metrics data)         │ │
│  │ • agentStore (Agents data)            │ │
│  │ • alertStore (Alerts data)            │ │
│  │ • themeStore (UI theme)               │ │
│  └───────────────────────────────────────┘ │
│                    │                        │
│  ┌────────────────┴──────────────────────┐ │
│  │          Services Layer               │ │
│  ├───────────────────────────────────────┤ │
│  │ • apiService (REST API)               │ │
│  │ • wsService (WebSocket)               │ │
│  │ • authService (Authentication)        │ │
│  │ • storageService (LocalStorage)       │ │
│  └───────────────────────────────────────┘ │
│                    │                        │
│                    ↓                        │
│            Backend API + WebSocket          │
└─────────────────────────────────────────────┘
```

**Key Features:**
- Real-time updates via WebSocket (SignalR)
- Dark/Light theme switching
- Responsive design (Desktop/Tablet/Mobile)
- Advanced charting (ECharts)
- Custom dashboards
- Export functionality (PNG, PDF, CSV)

## 4. Data Flow

### 4.1 Metrics Ingestion Flow

```
Agent → Collect Metrics → Buffer (SQLite) → Compress (zstd)
  → HTTPS POST → Backend API → Validate → RabbitMQ Queue
  → Background Worker → Process → TimescaleDB → Redis Cache
  → SignalR → Frontend (Real-time update)
```

### 4.2 Alert Flow

```
Background Worker → Query Metrics → Evaluate Rules
  → Threshold Exceeded? → Yes → Create Alert
  → RabbitMQ Queue → Notification Service
  → Send (Email/Telegram/Slack) → Log to DB
  → SignalR → Frontend (Alert notification)
```

### 4.3 Anomaly Detection Flow

```
Background Worker → Fetch Metrics (30 min window)
  → ML.NET Model → Detect Anomalies
  → Found? → Yes → Store Anomaly → Create Alert
  → Update Model (learn) → Next iteration
```

## 5. Database Schema

### 5.1 Main Tables

```sql
-- Agents
CREATE TABLE agents (
    id SERIAL PRIMARY KEY,
    agent_id VARCHAR(100) UNIQUE NOT NULL,
    name VARCHAR(200) NOT NULL,
    hostname VARCHAR(100),
    os_version VARCHAR(50),
    architecture VARCHAR(20),
    cpu_cores INT,
    total_memory_mb BIGINT,
    ip_address VARCHAR(50),
    first_seen_at TIMESTAMPTZ DEFAULT NOW(),
    last_seen_at TIMESTAMPTZ DEFAULT NOW(),
    is_online BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- System Metrics (Hypertable)
CREATE TABLE system_metrics (
    id BIGSERIAL,
    agent_id_ref INT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    agent_string_id VARCHAR(100) NOT NULL,
    metric_name VARCHAR(100) NOT NULL,
    metric_type VARCHAR(50) NOT NULL,
    value DOUBLE PRECISION NOT NULL,
    timestamp TIMESTAMPTZ NOT NULL,
    metadata JSONB,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (id, timestamp)
);

-- Convert to TimescaleDB hypertable
SELECT create_hypertable('system_metrics', 'timestamp');

-- Process Metrics (Hypertable)
CREATE TABLE process_metrics (
    id BIGSERIAL,
    agent_id_ref INT NOT NULL REFERENCES agents(id) ON DELETE CASCADE,
    pid INT NOT NULL,
    process_name VARCHAR(200) NOT NULL,
    cpu_usage DOUBLE PRECISION,
    memory_mb DOUBLE PRECISION,
    disk_read_mb DOUBLE PRECISION,
    disk_write_mb DOUBLE PRECISION,
    network_in_kb DOUBLE PRECISION,
    network_out_kb DOUBLE PRECISION,
    handle_count INT,
    thread_count INT,
    timestamp TIMESTAMPTZ NOT NULL,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    PRIMARY KEY (id, timestamp)
);

SELECT create_hypertable('process_metrics', 'timestamp');

-- Alerts
CREATE TABLE alerts (
    id SERIAL PRIMARY KEY,
    agent_id_ref INT REFERENCES agents(id) ON DELETE CASCADE,
    alert_type VARCHAR(50) NOT NULL,
    severity VARCHAR(20) NOT NULL,
    metric_name VARCHAR(100),
    threshold_value DOUBLE PRECISION,
    actual_value DOUBLE PRECISION,
    message TEXT,
    is_acknowledged BOOLEAN DEFAULT FALSE,
    acknowledged_at TIMESTAMPTZ,
    acknowledged_by INT,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    resolved_at TIMESTAMPTZ
);

-- Users
CREATE TABLE users (
    id SERIAL PRIMARY KEY,
    email VARCHAR(200) UNIQUE NOT NULL,
    password_hash VARCHAR(255) NOT NULL,
    full_name VARCHAR(200),
    role VARCHAR(50) DEFAULT 'user',
    is_active BOOLEAN DEFAULT TRUE,
    created_at TIMESTAMPTZ DEFAULT NOW(),
    updated_at TIMESTAMPTZ DEFAULT NOW()
);

-- Audit Logs
CREATE TABLE audit_logs (
    id BIGSERIAL PRIMARY KEY,
    user_id INT REFERENCES users(id),
    action VARCHAR(100) NOT NULL,
    entity_type VARCHAR(50),
    entity_id INT,
    details JSONB,
    ip_address VARCHAR(50),
    user_agent TEXT,
    created_at TIMESTAMPTZ DEFAULT NOW()
);
```

### 5.2 Indexing Strategy

```sql
-- Agents
CREATE INDEX idx_agents_agent_id ON agents(agent_id);
CREATE INDEX idx_agents_last_seen ON agents(last_seen_at);
CREATE INDEX idx_agents_is_online ON agents(is_online);

-- System Metrics
CREATE INDEX idx_system_metrics_agent_timestamp
    ON system_metrics(agent_id_ref, timestamp DESC);
CREATE INDEX idx_system_metrics_metric_name
    ON system_metrics(metric_name);

-- Process Metrics
CREATE INDEX idx_process_metrics_agent_timestamp
    ON process_metrics(agent_id_ref, timestamp DESC);
CREATE INDEX idx_process_metrics_process_name
    ON process_metrics(process_name);

-- Alerts
CREATE INDEX idx_alerts_agent_created
    ON alerts(agent_id_ref, created_at DESC);
CREATE INDEX idx_alerts_acknowledged
    ON alerts(is_acknowledged);
```

### 5.3 Data Retention Policy

```sql
-- Retention policies for TimescaleDB
-- Raw data: 7 days
SELECT add_retention_policy('system_metrics', INTERVAL '7 days');
SELECT add_retention_policy('process_metrics', INTERVAL '7 days');

-- Continuous aggregates for historical data
-- 1-minute aggregates: 30 days
CREATE MATERIALIZED VIEW system_metrics_1min
WITH (timescaledb.continuous) AS
SELECT agent_id_ref, metric_name,
       time_bucket('1 minute', timestamp) AS bucket,
       AVG(value) as avg_value,
       MAX(value) as max_value,
       MIN(value) as min_value
FROM system_metrics
GROUP BY agent_id_ref, metric_name, bucket;

SELECT add_retention_policy('system_metrics_1min', INTERVAL '30 days');

-- 5-minute aggregates: 90 days
-- 1-hour aggregates: 1 year
-- 1-day aggregates: 5 years
```

## 6. Security Architecture

### 6.1 Authentication Flow

```
User → Login Request → Backend API
  → Validate Credentials → Generate JWT + Refresh Token
  → Store Refresh Token (Redis) → Return Tokens
  → Frontend stores JWT (memory) + Refresh Token (httpOnly cookie)
```

### 6.2 Agent Authentication

```
Agent → Register Request (with HardwareID)
  → Backend validates → Generate API Key
  → Store API Key (hashed) → Return API Key
  → Agent stores API Key → Include in all requests (Header)
```

### 6.3 Security Measures

- **HTTPS Only** - All communication encrypted
- **JWT Tokens** - Stateless authentication
- **Refresh Tokens** - Secure token rotation
- **API Rate Limiting** - DDoS protection
- **Certificate Pinning** - Agent security
- **IP Whitelisting** - Agent IP restrictions
- **RBAC** - Role-based access control
- **Audit Logging** - All actions logged
- **Input Validation** - FluentValidation
- **SQL Injection Prevention** - Parameterized queries (EF Core)
- **XSS Prevention** - Output encoding
- **CSRF Protection** - Anti-forgery tokens

## 7. Scalability Considerations

### 7.1 Horizontal Scaling

- **Backend API**: Multiple instances behind load balancer
- **Background Workers**: Multiple instances with distributed locking (Redis)
- **Database**: Read replicas for analytics queries
- **Cache**: Redis cluster for high availability
- **Message Queue**: RabbitMQ cluster

### 7.2 Performance Optimization

- **Caching Strategy**:
  - Redis for frequently accessed data
  - ETag for HTTP caching
  - Browser caching for static assets

- **Database Optimization**:
  - TimescaleDB for time-series data
  - Proper indexing strategy
  - Connection pooling
  - Query optimization

- **API Optimization**:
  - Response compression (gzip)
  - Async/await patterns
  - Pagination for large datasets
  - GraphQL for flexible queries (future)

## 8. Monitoring and Observability

### 8.1 Application Monitoring

- **Logging**: Serilog with structured logging
- **Metrics**: Prometheus metrics export
- **Tracing**: OpenTelemetry (future)
- **Health Checks**: `/health` endpoint

### 8.2 Infrastructure Monitoring

- **Grafana** - Visualization
- **Prometheus** - Metrics collection
- **ELK Stack** - Log aggregation (future)
- **PagerDuty** - Incident management (future)

## 9. Deployment Architecture

### 9.1 Development Environment

```yaml
# Docker Compose
services:
  - backend-api (port 5000)
  - frontend (port 3000)
  - postgres-timescaledb (port 5432)
  - redis (port 6379)
  - rabbitmq (port 5672, 15672)
```

### 9.2 Production Environment

```
Azure/AWS Cloud:
  - Azure App Service / AWS ECS for Backend
  - Azure Static Web Apps / S3+CloudFront for Frontend
  - Azure Database for PostgreSQL / RDS for Database
  - Azure Cache for Redis / ElastiCache
  - Azure Service Bus / Amazon MQ for RabbitMQ
  - Azure Application Gateway / ALB for Load Balancing
  - Azure Monitor / CloudWatch for Monitoring
```

## 10. Future Enhancements

- **Kubernetes** deployment support
- **Multi-region** deployment
- **GraphQL API** alongside REST
- **Distributed tracing** with Jaeger
- **Log aggregation** with ELK
- **Container monitoring** (Docker, Kubernetes)
- **Cloud provider** integrations (AWS, Azure, GCP)
- **Mobile app** for monitoring
- **Slack bot** for ChatOps
- **AI-powered** recommendations

---

**Document Version**: 2.0
**Last Updated**: 2025-11-06
**Author**: [Your Name]
