CREATE TABLE public.app_push_subscriptions (token_hash text PRIMARY KEY, token text NOT NULL CHECK(length(token) BETWEEN 20 AND 4096), platform text NOT NULL CHECK(platform IN ('ios','android')), lines text[] NOT NULL DEFAULT '{}', app_id text NOT NULL, updated_at timestamptz NOT NULL DEFAULT now(), CHECK(cardinality(lines)<=20));
GRANT ALL ON public.app_push_subscriptions TO service_role;
ALTER TABLE public.app_push_subscriptions ENABLE ROW LEVEL SECURITY;
CREATE INDEX app_push_lines_idx ON public.app_push_subscriptions USING gin(lines);
CREATE TABLE public.app_push_deliveries (id uuid PRIMARY KEY DEFAULT gen_random_uuid(), alert_id uuid NOT NULL REFERENCES public.alerts(id) ON DELETE CASCADE, token_hash text NOT NULL, state text NOT NULL DEFAULT 'pending' CHECK(state IN ('pending','claimed','sent','failed','unknown','skipped')), attempts integer NOT NULL DEFAULT 0, available_at timestamptz NOT NULL DEFAULT now(), locked_until timestamptz, sent_at timestamptz, provider_status integer, UNIQUE(alert_id,token_hash));
GRANT ALL ON public.app_push_deliveries TO service_role;
ALTER TABLE public.app_push_deliveries ENABLE ROW LEVEL SECURITY;
CREATE INDEX app_push_pending_idx ON public.app_push_deliveries(state,available_at);
CREATE INDEX app_push_alert_idx ON public.app_push_deliveries(alert_id);
CREATE FUNCTION public.queue_app_alert_push() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
IF NEW.feed='arroyo' AND NEW.activo AND (NEW.end_at IS NULL OR NEW.end_at>now()) THEN
 INSERT INTO public.app_push_deliveries(alert_id,token_hash,available_at)
 SELECT NEW.id,s.token_hash,greatest(now(),NEW.start_at) FROM public.app_push_subscriptions s
 WHERE cardinality(NEW.route_ids)=0 OR s.lines && NEW.route_ids
 ON CONFLICT(alert_id,token_hash) DO NOTHING;
END IF; RETURN NEW; END $$;
REVOKE ALL ON FUNCTION public.queue_app_alert_push() FROM PUBLIC,anon,authenticated;
CREATE TRIGGER queue_app_alert_push AFTER INSERT OR UPDATE ON public.alerts FOR EACH ROW EXECUTE FUNCTION public.queue_app_alert_push();
CREATE FUNCTION public.claim_app_push_batch() RETURNS TABLE(delivery_id uuid,alert_id uuid,token_hash text,token text,header text,description text,attempts integer) LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$ BEGIN
-- A killed or ambiguous transmission is not automatically retried: avoid duplicate notifications.
UPDATE public.app_push_deliveries SET state='unknown' WHERE state='claimed' AND locked_until<now();
UPDATE public.app_push_deliveries d SET state='skipped' WHERE state='pending' AND (NOT EXISTS(SELECT 1 FROM public.app_push_subscriptions s WHERE s.token_hash=d.token_hash) OR NOT EXISTS(SELECT 1 FROM public.alerts a WHERE a.id=d.alert_id AND a.activo AND a.feed='arroyo' AND (a.end_at IS NULL OR a.end_at>now()) AND EXISTS(SELECT 1 FROM public.app_push_subscriptions s WHERE s.token_hash=d.token_hash AND (cardinality(a.route_ids)=0 OR s.lines && a.route_ids))));
RETURN QUERY WITH batch AS (SELECT d.id FROM public.app_push_deliveries d JOIN public.alerts a ON a.id=d.alert_id WHERE d.state='pending' AND d.available_at<=now() AND a.start_at<=now() AND d.attempts<3 ORDER BY d.available_at,d.id LIMIT 20 FOR UPDATE OF d SKIP LOCKED), claimed AS (UPDATE public.app_push_deliveries d SET state='claimed',locked_until=now()+interval '5 minutes',attempts=d.attempts+1 FROM batch WHERE d.id=batch.id RETURNING d.*)
SELECT c.id,c.alert_id,c.token_hash,s.token,a.header,a.description,c.attempts FROM claimed c JOIN public.app_push_subscriptions s ON s.token_hash=c.token_hash JOIN public.alerts a ON a.id=c.alert_id;
END $$;
REVOKE ALL ON FUNCTION public.claim_app_push_batch() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_app_push_batch() TO service_role;