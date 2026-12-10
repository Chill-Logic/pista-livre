-- One last fill of "companyId" in the company-scoped tables (the boot used to
-- do it on every start, for 25 of them). From now on every create gets it from
-- the Prisma extension (infra/tenancy/company-scoped-create.ts).
-- Only when there is exactly ONE company: with more, a NULL row can't be
-- guessed and is left alone. Idempotent (only rows still NULL).
DO $$
DECLARE
  only_company TEXT;
  t TEXT;
BEGIN
  IF (SELECT count(*) FROM "companies") <> 1 THEN
    RETURN;
  END IF;
  SELECT "id" INTO only_company FROM "companies" LIMIT 1;
  FOREACH t IN ARRAY ARRAY[
    'campaign_links', 'plans', 'questionnaire_sessions', 'leads', 'proposal_templates', 'proposals',
    'users', 'customers', 'vehicles', 'rentals', 'contract_templates', 'contracts', 'contract_drafts',
    'payments', 'customer_debts', 'reimbursement_requests', 'transfers', 'documents',
    'inspection_requirements', 'inspections', 'maintenances', 'suppliers', 'oauth_clients',
    'ai_audit_logs', 'ai_usages', 'expenses', 'payment_cards', 'inspection_policy',
    'signature_requests', 'debts', 'statement_notes', 'statement_exports', 'partners',
    'partner_contracts', 'catalog_items', 'landing_pages', 'notifications', 'payment_links',
    'notes', 'maintenance_requests', 'support_tickets'
  ] LOOP
    EXECUTE format('UPDATE %I SET "companyId" = $1 WHERE "companyId" IS NULL', t) USING only_company;
  END LOOP;
END $$;
