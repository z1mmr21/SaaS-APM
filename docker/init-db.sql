-- Initialize TimescaleDB extension
CREATE EXTENSION IF NOT EXISTS timescaledb;

-- Create tables (will be managed by EF Core migrations)
-- This file is for initial TimescaleDB setup only

-- Enable TimescaleDB features
SELECT timescaledb_pre_install();

-- Note: Tables will be created by EF Core migrations
-- This script only ensures TimescaleDB extension is available

-- Performance tuning
ALTER SYSTEM SET shared_preload_libraries = 'timescaledb';
ALTER SYSTEM SET max_connections = 200;
ALTER SYSTEM SET shared_buffers = '256MB';
ALTER SYSTEM SET effective_cache_size = '1GB';
ALTER SYSTEM SET maintenance_work_mem = '64MB';
ALTER SYSTEM SET checkpoint_completion_target = 0.9;
ALTER SYSTEM SET wal_buffers = '16MB';
ALTER SYSTEM SET default_statistics_target = 100;
ALTER SYSTEM SET random_page_cost = 1.1;
ALTER SYSTEM SET effective_io_concurrency = 200;

-- Note: Restart required for some settings to take effect
-- But Docker will handle this automatically
