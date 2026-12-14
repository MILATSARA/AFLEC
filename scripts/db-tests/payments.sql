-- Tests d'intégration SQL du Prompt 3 : paiements manuels, démarrage de l'horloge, projets, lots, RLS.
--
-- Tout s'exécute dans UN bloc qui se termine par une exception : la transaction est annulée, aucune donnée
-- ne reste en base (ni client, ni commande, ni compte de connexion factice, ni numéro de document consommé).
-- Le résultat se lit dans le message d'erreur final : « TESTS_OK: n assertions » ou « FAIL: ... ».
-- Lancement : node scripts/db-tests.mjs

do $test$
declare
  n int := 0;
  a_order jsonb; b_order jsonb;
  a_client uuid; b_client uuid;
  a_contract uuid; b_contract uuid;
  a_invoice uuid; b_invoice uuid;
  a_project uuid; b_project uuid;
  a_lot uuid; b_lot uuid;
  a_clot uuid; b_clot uuid;
  user_a uuid := gen_random_uuid();
  user_b uuid := gen_random_uuid();
  user_c uuid := gen_random_uuid();
  pay1 uuid; pay2 uuid; pay3 uuid;
  total bigint;
  r jsonb;
  cnt int;
  v_status text;
  v_text text;
  v_ts timestamptz;
  v_ts2 timestamptz;
  v_signed timestamptz;
  v_start timestamptz;
  v_due timestamptz;
  v_days int;
  key_a text := 'test-key-a-' || gen_random_uuid()::text;
  key_b text := 'test-key-b-' || gen_random_uuid()::text;
  body jsonb := '{"reference":"__ORDER_NUMBER__","locale":"fr","version":"test","depositCents":0}'::jsonb;
begin
  -- ---------------------------------------------------------------------------------------------------
  -- Deux commandes directes : deux clients, chacun avec sa facture d'acompte, son contrat signé, son projet
  -- ---------------------------------------------------------------------------------------------------
  a_order := public.create_order(
    '{"name":"Client A","email":"a@example.test"}'::jsonb, '[{"code":"diagnostic","qty":1}]'::jsonb, '{}'::jsonb,
    'fr', key_a, 'hash-a-' || key_a, 'test', body, 'Client A', 'iphash-a', 50, null);
  b_order := public.create_order(
    '{"name":"Client B","email":"b@example.test"}'::jsonb, '[{"code":"diagnostic","qty":1}]'::jsonb, '{}'::jsonb,
    'fr', key_b, 'hash-b-' || key_b, 'test', body, 'Client B', 'iphash-b', 50, null);
  a_contract := (a_order ->> 'contract_id')::uuid; b_contract := (b_order ->> 'contract_id')::uuid;
  a_invoice := (a_order ->> 'invoice_id')::uuid;   b_invoice := (b_order ->> 'invoice_id')::uuid;
  select client_id into a_client from public.contracts where id = a_contract;
  select client_id into b_client from public.contracts where id = b_contract;

  -- 1. Le contrat signé crée le projet et ses lots ; l'horloge n'a pas démarré
  select id, status into a_project, v_status from public.projects where contract_id = a_contract;
  n := n + 1; if a_project is null then raise exception 'FAIL 1a: projet non créé à la signature' using errcode = 'XX001'; end if;
  n := n + 1; if v_status <> 'en_attente_acompte' then raise exception 'FAIL 1b: statut projet %', v_status using errcode = 'XX001'; end if;
  select id, contract_lot_id, status into a_lot, a_clot, v_status from public.deliverable_lots where project_id = a_project;
  n := n + 1; if a_lot is null or v_status <> 'a_venir' then raise exception 'FAIL 1c: lot livrable absent ou mal initialisé (%)', v_status using errcode = 'XX001'; end if;
  select due_at into v_due from public.contract_lots where id = a_clot;
  n := n + 1; if v_due is not null then raise exception 'FAIL 1d: échéance posée avant l''acompte'; end if;
  select project_id into b_project from public.deliverable_lots where contract_lot_id = (select id from public.contract_lots where contract_id = b_contract limit 1);
  select id, contract_lot_id into b_lot, b_clot from public.deliverable_lots where project_id = b_project;

  select total_cents into total from public.invoices where id = a_invoice;
  n := n + 1; if total is null or total <= 0 then raise exception 'FAIL 1e: facture d''acompte sans montant'; end if;

  -- 2. Déclaration : montant au-delà du reste dû refusé, référence trop courte refusée
  begin
    perform public.declare_payment(a_invoice, 'manual_mobile_money', 'MV123456', 'mvola', total + 1, null, 'iphash', 'client');
    raise exception 'FAIL 2a: montant excédentaire accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin
    perform public.declare_payment(a_invoice, 'manual_mobile_money', 'ab', 'mvola', total, null, 'iphash', 'client');
    raise exception 'FAIL 2b: référence trop courte acceptée' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin
    perform public.declare_payment(a_invoice, 'mvola_api', 'API123456', null, total, null, 'iphash', 'client');
    raise exception 'FAIL 2c: un fournisseur en ligne ne se déclare pas à la main' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;

  -- 3. Paiement partiel : la facture n'est pas soldée, l'horloge ne démarre pas
  pay1 := public.declare_payment(a_invoice, 'manual_mobile_money', ' mv123456 ', 'mvola', total / 4, 'premier versement', 'iphash', 'client');
  select status, provider_ref into v_status, v_text from public.payments where id = pay1;
  n := n + 1; if v_status <> 'en_verification' then raise exception 'FAIL 3a: statut % au lieu de en_verification', v_status using errcode = 'XX001'; end if;
  n := n + 1; if v_text <> 'MV123456' then raise exception 'FAIL 3b: référence non normalisée (%)', v_text using errcode = 'XX001'; end if;
  begin
    perform public.declare_payment(a_invoice, 'manual_mobile_money', 'MV123456', 'mvola', total / 4, null, 'iphash', 'client');
    raise exception 'FAIL 3c: référence de transaction réutilisée' using errcode = 'XX001';
  exception when unique_violation then n := n + 1; end;

  r := public.confirm_payment(pay1, null, 'admin@test');
  n := n + 1; if (r ->> 'invoice_paid')::boolean then raise exception 'FAIL 3d: facture soldée par un paiement partiel' using errcode = 'XX001'; end if;
  select deposit_received_at into v_ts from public.contracts where id = a_contract;
  n := n + 1; if v_ts is not null then raise exception 'FAIL 3e: acompte réputé reçu après un paiement partiel' using errcode = 'XX001'; end if;
  select status into v_status from public.invoices where id = a_invoice;
  n := n + 1; if v_status <> 'emise' then raise exception 'FAIL 3f: facture %', v_status using errcode = 'XX001'; end if;

  -- 4. Le solde de l'acompte arrive : facture payée, acompte reçu, horloge démarrée, premier lot daté, projet en cours
  pay2 := public.declare_payment(a_invoice, 'bank_transfer', 'VIR-' || substr(key_a, 12, 8), null, total - total / 4, null, 'iphash', 'client');
  r := public.confirm_payment(pay2, null, 'admin@test');
  n := n + 1; if not (r ->> 'invoice_paid')::boolean or not (r ->> 'deposit_started')::boolean then raise exception 'FAIL 4a: %', r using errcode = 'XX001'; end if;
  select signed_at, deposit_received_at, clock_start_at into v_signed, v_ts, v_start from public.contracts where id = a_contract;
  n := n + 1; if v_ts is null or v_start is null then raise exception 'FAIL 4b: horloge non démarrée' using errcode = 'XX001'; end if;
  n := n + 1; if v_start <> greatest(v_signed, v_ts) then raise exception 'FAIL 4c: départ de l''horloge incorrect'; end if;
  select due_at into v_due from public.contract_lots where id = a_clot;
  select delivery_days into v_days from public.contract_lots where id = a_clot;
  n := n + 1; if v_due is null or v_due <> v_start + make_interval(days => v_days) then raise exception 'FAIL 4d: échéance du lot 1 incorrecte' using errcode = 'XX001'; end if;
  n := n + 1; if v_days > 5 then raise exception 'FAIL 4e: délai supérieur à 5 jours' using errcode = 'XX001'; end if;
  select status into v_status from public.projects where id = a_project;
  n := n + 1; if v_status <> 'en_cours' then raise exception 'FAIL 4f: projet %', v_status using errcode = 'XX001'; end if;
  select status into v_status from public.deliverable_lots where id = a_lot;
  n := n + 1; if v_status <> 'en_cours' then raise exception 'FAIL 4g: lot %', v_status using errcode = 'XX001'; end if;
  select status into v_status from public.invoices where id = a_invoice;
  n := n + 1; if v_status <> 'payee' then raise exception 'FAIL 4h: facture %', v_status using errcode = 'XX001'; end if;

  -- 5. Idempotence : confirmer deux fois ne change rien (ni date d'acompte, ni échéance)
  select deposit_received_at into v_ts from public.contracts where id = a_contract;
  select due_at into v_due from public.contract_lots where id = a_clot;
  r := public.confirm_payment(pay2, null, 'admin@test');
  n := n + 1; if not (r ->> 'already')::boolean then raise exception 'FAIL 5a: reconfirmation non neutre' using errcode = 'XX001'; end if;
  select deposit_received_at into v_ts2 from public.contracts where id = a_contract;
  n := n + 1; if v_ts2 <> v_ts then raise exception 'FAIL 5b: date d''acompte modifiée'; end if;
  select count(*) into cnt from public.payments where invoice_id = a_invoice and status = 'confirme';
  n := n + 1; if cnt <> 2 then raise exception 'FAIL 5c: % paiements confirmés', cnt using errcode = 'XX001'; end if;
  -- facture déjà soldée : plus de déclaration possible
  begin
    perform public.declare_payment(a_invoice, 'manual_mobile_money', 'LATE123', 'mvola', 100, null, 'iphash', 'client');
    raise exception 'FAIL 5d: paiement déclaré sur une facture soldée' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;

  -- 6. Livraison, correction, nouvelle remise, validation : le projet suit
  perform public.mark_lot_delivered(a_clot, 'admin@test');
  select status into v_status from public.deliverable_lots where id = a_lot;
  n := n + 1; if v_status <> 'livre' then raise exception 'FAIL 6a: lot %', v_status using errcode = 'XX001'; end if;
  select status into v_status from public.projects where id = a_project;
  n := n + 1; if v_status <> 'en_revue' then raise exception 'FAIL 6b: projet %', v_status using errcode = 'XX001'; end if;
  begin
    perform public.request_lot_correction(a_lot, 'non', 'client');
    raise exception 'FAIL 6c: correction sans précision acceptée' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  perform public.request_lot_correction(a_lot, 'Corriger le tableau 2', 'client');
  select status into v_status from public.deliverable_lots where id = a_lot;
  n := n + 1; if v_status <> 'a_corriger' then raise exception 'FAIL 6d: lot %', v_status using errcode = 'XX001'; end if;
  begin
    perform public.validate_lot(a_lot, 'client');
    raise exception 'FAIL 6e: validation d''un lot à corriger';
  exception when sqlstate 'P0001' then n := n + 1; end;
  perform public.redeliver_lot(a_lot, 'admin@test');
  select status, revision into v_status, cnt from public.deliverable_lots where id = a_lot;
  n := n + 1; if v_status <> 'livre' or cnt <> 1 then raise exception 'FAIL 6f: lot % rev %', v_status, cnt using errcode = 'XX001'; end if;
  perform public.validate_lot(a_lot, 'client');
  perform public.validate_lot(a_lot, 'client'); -- idempotent
  select status into v_status from public.projects where id = a_project;
  n := n + 1; if v_status <> 'termine' then raise exception 'FAIL 6g: projet %', v_status using errcode = 'XX001'; end if;

  -- 7. Rejet : la référence est libérée, le paiement rejeté n'encaisse rien
  pay3 := public.declare_payment(b_invoice, 'manual_mobile_money', 'ORANGE-999', 'orange_money', 1000, null, 'iphash', 'client');
  perform public.reject_payment(pay3, 'montant non reçu', 'admin@test');
  select status into v_status from public.payments where id = pay3;
  n := n + 1; if v_status <> 'rejete' then raise exception 'FAIL 7a: %', v_status using errcode = 'XX001'; end if;
  begin
    perform public.confirm_payment(pay3, null, 'admin@test');
    raise exception 'FAIL 7b: paiement rejeté confirmé' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  perform public.declare_payment(b_invoice, 'manual_mobile_money', 'ORANGE-999', 'orange_money', 1000, null, 'iphash', 'client');
  n := n + 1; -- la référence d'un paiement rejeté peut être redéclarée

  -- 8. Webhooks : un même (fournisseur, event_id) n'existe qu'une fois
  insert into public.webhook_events (provider, event_id) values ('mvola_api', 'evt-1');
  begin
    insert into public.webhook_events (provider, event_id) values ('mvola_api', 'evt-1');
    raise exception 'FAIL 8: événement dupliqué accepté' using errcode = 'XX001';
  exception when unique_violation then n := n + 1; end;

  -- 9. Journal des notifications : une même notification n'existe qu'une fois
  insert into public.notification_log (kind, entity_id, level, to_email, subject, status)
    values ('lot_delivered', a_lot, 0, 'a@example.test', 's', 'sent');
  begin
    insert into public.notification_log (kind, entity_id, level, to_email, subject, status)
      values ('lot_delivered', a_lot, 0, 'a@example.test', 's', 'sent');
    raise exception 'FAIL 9: notification dupliquée acceptée' using errcode = 'XX001';
  exception when unique_violation then n := n + 1; end;

  -- ---------------------------------------------------------------------------------------------------
  -- 10. Isolation entre clients (RLS) : trois comptes factices (annulés avec la transaction)
  -- ---------------------------------------------------------------------------------------------------
  insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
  values (user_a, 'authenticated', 'authenticated', 'a@example.test', now(), now(), now()),
         (user_b, 'authenticated', 'authenticated', 'b@example.test', now(), now(), now()),
         (user_c, 'authenticated', 'authenticated', 'c@example.test', now(), now(), now());
  n := n + 1; if public.link_client_to_user(user_a, 'a@example.test') <> a_client then raise exception 'FAIL 10a: rattachement A' using errcode = 'XX001'; end if;
  n := n + 1; if public.link_client_to_user(user_b, 'b@example.test') <> b_client then raise exception 'FAIL 10b: rattachement B' using errcode = 'XX001'; end if;
  -- un compte ne peut pas s'approprier la fiche d'un autre, même en connaissant son adresse
  n := n + 1; if public.link_client_to_user(user_c, 'a@example.test') is not null then raise exception 'FAIL 10c: fiche volée' using errcode = 'XX001'; end if;

  -- un fichier déposé dans le lot de B (en cours) : invisible tant que le lot n'est pas livré
  insert into public.deliverable_files (lot_id, storage_path, name, size) values (b_lot, 'test/' || b_lot || '/f.pdf', 'f.pdf', 10);
  insert into public.messages (project_id, author_kind, body) values (a_project, 'admin', 'message pour A');
  insert into public.messages (project_id, author_kind, body) values (b_project, 'admin', 'message pour B');

  perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into cnt from public.projects;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 10d: A voit % projets', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.projects where id = b_project;
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 10e: A voit le projet de B' using errcode = 'XX001'; end if;
  select count(*) into cnt from public.deliverable_lots;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 10f: A voit % lots', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.invoices;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 10g: A voit % factures', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.payments;
  n := n + 1; if cnt <> 2 then raise exception 'FAIL 10h: A voit % paiements', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.messages;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 10i: A voit % messages', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.contracts;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 10j: A voit % contrats', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.clients;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 10k: A voit % clients', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.notification_log;
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 10l: A lit le journal des notifications' using errcode = 'XX001'; end if;
  select count(*) into cnt from public.webhook_events;
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 10m: A lit les événements de webhook' using errcode = 'XX001'; end if;
  -- écritures interdites : aucune politique d'insertion, de mise à jour ni de suppression pour un client
  begin
    insert into public.messages (project_id, author_kind, body) values (a_project, 'client', 'direct');
    raise exception 'FAIL 10n: A écrit directement un message' using errcode = 'XX001';
  exception when insufficient_privilege then n := n + 1; end;
  update public.payments set status = 'confirme';
  get diagnostics cnt = row_count;
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 10o: A a modifié % paiements', cnt using errcode = 'XX001'; end if;
  update public.deliverable_lots set status = 'valide';
  get diagnostics cnt = row_count;
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 10p: A a modifié % lots', cnt using errcode = 'XX001'; end if;
  begin
    perform public.confirm_payment(pay2, null, 'client-a');
    raise exception 'FAIL 10q: A exécute confirm_payment' using errcode = 'XX001';
  exception when insufficient_privilege then n := n + 1; end;

  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into cnt from public.deliverable_files;
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 10r: B voit % fichiers d''un lot non livré', cnt; end if;
  reset role;
  update public.deliverable_lots set status = 'livre' where id = b_lot;
  perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into cnt from public.deliverable_files;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 10s: B ne voit pas le fichier de son lot livré (%)', cnt using errcode = 'XX001'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into cnt from public.deliverable_files;
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 10t: A voit un fichier de B' using errcode = 'XX001'; end if;
  reset role;

  -- compte sans fiche client : rien
  perform set_config('request.jwt.claims', json_build_object('sub', user_c, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select (select count(*) from public.projects) + (select count(*) from public.invoices)
       + (select count(*) from public.payments) + (select count(*) from public.messages) into cnt;
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 10u: un compte sans fiche voit % lignes', cnt using errcode = 'XX001'; end if;
  reset role;

  -- visiteur anonyme : aucun accès aux données de projet ; coordonnées de paiement non lisibles
  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  select (select count(*) from public.projects) + (select count(*) from public.payments)
       + (select count(*) from public.invoices) + (select count(*) from public.deliverable_files) into cnt;
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 10v: anon lit % lignes de projet ou de paiement', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.site_settings where key in ('mobileMoneyAccounts', 'bankDetails', 'payment_providers', 'emailPreview');
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 10w: anon lit % réglages de paiement', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.site_settings where key = 'showPrices';
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 10x: anon ne lit plus les réglages d''affichage'; end if;
  reset role;

  raise exception 'TESTS_OK: % assertions', n;
end
$test$;
