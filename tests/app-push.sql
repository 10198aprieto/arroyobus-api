BEGIN;
DO $$
DECLARE a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid(); n integer;
BEGIN
IF EXISTS(SELECT 1 FROM public.app_push_subscriptions) THEN RAISE EXCEPTION 'Run against an empty test subscription set only'; END IF;
INSERT INTO public.app_push_subscriptions(token_hash,token,platform,lines,app_id) VALUES ('test-blue',repeat('x',30),'android',ARRAY['Azul'],'test'),('test-red',repeat('y',30),'ios',ARRAY['Roja'],'test'),('test-none',repeat('z',30),'ios','{}','test');
INSERT INTO public.alerts(id,header,description,route_ids,activo,feed) VALUES(a,'TEST not public','Test',ARRAY['Azul'],true,'arroyo');
SELECT count(*) INTO n FROM public.app_push_deliveries WHERE alert_id=a; IF n<>1 THEN RAISE EXCEPTION 'Blue line targeted wrong recipients'; END IF;
UPDATE public.alerts SET description='Changed' WHERE id=a;
SELECT count(*) INTO n FROM public.app_push_deliveries WHERE alert_id=a; IF n<>1 THEN RAISE EXCEPTION 'Duplicate alert/token delivery'; END IF;
INSERT INTO public.alerts(id,header,description,route_ids,activo,feed) VALUES(b,'TEST not public','Test','{}',true,'arroyo');
SELECT count(*) INTO n FROM public.app_push_deliveries WHERE alert_id=b; IF n<>3 THEN RAISE EXCEPTION 'General alert did not reach all'; END IF;
INSERT INTO public.alerts(id,header,description,route_ids,activo,feed) VALUES(c,'TEST not public','Test','{}',true,'riobus');
SELECT count(*) INTO n FROM public.app_push_deliveries WHERE alert_id=c; IF n<>0 THEN RAISE EXCEPTION 'Private operator alert crossed feeds'; END IF;
UPDATE public.app_push_subscriptions SET lines=ARRAY['Verde'] WHERE token_hash='test-blue';
PERFORM * FROM public.claim_app_push_batch();
IF NOT EXISTS(SELECT 1 FROM public.app_push_deliveries WHERE alert_id=a AND state='skipped') THEN RAISE EXCEPTION 'Changed preferences not respected'; END IF;
IF NOT EXISTS(SELECT 1 FROM public.app_push_deliveries WHERE alert_id=b AND state='claimed') THEN RAISE EXCEPTION 'Claim did not process general alert'; END IF;
PERFORM * FROM public.claim_app_push_batch();
IF EXISTS(SELECT 1 FROM public.app_push_deliveries WHERE alert_id=b AND attempts>1) THEN RAISE EXCEPTION 'Claimed delivery was claimed again'; END IF;
IF has_table_privilege('anon','public.app_push_subscriptions','SELECT') OR has_table_privilege('authenticated','public.app_push_subscriptions','SELECT') THEN RAISE EXCEPTION 'Private tokens exposed'; END IF;
END $$;
ROLLBACK;
