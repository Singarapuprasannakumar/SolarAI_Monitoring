-- IMPECCABLE: Supabase PostgreSQL Schema for 10-Second Synthetic Solar Telemetry
-- Run this in Supabase Dashboard -> SQL Editor -> New Query.

-- 1. Virtual solar panels
CREATE TABLE IF NOT EXISTS public.panels (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  panel_code VARCHAR(50) NOT NULL UNIQUE,
  rated_power_w NUMERIC(10,2) NOT NULL CHECK (rated_power_w > 0),
  efficiency_factor NUMERIC(5,4) NOT NULL DEFAULT 0.62 CHECK (efficiency_factor > 0 AND efficiency_factor <= 1),
  thermal_offset_c NUMERIC(6,2) NOT NULL DEFAULT 0,
  is_active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- 2. Synthetic telemetry records
CREATE TABLE IF NOT EXISTS public.telemetry_readings (
  id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  panel_id UUID NOT NULL REFERENCES public.panels(id) ON DELETE RESTRICT,
  recorded_at TIMESTAMPTZ NOT NULL,
  voltage DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (voltage >= 0),
  current DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (current >= 0),
  power DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (power >= 0),
  irradiance DOUBLE PRECISION NOT NULL DEFAULT 0 CHECK (irradiance >= 0),
  panel_temperature DOUBLE PRECISION NOT NULL,
  ambient_temperature DOUBLE PRECISION NOT NULL,
  humidity DOUBLE PRECISION NOT NULL CHECK (humidity >= 0 AND humidity <= 100),
  wind_speed DOUBLE PRECISION NOT NULL CHECK (wind_speed >= 0),
  is_simulated BOOLEAN NOT NULL DEFAULT TRUE CHECK (is_simulated = TRUE),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT unique_panel_reading_time UNIQUE (panel_id, recorded_at)
);

-- 3. Indexes for efficient latest-reading and bounded history queries
CREATE INDEX IF NOT EXISTS idx_telemetry_panel_time
  ON public.telemetry_readings (panel_id, recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_telemetry_recorded_at
  ON public.telemetry_readings (recorded_at DESC);

CREATE INDEX IF NOT EXISTS idx_panels_active
  ON public.panels (is_active);

-- 4. Enable Row Level Security (backend uses service-role credentials; no public write policies)
ALTER TABLE public.panels ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.telemetry_readings ENABLE ROW LEVEL SECURITY;
