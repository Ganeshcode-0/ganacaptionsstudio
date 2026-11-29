-- Gana Captions Studio - Row Level Security (RLS) Policies
-- IMPORTANT SECURITY NOTICE:
-- Supabase's privileged `service_role` key BYPASSES PostgreSQL RLS.
-- Every Node.js repository/service using a privileged DB pool or service_role MUST
-- independently enforce authenticated `user_id` ownership checks on every query/mutation.

ALTER TABLE profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE templates ENABLE ROW LEVEL SECURITY;
ALTER TABLE brand_kits ENABLE ROW LEVEL SECURITY;
ALTER TABLE projects ENABLE ROW LEVEL SECURITY;
ALTER TABLE media_assets ENABLE ROW LEVEL SECURITY;
ALTER TABLE captions ENABLE ROW LEVEL SECURITY;
ALTER TABLE project_versions ENABLE ROW LEVEL SECURITY;
ALTER TABLE ai_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE export_jobs ENABLE ROW LEVEL SECURITY;
ALTER TABLE notifications ENABLE ROW LEVEL SECURITY;
ALTER TABLE subscription_plans ENABLE ROW LEVEL SECURITY;
ALTER TABLE customer_subscriptions ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_orders ENABLE ROW LEVEL SECURITY;
ALTER TABLE payment_transactions ENABLE ROW LEVEL SECURITY;
ALTER TABLE refund_records ENABLE ROW LEVEL SECURITY;
ALTER TABLE webhook_event_inbox ENABLE ROW LEVEL SECURITY;
ALTER TABLE usage_ledger ENABLE ROW LEVEL SECURITY;
ALTER TABLE monthly_usage_counters ENABLE ROW LEVEL SECURITY;
ALTER TABLE audit_logs ENABLE ROW LEVEL SECURITY;

-- Profiles: own record only (INSERT, SELECT, UPDATE)
CREATE POLICY profiles_insert_own ON profiles FOR INSERT WITH CHECK (auth.uid() = id);
CREATE POLICY profiles_select_own ON profiles FOR SELECT USING (auth.uid() = id);
CREATE POLICY profiles_update_own ON profiles FOR UPDATE USING (auth.uid() = id) WITH CHECK (auth.uid() = id);

-- Catalog tables: read-only active items
CREATE POLICY templates_select_active ON templates FOR SELECT USING (is_active = TRUE);
CREATE POLICY plans_select_active ON subscription_plans FOR SELECT USING (is_active = TRUE);

-- User-owned project workspace tables
CREATE POLICY brand_kits_owner_all ON brand_kits FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY projects_owner_all ON projects FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY media_assets_owner_all ON media_assets FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY captions_owner_all ON captions FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);
CREATE POLICY project_versions_owner_all ON project_versions FOR ALL USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Jobs: user can read/create own jobs, but worker lease/completion updates happen server-side only
CREATE POLICY ai_jobs_select_own ON ai_jobs FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY export_jobs_select_own ON export_jobs FOR SELECT USING (auth.uid() = user_id);

-- Notifications: user can read/mark read own notifications
CREATE POLICY notifications_select_own ON notifications FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY notifications_update_own ON notifications FOR UPDATE USING (auth.uid() = user_id) WITH CHECK (auth.uid() = user_id);

-- Billing & Usage: read-only for owner; mutations exclusively via server backend / service role
CREATE POLICY customer_subs_select_own ON customer_subscriptions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY payment_orders_select_own ON payment_orders FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY payment_tx_select_own ON payment_transactions FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY refund_records_select_own ON refund_records FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY usage_ledger_select_own ON usage_ledger FOR SELECT USING (auth.uid() = user_id);
CREATE POLICY monthly_usage_select_own ON monthly_usage_counters FOR SELECT USING (auth.uid() = user_id);

-- Internal security/audit tables: zero direct client access
CREATE POLICY webhook_inbox_deny_client ON webhook_event_inbox FOR ALL USING (FALSE) WITH CHECK (FALSE);
CREATE POLICY audit_logs_deny_client ON audit_logs FOR ALL USING (FALSE) WITH CHECK (FALSE);
