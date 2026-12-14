-- Tests d'intégration SQL du Prompt 4 : abonnement « AFLEC Suivi » (machine à états, facturation récurrente,
-- période et échéance à l'heure de Madagascar, suspension et reprise, résiliation, rapports, RLS).
--
-- Tout s'exécute dans UN bloc qui se termine par une exception : la transaction est annulée, aucune donnée
-- ne reste en base. Le résultat se lit dans le message d'erreur final : « TESTS_OK: n assertions » ou « FAIL: ... ».
-- Le temps est simulé en passant `p_now` à subscription_billing_run et apply_subscription_payment.
-- Lancement : node scripts/db-tests.mjs

do $test$
declare
  n int := 0;
  today date := public.sub_today(now());
  now0 timestamptz := now();
  r jsonb;
  cnt int;
  v_text text;
  v_status text;
  v_date date;
  v_date2 date;
  v_ts timestamptz;
  v_num int;
  price bigint;
  key1 text := 'sub-key-1-' || gen_random_uuid()::text;
  key2 text := 'sub-key-2-' || gen_random_uuid()::text;
  key3 text := 'sub-key-3-' || gen_random_uuid()::text;
  key4 text := 'sub-key-4-' || gen_random_uuid()::text;
  key5 text := 'sub-key-5-' || gen_random_uuid()::text;
  key6 text := 'sub-key-6-' || gen_random_uuid()::text;
  key7 text := 'sub-key-7-' || gen_random_uuid()::text;
  s1 uuid; s2 uuid; s3 uuid; s4 uuid; s5 uuid; s6 uuid; s7 uuid;
  inv1 uuid; inv2 uuid; inv3 uuid; inv4 uuid; inv5 uuid; inv6 uuid; inv7 uuid;
  c1 uuid; c2 uuid;
  pay uuid;
  rep uuid;
  plan_q uuid;
  user_a uuid := gen_random_uuid();
  user_b uuid := gen_random_uuid();
  end1 date;
  mc jsonb := '{"name":"Abo A","email":"abo-a@example.test"}'::jsonb;
begin
  select price_mga * 100 into price from public.plans where code = 'suivi-mensuel';
  n := n + 1; if price is distinct from 15000000 then raise exception 'FAIL 0a: formule de départ absente ou prix % (150 000 Ar attendus)', price using errcode = 'XX001'; end if;
  select count(*) into cnt from public.site_settings where key in ('subscriptionEnabled', 'subscriptionTrialDays');
  n := n + 1; if cnt <> 2 then raise exception 'FAIL 0b: réglages de souscription absents' using errcode = 'XX001'; end if;

  -- ---------------------------------------------------------------------------------------------------
  -- 1. Souscription : idempotente, prix recalculé par la base, première facture sous 7 jours
  -- ---------------------------------------------------------------------------------------------------
  r := public.subscribe(mc, 'suivi-mensuel', 'fr', key1, 'tok-' || key1, 'test', 'Abo A', 'iphash', price, 0);
  s1 := (r ->> 'subscription_id')::uuid; inv1 := (r ->> 'invoice_id')::uuid;
  n := n + 1; if (r ->> 'created')::boolean is not true then raise exception 'FAIL 1a: souscription non créée' using errcode = 'XX001'; end if;
  n := n + 1; if (r ->> 'number') !~ '^ABO-[0-9]{4}-[0-9]{4}$' then raise exception 'FAIL 1b: numéro % mal formé', r ->> 'number' using errcode = 'XX001'; end if;
  select status, current_period_start into v_status, v_date from public.subscriptions where id = s1;
  n := n + 1; if v_status <> 'en_attente' or v_date is not null then raise exception 'FAIL 1c: état initial % (période %)', v_status, v_date using errcode = 'XX001'; end if;
  select client_id into c1 from public.subscriptions where id = s1;
  select total_cents, due_date, period_start, status, kind into v_num, v_date, v_date2, v_status, v_text from public.invoices where id = inv1;
  n := n + 1; if v_num <> 15000000 or v_status <> 'emise' or v_text <> 'abonnement' then raise exception 'FAIL 1d: première facture % % %', v_num, v_status, v_text using errcode = 'XX001'; end if;
  n := n + 1; if v_date <> today + 7 or v_date2 <> today then raise exception 'FAIL 1e: échéance % / début % (J+7 attendu)', v_date, v_date2 using errcode = 'XX001'; end if;

  r := public.subscribe(mc, 'suivi-mensuel', 'fr', key1, 'tok-' || key1, 'test', 'Abo A', 'iphash', price, 0);
  n := n + 1; if (r ->> 'created')::boolean or (r ->> 'subscription_id')::uuid <> s1 or (r ->> 'invoice_id')::uuid <> inv1 then
    raise exception 'FAIL 1f: la même clé crée un second abonnement' using errcode = 'XX001'; end if;
  select count(*) into cnt from public.invoices where subscription_id = s1;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 1g: % factures après rejeu', cnt using errcode = 'XX001'; end if;

  begin
    perform public.subscribe(mc, 'suivi-mensuel', 'fr', key2, 'tok-' || key2, 'test', 'Abo A', 'iphash', price, 0);
    raise exception 'FAIL 1h: second abonnement en cours accepté pour la même formule' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin
    perform public.subscribe('{"name":"Abo X","email":"abo-x@example.test"}'::jsonb, 'suivi-mensuel', 'fr', key2, 'tok-' || key2, 'test', 'X', 'iphash', price + 1, 0);
    raise exception 'FAIL 1i: prix périmé accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin
    perform public.subscribe('{"name":"Abo X","email":"abo-x@example.test"}'::jsonb, 'inconnue', 'fr', key2, 'tok-' || key2, 'test', 'X', 'iphash', null, 0);
    raise exception 'FAIL 1j: formule inconnue acceptée' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin
    perform public.subscribe('{"name":"Abo X","email":"abo-x@example.test"}'::jsonb, 'suivi-mensuel', 'fr', 'court', 'tok', 'test', 'X', 'iphash', null, 0);
    raise exception 'FAIL 1k: clé d''idempotence trop courte acceptée';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin
    perform public.subscribe('{"name":"Abo X","email":"abo-x@example.test"}'::jsonb, 'suivi-mensuel', 'fr', key2, 'tok-' || key2, 'test', 'X', 'iphash', null, 99);
    raise exception 'FAIL 1l: essai de 99 jours accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;

  -- ---------------------------------------------------------------------------------------------------
  -- 2. Premier paiement : l'abonnement devient actif, la période court un mois, le rapport est planifié à 5 jours
  -- ---------------------------------------------------------------------------------------------------
  pay := public.declare_payment(inv1, 'manual_mobile_money', 'ABO-PAY-0001', 'mvola', 15000000, null, 'iphash', 'client');
  perform public.confirm_payment(pay, null, 'admin@test');
  select status, current_period_start, current_period_end, billing_anchor, period_no into v_status, v_date, end1, v_date2, v_num from public.subscriptions where id = s1;
  n := n + 1; if v_status <> 'active' then raise exception 'FAIL 2a: statut % après paiement', v_status using errcode = 'XX001'; end if;
  n := n + 1; if v_date <> today or end1 <> (today + interval '1 month')::date or v_date2 <> today or v_num <> 0 then
    raise exception 'FAIL 2b: période % -> % ancre % n° %', v_date, end1, v_date2, v_num using errcode = 'XX001'; end if;
  select status into v_status from public.invoices where id = inv1;
  n := n + 1; if v_status <> 'payee' then raise exception 'FAIL 2c: facture %', v_status using errcode = 'XX001'; end if;
  select id, due_at into rep, v_ts from public.subscription_reports where subscription_id = s1;
  n := n + 1; if rep is null then raise exception 'FAIL 2d: aucun rapport planifié' using errcode = 'XX001'; end if;
  n := n + 1; if v_ts < now0 + interval '4 days 23 hours' or v_ts > now() + interval '5 days 1 hour' then
    raise exception 'FAIL 2e: échéance du rapport % (5 jours attendus)', v_ts using errcode = 'XX001'; end if;
  -- rejeu de la confirmation : aucun effet (pas de second rapport, pas de seconde période)
  perform public.confirm_payment(pay, null, 'admin@test');
  select count(*) into cnt from public.subscription_reports where subscription_id = s1;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 2f: % rapports après rejeu', cnt using errcode = 'XX001'; end if;
  select audit_count into cnt from (select count(*) audit_count from public.audit_log where entity = 'subscriptions' and entity_id = s1) q;
  n := n + 1; if cnt < 2 then raise exception 'FAIL 2g: transitions non journalisées (%)', cnt using errcode = 'XX001'; end if;

  -- ---------------------------------------------------------------------------------------------------
  -- 3. Facturation récurrente : J-7, idempotente
  -- ---------------------------------------------------------------------------------------------------
  r := public.subscription_billing_run(public.sub_midnight(end1 - 8) + interval '10 hours', 'test', s1);
  n := n + 1; if jsonb_array_length(r -> 'issued') <> 0 then raise exception 'FAIL 3a: facture émise à J-8' using errcode = 'XX001'; end if;
  r := public.subscription_billing_run(public.sub_midnight(end1 - 7) + interval '10 hours', 'test', s1);
  n := n + 1; if jsonb_array_length(r -> 'issued') <> 1 then raise exception 'FAIL 3b: % factures émises à J-7', jsonb_array_length(r -> 'issued') using errcode = 'XX001'; end if;
  inv2 := (r -> 'issued' -> 0 ->> 'invoice_id')::uuid;
  r := public.subscription_billing_run(public.sub_midnight(end1 - 7) + interval '10 hours', 'test', s1);
  n := n + 1; if jsonb_array_length(r -> 'issued') <> 0 then raise exception 'FAIL 3c: 2e passage : facture en double' using errcode = 'XX001'; end if;
  r := public.subscription_billing_run(public.sub_midnight(end1 - 3) + interval '10 hours', 'test', s1);
  n := n + 1; if jsonb_array_length(r -> 'issued') <> 0 then raise exception 'FAIL 3d: facture émise de nouveau à J-3' using errcode = 'XX001'; end if;
  select count(*) into cnt from public.invoices where subscription_id = s1 and kind = 'abonnement' and status <> 'annulee';
  n := n + 1; if cnt <> 2 then raise exception 'FAIL 3e: % factures en vigueur', cnt using errcode = 'XX001'; end if;
  select period_start, due_date, total_cents, status into v_date, v_date2, v_num, v_status from public.invoices where id = inv2;
  n := n + 1; if v_date <> end1 or v_date2 <> end1 or v_num <> 15000000 or v_status <> 'emise' then
    raise exception 'FAIL 3f: facture de renouvellement % % % %', v_date, v_date2, v_num, v_status using errcode = 'XX001'; end if;
  -- une seconde facture sur la même période est refusée par la base
  begin
    insert into public.invoices (client_id, subscription_id, kind, status, currency, total_cents, period_start)
    values (c1, s1, 'abonnement', 'emise', 'MGA', 1, end1);
    raise exception 'FAIL 3g: deux factures en vigueur pour la même période' using errcode = 'XX001';
  exception when unique_violation then n := n + 1; end;

  -- ---------------------------------------------------------------------------------------------------
  -- 4. Retard : « impayée » à J+7, « suspendue » à J+15, rapports gelés, reprise automatique au paiement
  -- ---------------------------------------------------------------------------------------------------
  r := public.subscription_billing_run(public.sub_midnight(end1 + 6) + interval '10 hours', 'test', s1);
  select status into v_status from public.subscriptions where id = s1;
  n := n + 1; if v_status <> 'active' then raise exception 'FAIL 4a: % à J+6', v_status using errcode = 'XX001'; end if;
  r := public.subscription_billing_run(public.sub_midnight(end1 + 7) + interval '10 hours', 'test', s1);
  select status into v_status from public.subscriptions where id = s1;
  n := n + 1; if v_status <> 'impayee' then raise exception 'FAIL 4b: % à J+7', v_status using errcode = 'XX001'; end if;
  n := n + 1; if r -> 'changes' -> 0 ->> 'reason' <> 'overdue_7' or (r -> 'changes' -> 0 ->> 'invoice_id')::uuid <> inv2 then
    raise exception 'FAIL 4c: changement non rapporté %', r -> 'changes' using errcode = 'XX001'; end if;
  r := public.subscription_billing_run(public.sub_midnight(end1 + 7) + interval '11 hours', 'test', s1);
  n := n + 1; if jsonb_array_length(r -> 'changes') <> 0 then raise exception 'FAIL 4d: 2e passage : transition rejouée' using errcode = 'XX001'; end if;
  r := public.subscription_billing_run(public.sub_midnight(end1 + 14) + interval '10 hours', 'test', s1);
  select status into v_status from public.subscriptions where id = s1;
  n := n + 1; if v_status <> 'impayee' then raise exception 'FAIL 4e: % à J+14', v_status using errcode = 'XX001'; end if;
  r := public.subscription_billing_run(public.sub_midnight(end1 + 15) + interval '10 hours', 'test', s1);
  select status into v_status from public.subscriptions where id = s1;
  n := n + 1; if v_status <> 'suspendue' then raise exception 'FAIL 4f: % à J+15', v_status using errcode = 'XX001'; end if;
  r := public.subscription_billing_run(public.sub_midnight(end1 + 30) + interval '10 hours', 'test', s1);
  select count(*) into cnt from public.invoices where subscription_id = s1 and kind = 'abonnement' and status = 'emise';
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 4g: % factures ouvertes pendant la suspension (1 attendue)', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.subscription_reports where subscription_id = s1;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 4h: un rapport créé sans paiement' using errcode = 'XX001'; end if;

  -- reprise : paiement tardif (J+40) ; le cycle est ré-ancré au jour du paiement, jamais dans le passé
  update public.invoices set status = 'payee', paid_at = public.sub_midnight(end1 + 40) where id = inv2;
  perform public.apply_subscription_payment(inv2, 'test', public.sub_midnight(end1 + 40) + interval '9 hours');
  select status, billing_anchor, period_no, current_period_start, current_period_end into v_status, v_date, v_num, v_date2, end1
    from public.subscriptions where id = s1;
  n := n + 1; if v_status <> 'active' then raise exception 'FAIL 4i: pas de reprise (%)', v_status using errcode = 'XX001'; end if;
  n := n + 1; if v_num <> 0 or v_date <> v_date2 then raise exception 'FAIL 4j: ancre % début % n° %', v_date, v_date2, v_num using errcode = 'XX001'; end if;
  n := n + 1; if end1 <> public.sub_add_months(v_date2, 1) then raise exception 'FAIL 4k: fin % pour un début %', end1, v_date2 using errcode = 'XX001'; end if;
  select count(*) into cnt from public.subscription_reports where subscription_id = s1;
  n := n + 1; if cnt <> 2 then raise exception 'FAIL 4l: % rapports après reprise', cnt using errcode = 'XX001'; end if;
  select due_at into v_ts from public.subscription_reports where subscription_id = s1 and period = v_date2;
  n := n + 1; if v_ts <> public.sub_midnight(v_date2) + interval '9 hours' + interval '5 days' then
    raise exception 'FAIL 4m: échéance du rapport de reprise % (5 jours après le paiement attendus)', v_ts using errcode = 'XX001'; end if;

  -- ---------------------------------------------------------------------------------------------------
  -- 5. Paiement d'avance : renouvellement enchaîné, sans trou ni recouvrement
  -- ---------------------------------------------------------------------------------------------------
  r := public.subscribe('{"name":"Abo B","email":"abo-b@example.test"}'::jsonb, 'suivi-mensuel', 'fr', key3, 'tok-' || key3, 'test', 'Abo B', 'iphash', price, 0);
  s2 := (r ->> 'subscription_id')::uuid; inv3 := (r ->> 'invoice_id')::uuid;
  select client_id into c2 from public.subscriptions where id = s2;
  pay := public.declare_payment(inv3, 'manual_mobile_money', 'ABO-PAY-0002', 'orange_money', 15000000, null, 'iphash', 'client');
  perform public.confirm_payment(pay, null, 'admin@test');
  select current_period_end into end1 from public.subscriptions where id = s2;
  r := public.subscription_billing_run(public.sub_midnight(end1 - 5) + interval '10 hours', 'test', s2);
  inv4 := (select id from public.invoices where subscription_id = s2 and period_start = end1 and status = 'emise');
  n := n + 1; if inv4 is null then raise exception 'FAIL 5a: facture de renouvellement absente' using errcode = 'XX001'; end if;
  pay := public.declare_payment(inv4, 'manual_mobile_money', 'ABO-PAY-0003', 'mvola', 15000000, null, 'iphash', 'client');
  perform public.confirm_payment(pay, null, 'admin@test');  -- réglée aujourd'hui, donc bien avant le début de la période
  select status, period_no, current_period_start, current_period_end into v_status, v_num, v_date, v_date2 from public.subscriptions where id = s2;
  n := n + 1; if v_status <> 'active' or v_num <> 1 then raise exception 'FAIL 5b: % n° %', v_status, v_num using errcode = 'XX001'; end if;
  n := n + 1; if v_date <> end1 or v_date2 <> public.sub_add_months(today, 2) then
    raise exception 'FAIL 5c: période % -> % (début attendu %)', v_date, v_date2, end1 using errcode = 'XX001'; end if;
  select count(*) into cnt from public.subscription_reports where subscription_id = s2;
  n := n + 1; if cnt <> 2 then raise exception 'FAIL 5d: % rapports (un par période attendu)', cnt using errcode = 'XX001'; end if;
  -- la facture suivante n'est pas émise tout de suite
  r := public.subscription_billing_run(public.sub_midnight(end1 - 5) + interval '12 hours', 'test', s2);
  select count(*) into cnt from public.invoices where subscription_id = s2 and status = 'emise';
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 5e: facture trop tôt après un paiement d''avance'; end if;

  -- ---------------------------------------------------------------------------------------------------
  -- 6. Fin de mois : l'ancre du 31 janvier ne dérive pas (28 février puis 31 mars)
  -- ---------------------------------------------------------------------------------------------------
  r := public.subscribe('{"name":"Abo C","email":"abo-c@example.test"}'::jsonb, 'suivi-mensuel', 'fr', key4, 'tok-' || key4, 'test', 'Abo C', 'iphash', price, 0);
  s3 := (r ->> 'subscription_id')::uuid; inv5 := (r ->> 'invoice_id')::uuid;
  update public.invoices set period_start = '2027-01-31', period_end = '2027-02-28' where id = inv5;
  update public.invoices set status = 'payee', paid_at = now() where id = inv5;
  perform public.apply_subscription_payment(inv5, 'test', '2027-01-31 10:00+03');
  select current_period_start, current_period_end into v_date, v_date2 from public.subscriptions where id = s3;
  n := n + 1; if v_date <> '2027-01-31' or v_date2 <> '2027-02-28' then raise exception 'FAIL 6a: % -> %', v_date, v_date2 using errcode = 'XX001'; end if;
  r := public.subscription_billing_run('2027-02-21 09:00+03', 'test', s3);
  inv6 := (select id from public.invoices where subscription_id = s3 and period_start = '2027-02-28' and status = 'emise');
  n := n + 1; if inv6 is null then raise exception 'FAIL 6b: facture du 28 février non émise à J-7' using errcode = 'XX001'; end if;
  select period_end into v_date from public.invoices where id = inv6;
  n := n + 1; if v_date <> '2027-03-31' then raise exception 'FAIL 6c: fin de la facture % (31 mars attendu, sans dérive)', v_date using errcode = 'XX001'; end if;
  update public.invoices set status = 'payee', paid_at = now() where id = inv6;
  perform public.apply_subscription_payment(inv6, 'test', '2027-02-25 10:00+03');
  select current_period_start, current_period_end, period_no into v_date, v_date2, v_num from public.subscriptions where id = s3;
  n := n + 1; if v_date <> '2027-02-28' or v_date2 <> '2027-03-31' or v_num <> 1 then raise exception 'FAIL 6d: % -> % n° %', v_date, v_date2, v_num using errcode = 'XX001'; end if;
  -- minuit à Madagascar : 21 h UTC la veille
  n := n + 1; if public.sub_today('2027-02-27 21:00+00') <> '2027-02-28' or public.sub_today('2027-02-27 20:59+00') <> '2027-02-27' then
    raise exception 'FAIL 6e: fuseau Indian/Antananarivo' using errcode = 'XX001'; end if;

  -- ---------------------------------------------------------------------------------------------------
  -- 7. Résiliation : effective en fin de période, sans pénalité ; immédiate si rien n'est payé
  -- ---------------------------------------------------------------------------------------------------
  -- s2 est actif, payé d'avance sur deux périodes, sans facture ouverte
  select current_period_end into end1 from public.subscriptions where id = s2;
  r := public.request_subscription_cancel(s2, 'client', now());
  n := n + 1; if (r ->> 'immediate')::boolean or (r ->> 'effective_on')::date <> end1 then raise exception 'FAIL 7a: % ', r using errcode = 'XX001'; end if;
  select status, cancel_at_period_end into v_status, v_text from public.subscriptions where id = s2;
  n := n + 1; if v_status <> 'active' or v_text::boolean is not true then raise exception 'FAIL 7b: résiliation non différée (% %)', v_status, v_text using errcode = 'XX001'; end if;
  r := public.request_subscription_cancel(s2, 'client', now());
  n := n + 1; if (r ->> 'already')::boolean is not true then raise exception 'FAIL 7c: seconde demande non idempotente' using errcode = 'XX001'; end if;
  r := public.subscription_billing_run(public.sub_midnight(end1 - 6) + interval '10 hours', 'test', s2);
  select count(*) into cnt from public.invoices where subscription_id = s2 and status = 'emise';
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 7d: facture émise malgré la résiliation demandée' using errcode = 'XX001'; end if;
  r := public.subscription_billing_run(public.sub_midnight(end1 - 1) + interval '10 hours', 'test', s2);
  select status into v_status from public.subscriptions where id = s2;
  n := n + 1; if v_status <> 'active' then raise exception 'FAIL 7e: résilié avant la fin de la période (%)', v_status using errcode = 'XX001'; end if;
  r := public.subscription_billing_run(public.sub_midnight(end1) + interval '10 hours', 'test', s2);
  select status into v_status from public.subscriptions where id = s2;
  n := n + 1; if v_status <> 'resiliee' then raise exception 'FAIL 7f: pas résilié à la fin (%)', v_status using errcode = 'XX001'; end if;
  n := n + 1; if r -> 'changes' -> 0 ->> 'reason' <> 'period_ended_cancelled' then raise exception 'FAIL 7g: %', r -> 'changes' using errcode = 'XX001'; end if;
  r := public.subscription_billing_run(public.sub_midnight(end1 + 20) + interval '10 hours', 'test', s2);
  n := n + 1; if jsonb_array_length(r -> 'changes') <> 0 or jsonb_array_length(r -> 'issued') <> 0 then
    raise exception 'FAIL 7h: activité après résiliation (%)', r using errcode = 'XX001'; end if;
  -- aucune reprise possible après résiliation ; un paiement tardif n'accorde rien
  begin
    update public.subscriptions set status = 'active' where id = s2;
    raise exception 'FAIL 7i: abonnement résilié réactivé' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  -- l'abonné peut se réabonner (la formule n'est plus « en cours »)
  r := public.subscribe('{"name":"Abo B","email":"abo-b@example.test"}'::jsonb, 'suivi-mensuel', 'fr', key5, 'tok-' || key5, 'test', 'Abo B', 'iphash', price, 0);
  s4 := (r ->> 'subscription_id')::uuid; inv7 := (r ->> 'invoice_id')::uuid;
  n := n + 1; if s4 = s2 then raise exception 'FAIL 7j: ré-abonnement impossible' using errcode = 'XX001'; end if;
  -- jamais payé : résiliation immédiate et facture annulée
  r := public.request_subscription_cancel(s4, 'client', now());
  select status into v_status from public.subscriptions where id = s4;
  n := n + 1; if v_status <> 'resiliee' or (r ->> 'immediate')::boolean is not true then raise exception 'FAIL 7k: %', r using errcode = 'XX001'; end if;
  select status into v_status from public.invoices where id = inv7;
  n := n + 1; if v_status <> 'annulee' then raise exception 'FAIL 7l: facture % après résiliation', v_status using errcode = 'XX001'; end if;
  -- réactivation avant la fin de période
  r := public.subscribe('{"name":"Abo D","email":"abo-d@example.test"}'::jsonb, 'suivi-mensuel', 'fr', key6, 'tok-' || key6, 'test', 'Abo D', 'iphash', price, 0);
  s5 := (r ->> 'subscription_id')::uuid; inv5 := (r ->> 'invoice_id')::uuid;
  pay := public.declare_payment(inv5, 'bank_transfer', 'ABO-PAY-0005', null, 15000000, null, 'iphash', 'client');
  perform public.confirm_payment(pay, null, 'admin@test');
  perform public.request_subscription_cancel(s5, 'client', now());
  perform public.reactivate_subscription(s5, 'client');
  select cancel_at_period_end into v_text from public.subscriptions where id = s5;
  n := n + 1; if v_text::boolean then raise exception 'FAIL 7m: réactivation sans effet' using errcode = 'XX001'; end if;
  begin
    perform public.reactivate_subscription(s5, 'client');
    raise exception 'FAIL 7n: réactivation d''un abonnement non résilié acceptée';
  exception when sqlstate 'P0001' then n := n + 1; end;

  -- paiement reçu après résiliation : rien n'est accordé, l'événement est journalisé pour remboursement
  select count(*) into cnt from public.audit_log where action = 'payment_after_cancel';
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 7o: journal inattendu' using errcode = 'XX001'; end if;
  update public.invoices set status = 'emise' where id = inv7;  -- (la facture avait été annulée : on la rouvre pour le test)
  perform public.mark_invoice_paid(inv7, 'admin@test');
  select status into v_status from public.subscriptions where id = s4;
  select count(*) into cnt from public.audit_log where action = 'payment_after_cancel' and entity_id = s4;
  n := n + 1; if v_status <> 'resiliee' or cnt <> 1 then raise exception 'FAIL 7p: paiement après résiliation (% / % entrée)', v_status, cnt using errcode = 'XX001'; end if;

  -- ---------------------------------------------------------------------------------------------------
  -- 8. Transitions illégales refusées par la base elle-même
  -- ---------------------------------------------------------------------------------------------------
  begin update public.subscriptions set status = 'suspendue' where id = s5; raise exception 'FAIL 8a: active -> suspendue accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin update public.subscriptions set status = 'en_attente' where id = s5; raise exception 'FAIL 8b: active -> en_attente accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin update public.subscriptions set status = 'essai' where id = s5; raise exception 'FAIL 8c: active -> essai accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin update public.subscriptions set number = 'ABO-0000-0000' where id = s5; raise exception 'FAIL 8d: numéro modifié' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin update public.subscriptions set client_id = c2 where id = s5; raise exception 'FAIL 8e: client modifié' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin update public.subscriptions set status = 'inconnu' where id = s5; raise exception 'FAIL 8f: statut inconnu accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' or check_violation then n := n + 1; end;
  begin update public.subscriptions set status = 'impayee' where id = s5; update public.subscriptions set status = 'en_attente' where id = s5; raise exception 'FAIL 8g: impayee -> en_attente accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  update public.subscriptions set status = 'active' where id = s5;  -- impayee -> active : légal

  -- ---------------------------------------------------------------------------------------------------
  -- 9. Essai désactivé par défaut ; activé, il ne facture qu'à sa fin et se clôt sans paiement
  -- ---------------------------------------------------------------------------------------------------
  r := public.subscribe('{"name":"Abo E","email":"abo-e@example.test"}'::jsonb, 'suivi-mensuel', 'fr', key7, 'tok-' || key7, 'test', 'Abo E', 'iphash', price, 5);
  s6 := (r ->> 'subscription_id')::uuid; inv6 := (r ->> 'invoice_id')::uuid;
  select status, current_period_start, current_period_end, trial_ends_on into v_status, v_date, v_date2, end1 from public.subscriptions where id = s6;
  n := n + 1; if v_status <> 'essai' or v_date <> today or v_date2 <> today + 5 or end1 <> today + 5 then
    raise exception 'FAIL 9a: essai % % % %', v_status, v_date, v_date2, end1 using errcode = 'XX001'; end if;
  select period_start, due_date into v_date, v_date2 from public.invoices where id = inv6;
  n := n + 1; if v_date <> today + 5 or v_date2 <> today + 5 then raise exception 'FAIL 9b: facture d''essai % %', v_date, v_date2; end if;
  r := public.subscription_billing_run(public.sub_midnight(today + 11) + interval '10 hours', 'test', s6);
  select status into v_status from public.subscriptions where id = s6;
  n := n + 1; if v_status <> 'essai' then raise exception 'FAIL 9c: essai clos trop tôt (%)', v_status using errcode = 'XX001'; end if;
  r := public.subscription_billing_run(public.sub_midnight(today + 12) + interval '10 hours', 'test', s6);
  select status into v_status from public.subscriptions where id = s6;
  n := n + 1; if v_status <> 'resiliee' or r -> 'changes' -> 0 ->> 'reason' <> 'trial_lapsed' then raise exception 'FAIL 9d: % %', v_status, r -> 'changes' using errcode = 'XX001'; end if;
  select status into v_status from public.invoices where id = inv6;
  n := n + 1; if v_status <> 'annulee' then raise exception 'FAIL 9e: facture d''essai %', v_status; end if;
  -- essai payé d'avance : la première période démarre à la fin de l'essai
  r := public.subscribe('{"name":"Abo F","email":"abo-f@example.test"}'::jsonb, 'suivi-mensuel', 'fr', 'sub-key-8-' || gen_random_uuid()::text, 'tok8', 'test', 'Abo F', 'iphash', price, 5);
  s7 := (r ->> 'subscription_id')::uuid; inv6 := (r ->> 'invoice_id')::uuid;
  pay := public.declare_payment(inv6, 'manual_mobile_money', 'ABO-PAY-0008', 'airtel_money', 15000000, null, 'iphash', 'client');
  perform public.confirm_payment(pay, null, 'admin@test');
  select status, current_period_start, current_period_end into v_status, v_date, v_date2 from public.subscriptions where id = s7;
  n := n + 1; if v_status <> 'active' or v_date <> today + 5 or v_date2 <> public.sub_add_months(today + 5, 1) then
    raise exception 'FAIL 9f: % % %', v_status, v_date, v_date2 using errcode = 'XX001'; end if;

  -- jamais payé et sans essai : dossier clos 15 jours après l'échéance
  r := public.subscribe('{"name":"Abo G","email":"abo-g@example.test"}'::jsonb, 'suivi-mensuel', 'fr', 'sub-key-9-' || gen_random_uuid()::text, 'tok9', 'test', 'Abo G', 'iphash', price, 0);
  s6 := (r ->> 'subscription_id')::uuid; inv6 := (r ->> 'invoice_id')::uuid;
  r := public.subscription_billing_run(public.sub_midnight(today + 7 + 14) + interval '10 hours', 'test', s6);
  select status into v_status from public.subscriptions where id = s6;
  n := n + 1; if v_status <> 'en_attente' then raise exception 'FAIL 9g: clos trop tôt (%)', v_status using errcode = 'XX001'; end if;
  r := public.subscription_billing_run(public.sub_midnight(today + 7 + 15) + interval '10 hours', 'test', s6);
  select status into v_status from public.subscriptions where id = s6;
  n := n + 1; if v_status <> 'resiliee' then raise exception 'FAIL 9h: non clos (%)', v_status using errcode = 'XX001'; end if;

  -- ---------------------------------------------------------------------------------------------------
  -- 10. Changement de formule : prix de la nouvelle formule, appliqué à la prochaine facture
  -- ---------------------------------------------------------------------------------------------------
  insert into public.plans (code, name, price_mga, interval) values ('test-trimestre', '{"fr":"Trimestriel","en":"Quarterly","mg":"Telo volana"}', 400000, 'trimestre')
  returning id into plan_q;
  select current_period_end into end1 from public.subscriptions where id = s5;
  r := public.change_subscription_plan(s5, 'test-trimestre', 'client');
  n := n + 1; if (r ->> 'changed')::boolean is not true then raise exception 'FAIL 10a: %', r using errcode = 'XX001'; end if;
  n := n + 1; if (select plan_id from public.subscriptions where id = s5) = plan_q then raise exception 'FAIL 10b: formule changée avant le renouvellement' using errcode = 'XX001'; end if;
  r := public.subscription_billing_run(public.sub_midnight(end1 - 7) + interval '10 hours', 'test', s5);
  inv7 := (select id from public.invoices where subscription_id = s5 and period_start = end1 and status = 'emise');
  select total_cents, period_end into v_num, v_date from public.invoices where id = inv7;
  n := n + 1; if v_num <> 40000000 or v_date <> public.sub_add_months(end1, 3) then raise exception 'FAIL 10c: facture % -> %', v_num, v_date using errcode = 'XX001'; end if;
  n := n + 1; if (select plan_id from public.subscriptions where id = s5) <> plan_q then raise exception 'FAIL 10d: formule non appliquée' using errcode = 'XX001'; end if;
  n := n + 1; if (select next_plan_id from public.subscriptions where id = s5) is not null then raise exception 'FAIL 10e: changement demandé non consommé' using errcode = 'XX001'; end if;
  pay := public.declare_payment(inv7, 'manual_mobile_money', 'ABO-PAY-0010', 'mvola', 40000000, null, 'iphash', 'client');
  perform public.confirm_payment(pay, null, 'admin@test');
  select current_period_start, current_period_end, period_no into v_date, v_date2, v_num from public.subscriptions where id = s5;
  n := n + 1; if v_date <> end1 or v_date2 <> public.sub_add_months(end1, 3) or v_num <> 0 then raise exception 'FAIL 10f: % -> % n° %', v_date, v_date2, v_num using errcode = 'XX001'; end if;
  -- demander le retour à la formule mensuelle quand la facture est déjà émise : elle est refaite
  r := public.subscription_billing_run(public.sub_midnight(v_date2 - 7) + interval '10 hours', 'test', s5);
  select id into inv7 from public.invoices where subscription_id = s5 and period_start = v_date2 and status = 'emise';
  n := n + 1; if inv7 is null then raise exception 'FAIL 10g: facture trimestrielle suivante non émise' using errcode = 'XX001'; end if;
  r := public.change_subscription_plan(s5, 'suivi-mensuel', 'client');
  select count(*) into cnt from public.invoices where subscription_id = s5 and period_start = v_date2 and status = 'emise' and total_cents = 15000000;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 10h: facture non refaite au nouveau tarif' using errcode = 'XX001'; end if;
  select status into v_status from public.invoices where id = inv7;
  n := n + 1; if v_status <> 'annulee' then raise exception 'FAIL 10i: ancienne facture %', v_status using errcode = 'XX001'; end if;
  begin
    perform public.change_subscription_plan(s5, 'inconnue', 'client');
    raise exception 'FAIL 10j: formule inconnue acceptée' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;

  -- ---------------------------------------------------------------------------------------------------
  -- 11. Rapports : en retard après 5 jours, livrés par l'administrateur
  -- ---------------------------------------------------------------------------------------------------
  select id into rep from public.subscription_reports where subscription_id = s1 order by period limit 1;
  r := public.subscription_billing_run(now0 + interval '3 days', 'test', s1);
  n := n + 1; if r -> 'late_reports' @> jsonb_build_array(jsonb_build_object('report_id', rep)) then raise exception 'FAIL 11a: rapport signalé en retard au jour 3' using errcode = 'XX001'; end if;
  r := public.subscription_billing_run(now0 + interval '6 days', 'test', s1);
  n := n + 1; if not exists (select 1 from jsonb_array_elements(r -> 'late_reports') e where (e ->> 'report_id')::uuid = rep) then
    raise exception 'FAIL 11b: rapport non signalé en retard au jour 6' using errcode = 'XX001'; end if;
  perform public.deliver_subscription_report(rep, 'subs/' || s1 || '/rapport.pdf', 'admin@test');
  select delivered_at, file_path into v_ts, v_text from public.subscription_reports where id = rep;
  n := n + 1; if v_ts is null or v_text is null then raise exception 'FAIL 11c: livraison non enregistrée' using errcode = 'XX001'; end if;
  r := public.subscription_billing_run(now0 + interval '6 days', 'test', s1);
  n := n + 1; if exists (select 1 from jsonb_array_elements(r -> 'late_reports') e where (e ->> 'report_id')::uuid = rep) then
    raise exception 'FAIL 11d: rapport livré encore signalé en retard' using errcode = 'XX001'; end if;
  begin
    perform public.deliver_subscription_report(rep, null, 'admin@test');
    raise exception 'FAIL 11e: livraison sans fichier acceptée' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;

  -- ---------------------------------------------------------------------------------------------------
  -- 12. Sécurité par ligne : chacun ne voit que son abonnement ; rapports gelés si suspendu ; fonctions réservées
  -- ---------------------------------------------------------------------------------------------------
  insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
  values (user_a, 'authenticated', 'authenticated', 'abo-a@example.test', now(), now(), now()),
         (user_b, 'authenticated', 'authenticated', 'abo-b@example.test', now(), now(), now());
  n := n + 1; if public.link_client_to_user(user_a, 'abo-a@example.test') <> c1 then raise exception 'FAIL 12a: rattachement A' using errcode = 'XX001'; end if;
  n := n + 1; if public.link_client_to_user(user_b, 'abo-b@example.test') <> c2 then raise exception 'FAIL 12b: rattachement B' using errcode = 'XX001'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into cnt from public.subscriptions;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 12c: A voit % abonnements', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.subscriptions where client_id = c2;
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 12d: A voit l''abonnement de B'; end if;
  select count(*) into cnt from public.subscription_reports;
  n := n + 1; if cnt <> 2 then raise exception 'FAIL 12e: A voit % rapports (2 attendus, abonnement actif)', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.invoices where kind = 'abonnement';
  n := n + 1; if cnt <> 2 then raise exception 'FAIL 12f: A voit % factures d''abonnement', cnt; end if;
  select count(*) into cnt from public.plans;
  n := n + 1; if cnt <> 2 then raise exception 'FAIL 12g: A voit % formules', cnt using errcode = 'XX001'; end if;
  begin
    perform public.subscription_billing_run(now(), 'client-a');
    raise exception 'FAIL 12h: A exécute la facturation' using errcode = 'XX001';
  exception when insufficient_privilege then n := n + 1; end;
  begin
    perform public.request_subscription_cancel(s1, 'client-a', now());
    raise exception 'FAIL 12i: A exécute request_subscription_cancel directement' using errcode = 'XX001';
  exception when insufficient_privilege then n := n + 1; end;
  begin
    perform public.apply_subscription_payment(inv1, 'client-a', now());
    raise exception 'FAIL 12j: A exécute apply_subscription_payment' using errcode = 'XX001';
  exception when insufficient_privilege then n := n + 1; end;
  begin
    update public.subscriptions set status = 'resiliee' where id = s1;
    get diagnostics cnt = row_count;
    if cnt > 0 then raise exception 'FAIL 12k: A modifie son abonnement' using errcode = 'XX001'; end if;
    n := n + 1;
  exception when insufficient_privilege then n := n + 1; end;
  reset role;

  -- suspendu : les rapports sont gelés pour son titulaire
  update public.subscriptions set status = 'impayee' where id = s1;
  update public.subscriptions set status = 'suspendue' where id = s1;
  perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into cnt from public.subscription_reports;
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 12l: % rapports visibles pendant la suspension', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.subscriptions where id = s1;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 12m: l''abonnement suspendu doit rester visible'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into cnt from public.subscriptions;
  n := n + 1; if cnt <> 2 then raise exception 'FAIL 12n: B voit % abonnements', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.subscriptions where client_id = c1;
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 12o: B voit l''abonnement de A'; end if;
  reset role;

  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  select (select count(*) from public.subscriptions) + (select count(*) from public.subscription_reports)
       + (select count(*) from public.invoices) into cnt;
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 12p: anon lit % lignes d''abonnement', cnt; end if;
  select count(*) into cnt from public.plans where code = 'suivi-mensuel';
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 12q: anon ne lit pas la formule publique' using errcode = 'XX001'; end if;
  select count(*) into cnt from public.plans where code = 'test-trimestre';
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 12r: formule active invisible pour anon' using errcode = 'XX001'; end if;
  reset role;
  update public.plans set active = false where code = 'test-trimestre';
  set local role anon;
  select count(*) into cnt from public.plans where code = 'test-trimestre';
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 12s: anon lit une formule inactive' using errcode = 'XX001'; end if;
  select count(*) into cnt from public.site_settings where key in ('subscriptionEnabled', 'subscriptionTrialDays');
  n := n + 1; if cnt <> 2 then raise exception 'FAIL 12t: anon ne lit pas les réglages publics de souscription' using errcode = 'XX001'; end if;
  reset role;

  raise exception 'TESTS_OK: % assertions', n;
end
$test$;
