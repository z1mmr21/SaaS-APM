# Windows Local Development Setup Guide

## Prerequisites Installation (Windows)

### 1. PostgreSQL 16 with TimescaleDB

#### Install PostgreSQL
```powershell
# Download PostgreSQL 16 installer from:
# https://www.postgresql.org/download/windows/

# Or using chocolatey:
choco install postgresql16

# Default settings:
# Port: 5432
# Username: postgres
# Password: (set during installation)
```

#### Install TimescaleDB Extension
```powershell
# Download TimescaleDB from:
# https://www.timescale.com/download

# Or add to PostgreSQL:
# 1. Download timescaledb.dll
# 2. Copy to PostgreSQL/lib folder
# 3. Edit postgresql.conf:
shared_preload_libraries = 'timescaledb'

# Restart PostgreSQL service
net stop postgresql-x64-16
net start postgresql-x64-16

# Create database and enable extension
psql -U postgres
CREATE DATABASE apm_db;
\c apm_db
CREATE EXTENSION IF NOT EXISTS timescaledb;
```

### 2. Redis

#### Install Redis on Windows
```powershell
# Using Memurai (Redis alternative for Windows)
# Download from: https://www.memurai.com/get-memurai

# Or using WSL2:
wsl --install
wsl
sudo apt update
sudo apt install redis-server
redis-server

# Or download Redis from:
# https://github.com/microsoftarchive/redis/releases
# Extract and run: redis-server.exe
```

#### Test Redis
```powershell
redis-cli
ping  # Should return PONG
exit
```

### 3. RabbitMQ (Optional - можно заменить на in-memory)

#### Install Erlang (required for RabbitMQ)
```powershell
# Download from: https://www.erlang.org/downloads
# Or using chocolatey:
choco install erlang
```

#### Install RabbitMQ
```powershell
# Download from: https://www.rabbitmq.com/download.html
# Or using chocolatey:
choco install rabbitmq

# Enable management plugin
cd "C:\Program Files\RabbitMQ Server\rabbitmq_server-3.x.x\sbin"
rabbitmq-plugins.bat enable rabbitmq_management

# Start service
net start RabbitMQ

# Access management UI: http://localhost:15672
# Username: guest
# Password: guest
```

### 4. .NET 9 SDK

```powershell
# Download from: https://dotnet.microsoft.com/download/dotnet/9.0
# Or using chocolatey:
choco install dotnet-9.0-sdk

# Verify installation
dotnet --version
```

### 5. Node.js 20+

```powershell
# Download from: https://nodejs.org/
# Or using chocolatey:
choco install nodejs

# Verify installation
node --version
npm --version
```

### 6. Visual Studio 2022

```powershell
# Download from: https://visualstudio.microsoft.com/
# Required workloads:
# - ASP.NET and web development
# - Desktop development with C++
```

## Configuration

### Backend appsettings.Development.json

```json
{
  "ConnectionStrings": {
    "DefaultConnection": "Host=localhost;Port=5432;Database=apm_db;Username=postgres;Password=your_password;Include Error Detail=true"
  },
  "Redis": {
    "Configuration": "localhost:6379",
    "InstanceName": "ApmBackend_"
  },
  "RabbitMQ": {
    "Host": "localhost",
    "Port": 5672,
    "Username": "guest",
    "Password": "guest",
    "VirtualHost": "/",
    "UseInMemory": false
  },
  "JWT": {
    "Secret": "your-super-secret-jwt-key-minimum-32-characters-long-change-this",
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
    "FromName": "APM Platform",
    "EnableSsl": true
  },
  "Telegram": {
    "BotToken": "",
    "DefaultChatId": ""
  },
  "Slack": {
    "WebhookUrl": ""
  },
  "Serilog": {
    "MinimumLevel": {
      "Default": "Information",
      "Override": {
        "Microsoft": "Warning",
        "Microsoft.EntityFrameworkCore": "Warning",
        "System": "Warning"
      }
    },
    "WriteTo": [
      {
        "Name": "Console"
      },
      {
        "Name": "File",
        "Args": {
          "path": "Logs/log-.txt",
          "rollingInterval": "Day",
          "retainedFileCountLimit": 7
        }
      }
    ]
  },
  "Cors": {
    "AllowedOrigins": ["http://localhost:3000", "http://localhost:5173"]
  }
}
```

### Frontend .env.local

```bash
VITE_API_URL=http://localhost:5000
VITE_WS_URL=http://localhost:5000
```

### Agent config.json

```json
{
  "agentId": "auto",
  "serverUrl": "http://localhost:5000/api",
  "collectionIntervalMs": 1000,
  "sendIntervalMs": 5000,
  "batchSize": 100,
  "enableSystemMetrics": true,
  "enableProcessMetrics": true,
  "enableGpuMetrics": false,
  "enableTemperature": false,
  "topProcessCount": 10,
  "compressionEnabled": false,
  "cacheEnabled": true,
  "logLevel": "Info"
}
```

## Running the Project

### 1. Start Required Services

```powershell
# PostgreSQL (usually runs as Windows Service)
net start postgresql-x64-16

# Redis
redis-server

# RabbitMQ (optional)
net start RabbitMQ
```

### 2. Setup Database

```powershell
cd apm-backend\ApmBackend.API

# Create migration
dotnet ef migrations add InitialCreate --output-dir ..\ApmBackend.Infrastructure\Data\Migrations

# Apply migration
dotnet ef database update

# Verify in pgAdmin or psql
psql -U postgres -d apm_db -c "\dt"
```

### 3. Run Backend

```powershell
cd apm-backend\ApmBackend.API
dotnet run

# Backend will start on:
# - http://localhost:5000
# - Swagger UI: http://localhost:5000/swagger
```

### 4. Run Frontend

```powershell
cd apm-frontend
npm install
npm run dev

# Frontend will start on:
# - http://localhost:5173 (or 3000)
```

### 5. Build and Run Agent

```powershell
cd apm-agent\ApmAgent

# Option 1: Visual Studio
# Open ApmAgent.sln
# Set to Release configuration
# Build (Ctrl+Shift+B)
# Run as Administrator

# Option 2: MSBuild
msbuild ApmAgent.sln /p:Configuration=Release
cd x64\Release
.\ApmAgent.exe
```

## Troubleshooting

### PostgreSQL Connection Issues

```powershell
# Check if PostgreSQL is running
Get-Service postgresql-x64-16

# Check connection
psql -U postgres -c "SELECT version();"

# Check pg_hba.conf for authentication settings
# Location: C:\Program Files\PostgreSQL\16\data\pg_hba.conf
# Add line: host all all 127.0.0.1/32 md5
```

### Redis Connection Issues

```powershell
# Test Redis
redis-cli ping

# Check if Redis is running
Get-Process redis-server
```

### Port Already in Use

```powershell
# Find process using port 5000
netstat -ano | findstr :5000

# Kill process
taskkill /PID <PID> /F
```

### Entity Framework Issues

```powershell
# Clear migrations
Remove-Item -Recurse apm-backend\ApmBackend.Infrastructure\Data\Migrations

# Drop database and recreate
psql -U postgres -c "DROP DATABASE IF EXISTS apm_db;"
psql -U postgres -c "CREATE DATABASE apm_db;"
psql -U postgres -d apm_db -c "CREATE EXTENSION IF NOT EXISTS timescaledb;"

# Recreate migrations
dotnet ef migrations add InitialCreate
dotnet ef database update
```

## Development Workflow

### Daily Development

```powershell
# Terminal 1: Backend
cd apm-backend\ApmBackend.API
dotnet watch run

# Terminal 2: Frontend
cd apm-frontend
npm run dev

# Terminal 3: Agent (when testing)
cd apm-agent\ApmAgent\x64\Release
.\ApmAgent.exe
```

### Useful Commands

```powershell
# Backend: Hot reload enabled by default with dotnet watch

# Frontend: Hot reload enabled by Vite

# Check logs
Get-Content apm-backend\ApmBackend.API\Logs\log-*.txt -Tail 50 -Wait

# View agent logs
Get-Content apm-agent\ApmAgent\config\agent.log -Tail 50 -Wait
```

## Performance Optimization

### PostgreSQL Tuning (postgresql.conf)

```ini
# Memory
shared_buffers = 256MB
effective_cache_size = 1GB
work_mem = 4MB
maintenance_work_mem = 64MB

# Connections
max_connections = 200

# TimescaleDB
timescaledb.max_background_workers = 8
```

### Redis Configuration

```ini
# redis.windows.conf
maxmemory 256mb
maxmemory-policy allkeys-lru
```

## Security Notes

### For Development
- ✅ Use localhost connections
- ✅ Keep default passwords for dev
- ✅ SSL/HTTPS not required locally

### For Production
- ❌ Change all default passwords
- ❌ Enable SSL certificates
- ❌ Use environment variables for secrets
- ❌ Enable firewall rules

## Next Steps

After setup is complete:
1. ✅ Verify all services are running
2. ✅ Apply database migrations
3. ✅ Start backend and check Swagger
4. ✅ Start frontend and check dashboard
5. ✅ Run agent and verify metrics appear
6. ✅ Continue with feature implementation

---

**Setup Time**: ~1-2 hours
**Last Updated**: 2025-11-06
