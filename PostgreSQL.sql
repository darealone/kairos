-- Extensions
CREATE EXTENSION IF NOT EXISTS "pgcrypto";

-- ============================================================================
-- ENUMS
-- ============================================================================
CREATE TYPE assumption_origin AS ENUM ('USER_EXPLICIT', 'AI_EXTRACTED');
CREATE TYPE assumption_status AS ENUM ('UNVERIFIED', 'VERIFIED', 'CHALLENGED', 'INVALIDATED');
CREATE TYPE commitment_type AS ENUM ('VENDOR_CONTRACT', 'INFRASTRUCTURE', 'TECH_STACK', 'TEAM_SKILL_SILO');
CREATE TYPE metric_class AS ENUM ('LEADING_SIGNPOST', 'LAGGING_OUTPUT');
CREATE TYPE trigger_operator AS ENUM ('LT', 'LTE', 'GT', 'GTE');
CREATE TYPE trigger_state AS ENUM ('NOMINAL', 'ARMED', 'FIRED', 'RESOLVED');
CREATE TYPE pathway_status AS ENUM ('ACTIVE', 'STANDBY', 'EXECUTING', 'RETIRED', 'BLOCKED_LOCK_IN');
CREATE TYPE dissent_disposition AS ENUM ('OPEN', 'ACKNOWLEDGED', 'ACTIONED', 'DEFERRED', 'DISMISSED');

-- ============================================================================
-- MODULE 1: WORKSPACE, SNAPSHOTS, OPERATING BASELINE & ASSUMPTION REGISTRY
-- ============================================================================
CREATE TABLE workspaces (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    name TEXT NOT NULL,
    currency_code CHAR(3) NOT NULL DEFAULT 'EUR',
    cash_reserves NUMERIC(14,2) NOT NULL CHECK (cash_reserves >= 0),
    cash_floor_minimum NUMERIC(14,2) NOT NULL DEFAULT 0,
    annual_operating_budget NUMERIC(14,2) NOT NULL CHECK (annual_operating_budget > 0),
    target_ebitda_margin NUMERIC(5,4) NOT NULL,
    planning_horizon_months INT NOT NULL DEFAULT 36 CHECK (planning_horizon_months BETWEEN 6 AND 120),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Versioned quarterly snapshots for quarter-over-quarter drift comparisons
CREATE TABLE workspace_snapshots (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    snapshot_label TEXT NOT NULL, -- e.g., '2026-Q4 Baseline'
    serialized_state JSONB NOT NULL,
    created_by UUID NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE revenue_engines (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    channel_share_pct NUMERIC(5,4) NOT NULL CHECK (channel_share_pct >= 0 AND channel_share_pct <= 1),
    monthly_top_funnel_volume NUMERIC(14,2) NOT NULL CHECK (monthly_top_funnel_volume >= 0),
    conversion_rate NUMERIC(7,6) NOT NULL CHECK (conversion_rate >= 0 AND conversion_rate <= 1),
    avg_acv NUMERIC(12,2) NOT NULL CHECK (avg_acv > 0),
    gross_margin_pct NUMERIC(5,4) NOT NULL CHECK (gross_margin_pct > 0 AND gross_margin_pct <= 1),
    fixed_monthly_overhead NUMERIC(12,2) NOT NULL CHECK (fixed_monthly_overhead >= 0),
    variable_cost_per_logo NUMERIC(12,2) NOT NULL DEFAULT 0 CHECK (variable_cost_per_logo >= 0),
    net_revenue_retention_pct NUMERIC(6,4) NOT NULL DEFAULT 1.0000,
    build_lead_time_months NUMERIC(5,2) NOT NULL CHECK (build_lead_time_months >= 0),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE strategic_bets (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    engine_id UUID REFERENCES revenue_engines(id) ON DELETE SET NULL,
    title TEXT NOT NULL,
    description TEXT NOT NULL,
    allocated_capital NUMERIC(14,2) NOT NULL DEFAULT 0,
    horizon_months INT NOT NULL CHECK (horizon_months > 0),
    expected_outcome_metric TEXT NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE assumptions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    linked_engine_id UUID REFERENCES revenue_engines(id) ON DELETE SET NULL,
    linked_bet_id UUID REFERENCES strategic_bets(id) ON DELETE SET NULL,
    statement TEXT NOT NULL,
    treated_as_constant_variable TEXT NOT NULL,
    origin assumption_origin NOT NULL DEFAULT 'USER_EXPLICIT',
    status assumption_status NOT NULL DEFAULT 'UNVERIFIED',
    fragility_score SMALLINT NOT NULL CHECK (fragility_score BETWEEN 1 AND 5),
    evidence_notes TEXT,
    verified_by UUID,
    verified_at TIMESTAMPTZ,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE assumption_cascades (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    source_assumption_id UUID NOT NULL REFERENCES assumptions(id) ON DELETE CASCADE,
    target_assumption_id UUID NOT NULL REFERENCES assumptions(id) ON DELETE CASCADE,
    mechanism_description TEXT NOT NULL,
    estimated_lag_months INT NOT NULL DEFAULT 3 CHECK (estimated_lag_months >= 0),
    CHECK (source_assumption_id <> target_assumption_id)
);

-- ============================================================================
-- MODULE 2: DETERMINISTIC TIPPING-POINT & LEAD-TIME CALCULATOR
-- ============================================================================
CREATE TABLE tipping_point_configs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    engine_id UUID NOT NULL UNIQUE REFERENCES revenue_engines(id) ON DELETE CASCADE,
    max_payback_months NUMERIC(5,2) NOT NULL CHECK (max_payback_months > 0),
    min_contribution_margin_pct NUMERIC(5,4) NOT NULL DEFAULT 0.1500,
    decay_model TEXT NOT NULL CHECK (decay_model IN ('EXPONENTIAL', 'LINEAR')),
    assumed_monthly_decay_rate NUMERIC(7,6) NOT NULL CHECK (assumed_monthly_decay_rate > 0 AND assumed_monthly_decay_rate < 1),
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE tipping_point_evaluations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    engine_id UUID NOT NULL REFERENCES revenue_engines(id) ON DELETE CASCADE,
    evaluated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
    baseline_monthly_logos NUMERIC(10,4) NOT NULL,
    atp_logo_floor NUMERIC(10,4) NOT NULL,
    atp_conversion_floor NUMERIC(7,6) NOT NULL,
    months_to_atp NUMERIC(8,2), -- NULL if already breached or non-decaying
    point_of_no_return_logos NUMERIC(10,4) NOT NULL,
    runway_buffer_months NUMERIC(8,2) NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('NOMINAL', 'LEAD_TIME_WARNING', 'PNR_BREACHED', 'ATP_BREACHED')),
    sensitivity_matrix JSONB NOT NULL
);

-- ============================================================================
-- MODULE 3: INTERACTIVE PATHWAYS METRO MAP (DAPP ENGINE)
-- ============================================================================
CREATE TABLE pathways (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    code TEXT NOT NULL, -- e.g., 'LINE_A', 'LINE_B'
    name TEXT NOT NULL,
    color_hex CHAR(7) NOT NULL,
    is_primary BOOLEAN NOT NULL DEFAULT FALSE,
    status pathway_status NOT NULL DEFAULT 'STANDBY',
    start_month INT NOT NULL DEFAULT 0,
    tipping_month INT, -- Month where this route hits its ATP without transfer
    estimated_monthly_opex NUMERIC(12,2) NOT NULL DEFAULT 0,
    estimated_revenue_multiplier NUMERIC(6,4) NOT NULL DEFAULT 1.0000,
    customer_trust_index NUMERIC(5,2) NOT NULL DEFAULT 50.00 CHECK (customer_trust_index BETWEEN 0 AND 100),
    UNIQUE (workspace_id, code)
);

CREATE TABLE transfer_stations (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    station_code TEXT NOT NULL, -- e.g., 'T1', 'T2'
    label TEXT NOT NULL,
    from_pathway_id UUID NOT NULL REFERENCES pathways(id) ON DELETE CASCADE,
    to_pathway_id UUID NOT NULL REFERENCES pathways(id) ON DELETE CASCADE,
    month_index INT NOT NULL CHECK (month_index >= 0),
    upfront_switch_cost NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (upfront_switch_cost >= 0),
    switch_lead_time_months NUMERIC(5,2) NOT NULL CHECK (switch_lead_time_months >= 0),
    activation_condition_summary TEXT NOT NULL,
    CHECK (from_pathway_id <> to_pathway_id),
    UNIQUE (workspace_id, station_code)
);

-- ============================================================================
-- MODULE 4: LOCK-IN & SWITCHING-COST AUDITOR
-- ============================================================================
CREATE TABLE commitments (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    commitment_type commitment_type NOT NULL,
    remaining_liability NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (remaining_liability >= 0),
    early_exit_penalty NUMERIC(14,2) NOT NULL DEFAULT 0 CHECK (early_exit_penalty >= 0),
    contract_end_date DATE,
    switching_lead_time_months NUMERIC(5,2) NOT NULL CHECK (switching_lead_time_months >= 0),
    dependent_revenue_pct NUMERIC(5,4) NOT NULL CHECK (dependent_revenue_pct >= 0 AND dependent_revenue_pct <= 1),
    computed_lock_in_score NUMERIC(5,2) NOT NULL DEFAULT 0 CHECK (computed_lock_in_score BETWEEN 0 AND 100),
    notes TEXT,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Direct link between Module 4 (Commitments) and Module 3 (Blocked Transfer Stations)
CREATE TABLE commitment_blocked_transfers (
    commitment_id UUID NOT NULL REFERENCES commitments(id) ON DELETE CASCADE,
    transfer_station_id UUID NOT NULL REFERENCES transfer_stations(id) ON DELETE CASCADE,
    blocking_reason TEXT NOT NULL,
    PRIMARY KEY (commitment_id, transfer_station_id)
);

CREATE TABLE option_reopening_actions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    commitment_id UUID NOT NULL REFERENCES commitments(id) ON DELETE CASCADE,
    action_title TEXT NOT NULL,
    owner_name TEXT NOT NULL,
    target_date DATE NOT NULL,
    estimated_cost NUMERIC(12,2) NOT NULL DEFAULT 0,
    is_completed BOOLEAN NOT NULL DEFAULT FALSE,
    completed_at TIMESTAMPTZ
);

-- ============================================================================
-- MODULE 5: SIGNPOST TELEMETRY & PRE-COMMITTED TRIGGER ENGINE
-- ============================================================================
CREATE TABLE signposts (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    engine_id UUID REFERENCES revenue_engines(id) ON DELETE SET NULL,
    code TEXT NOT NULL, -- e.g., 'SP_CLICK_YIELD'
    name TEXT NOT NULL,
    metric_class metric_class NOT NULL,
    unit TEXT NOT NULL, -- '%', 'EUR', 'RATIO', 'COUNT'
    cadence TEXT NOT NULL CHECK (cadence IN ('DAILY', 'WEEKLY', 'MONTHLY', 'QUARTERLY')),
    baseline_value NUMERIC(14,4) NOT NULL,
    webhook_key_hash TEXT, -- Optional scoped token hash for n8n/Make ingestion
    UNIQUE (workspace_id, code)
);

CREATE TABLE signpost_readings (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    signpost_id UUID NOT NULL REFERENCES signposts(id) ON DELETE CASCADE,
    recorded_at TIMESTAMPTZ NOT NULL,
    period_key TEXT NOT NULL, -- e.g., '2026-W48' or '2026-11'
    value NUMERIC(14,4) NOT NULL,
    source_system TEXT NOT NULL DEFAULT 'MANUAL', -- 'MANUAL', 'CSV', 'WEBHOOK_N8N', etc.
    raw_payload JSONB,
    UNIQUE (signpost_id, period_key)
);

CREATE INDEX idx_signpost_readings_lookup ON signpost_readings(signpost_id, recorded_at DESC);

CREATE TABLE trigger_rules (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    signpost_id UUID NOT NULL REFERENCES signposts(id) ON DELETE CASCADE,
    transfer_station_id UUID REFERENCES transfer_stations(id) ON DELETE SET NULL,
    rule_name TEXT NOT NULL,
    operator trigger_operator NOT NULL,
    fire_threshold NUMERIC(14,4) NOT NULL,
    consecutive_periods_required INT NOT NULL DEFAULT 2 CHECK (consecutive_periods_required >= 1),
    hysteresis_band_pct NUMERIC(5,4) NOT NULL DEFAULT 0.0500 CHECK (hysteresis_band_pct >= 0 AND hysteresis_band_pct < 0.5),
    precommitted_budget NUMERIC(14,2) NOT NULL DEFAULT 0,
    owner_name TEXT NOT NULL,
    current_state trigger_state NOT NULL DEFAULT 'NOMINAL',
    current_streak INT NOT NULL DEFAULT 0,
    checklist_template JSONB NOT NULL DEFAULT '[]'::jsonb,
    updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE trigger_events (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    trigger_rule_id UUID NOT NULL REFERENCES trigger_rules(id) ON DELETE CASCADE,
    previous_state trigger_state NOT NULL,
    new_state trigger_state NOT NULL,
    evaluated_value NUMERIC(14,4) NOT NULL,
    streak_count INT NOT NULL,
    unlocked_budget NUMERIC(14,2) NOT NULL DEFAULT 0,
    active_checklist JSONB,
    triggered_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- MODULE 6: DEEP-UNCERTAINTY STRESS TESTER & VALUE-SHIFT SIMULATOR
-- ============================================================================
CREATE TABLE uncertainty_scenarios (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    name TEXT NOT NULL,
    shock_factors JSONB NOT NULL, -- Array of ShockFactorConfig
    correlation_matrix JSONB NOT NULL, -- Symmetric positive-definite N x N matrix
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE simulation_runs (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    scenario_id UUID NOT NULL REFERENCES uncertainty_scenarios(id) ON DELETE CASCADE,
    rng_seed BIGINT NOT NULL, -- Guarantees bit-for-bit reproducible board audits
    trial_count INT NOT NULL CHECK (trial_count BETWEEN 100 AND 50000),
    horizon_months INT NOT NULL,
    pathway_results JSONB NOT NULL, -- Survival prob, p05/p50/p95 cash trough, CVaR5
    executed_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE value_weight_profiles (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    profile_name TEXT NOT NULL,
    weight_short_term_ebitda NUMERIC(5,4) NOT NULL,
    weight_five_year_survival NUMERIC(5,4) NOT NULL,
    weight_customer_trust NUMERIC(5,4) NOT NULL,
    weight_cash_preservation NUMERIC(5,4) NOT NULL,
    CHECK (
        ABS(
            (weight_short_term_ebitda + weight_five_year_survival + weight_customer_trust + weight_cash_preservation) - 1.0
        ) < 0.0001
    ),
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- ============================================================================
-- MODULE 7: ADVERSARIAL RED-TEAM CONSOLE & IMMUTABLE DISSENT LEDGER
-- ============================================================================
CREATE TABLE red_team_sessions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    snapshot_id UUID REFERENCES workspace_snapshots(id) ON DELETE SET NULL,
    model_identifier TEXT NOT NULL,
    prompt_hash CHAR(64) NOT NULL,
    raw_structured_output JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Append-only ledger: rows cannot be updated or deleted once inserted
CREATE TABLE dissent_ledger (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    author_name TEXT NOT NULL,
    author_role TEXT NOT NULL,
    linked_assumption_id UUID REFERENCES assumptions(id) ON DELETE SET NULL,
    linked_signpost_id UUID REFERENCES signposts(id) ON DELETE SET NULL,
    warning_summary TEXT NOT NULL,
    evidence_payload JSONB NOT NULL,
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Leadership responses are appended as separate records so original dissent is never altered
CREATE TABLE dissent_dispositions (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    dissent_id UUID NOT NULL REFERENCES dissent_ledger(id) ON DELETE CASCADE,
    disposition dissent_disposition NOT NULL,
    decision_maker TEXT NOT NULL,
    rationale TEXT NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Append-only governance log for human overrides and threshold changes
CREATE TABLE governance_audit_log (
    id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
    workspace_id UUID NOT NULL REFERENCES workspaces(id) ON DELETE CASCADE,
    actor_name TEXT NOT NULL,
    entity_type TEXT NOT NULL,
    entity_id UUID NOT NULL,
    action_type TEXT NOT NULL, -- 'THRESHOLD_OVERRIDE', 'PATHWAY_SWITCH', 'WEIGHT_CHANGE'
    before_state JSONB,
    after_state JSONB NOT NULL,
    rationale TEXT NOT NULL,
    recorded_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Enforce append-only immutability on dissent_ledger and governance_audit_log
CREATE OR REPLACE FUNCTION prevent_mutation() RETURNS TRIGGER AS $$
BEGIN
    RAISE EXCEPTION 'Table % is append-only. Updates and deletes are prohibited.', TG_TABLE_NAME;
END;
$$ LANGUAGE plpgsql;

CREATE TRIGGER trg_dissent_ledger_immutable
    BEFORE UPDATE OR DELETE ON dissent_ledger
    FOR EACH ROW EXECUTE FUNCTION prevent_mutation();

CREATE TRIGGER trg_governance_audit_immutable
    BEFORE UPDATE OR DELETE ON governance_audit_log
    FOR EACH ROW EXECUTE FUNCTION prevent_mutation();