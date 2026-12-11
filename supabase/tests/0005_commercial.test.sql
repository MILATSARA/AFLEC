-- Tests SQL de la couche commerciale (migrations 0005 + 0006).
-- À exécuter dans une transaction annulée :  begin; <migrations> <ce fichier> rollback;
-- Le bloc se termine volontairement par l'exception TOUS_LES_TESTS_OK : toute autre erreur est un échec.
do $t$
declare
  v_client uuid; v_quote uuid; v_contract uuid; v_inv uuid; v_lot uuid;
  v_n text; v_n2 text; v_n3 text; r jsonb; v_order jsonb; v_cnt int;
  u1 uuid := gen_random_uuid(); u2 uuid := gen_random_uuid();
  c1 uuid; c2 uuid; q1 uuid; q2 uuid; v_hash text; v_sig text;
begin
  -- numérotation séquentielle
  v_n := public.next_doc_number('quote'); v_n2 := public.next_doc_number('quote');
  if v_n2 <> regexp_replace(v_n, '\d{4}$', lpad((right(v_n,4)::int + 1)::text, 4, '0')) then
    raise exception 'numérotation non séquentielle % %', v_n, v_n2;
  end if;
  -- sans trou : un numéro pris puis annulé (savepoint) est réattribué
  begin
    v_n3 := public.next_doc_number('invoice');
    raise exception 'ANNULATION_VOLONTAIRE';
  exception when others then
    if sqlerrm <> 'ANNULATION_VOLONTAIRE' then raise; end if;
  end;
  v_n3 := public.next_doc_number('invoice');
  if right(v_n3, 4)::int <> coalesce((select last_value from public.doc_counters where kind = 'invoice' order by year desc limit 1), 0) then
    raise exception 'compteur incohérent';
  end if;
  if right(v_n3, 4)::int <> 1 then raise exception 'trou de numérotation après annulation (%)', v_n3; end if;

  insert into public.clients (name, email) values ('Test Client', 'T-Client@Example.test') returning id into v_client;
  begin
    insert into public.clients (name, email) values ('Doublon', 't-client@example.test');
    raise exception 'doublon e-mail accepté';
  exception when unique_violation then null; end;

  insert into public.quotes (client_id, valid_until, total_cents, status)
  values (v_client, current_date + 10, 0, 'brouillon') returning id into v_quote;
  -- règle des 5 jours : 6 refusé en base
  begin
    insert into public.quote_items (quote_id, label, unit_price_cents, delivery_days) values (v_quote, '{"fr":"x"}', 100, 6);
    raise exception '6 jours accepté';
  exception when check_violation then null; end;
  begin
    insert into public.quote_items (quote_id, label, unit_price_cents, delivery_days) values (v_quote, '{"fr":"x"}', 100, 0);
    raise exception '0 jour accepté';
  exception when check_violation then null; end;
  insert into public.quote_items (quote_id, label, qty, unit_price_cents, lot_no, delivery_days, position) values
    (v_quote, '{"fr":"Lot 1"}', 1, 100000000, 1, 5, 0),
    (v_quote, '{"fr":"Lot 2"}', 2, 50000000, 2, 4, 1);
  update public.quotes set total_cents = 200000000, status = 'envoye', sent_at = now() where id = v_quote;

  -- total incohérent refusé
  update public.quotes set total_cents = 1 where id = v_quote;
  begin
    perform public.accept_quote(v_quote, 'cgv-test', '{}'::jsonb, 50, 'client:test');
    raise exception 'total incohérent accepté';
  exception when sqlstate 'P0001' then null; end;
  update public.quotes set total_cents = 200000000 where id = v_quote;

  -- devis expiré : refus d'acceptation
  update public.quotes set valid_until = current_date - 30 where id = v_quote;
  begin
    perform public.accept_quote(v_quote, 'cgv-test', '{}'::jsonb, 50, 'client:test');
    raise exception 'devis expiré accepté';
  exception when sqlstate 'P0001' then
    if sqlerrm <> 'devis expiré' then raise; end if;
  end;
  update public.quotes set valid_until = current_date + 10 where id = v_quote;

  v_contract := public.accept_quote(v_quote, 'cgv-test', '{"clauses":[]}'::jsonb, 50, 'client:test');
  if v_contract is null then raise exception 'pas de contrat'; end if;
  if public.accept_quote(v_quote, 'cgv-test', '{}'::jsonb, 50, 'client:test') <> v_contract then raise exception 'accept non idempotent'; end if;
  select count(*) into v_cnt from public.contract_lots where contract_id = v_contract;
  if v_cnt <> 2 then raise exception 'lots attendus 2, obtenu %', v_cnt; end if;
  if (select snapshot is null from public.quotes where id = v_quote) then raise exception 'snapshot absent'; end if;

  -- devis accepté figé (montant, statut, lignes, snapshot)
  begin update public.quotes set total_cents = 5 where id = v_quote; raise exception 'devis accepté modifiable';
  exception when sqlstate 'P0001' then null; end;
  begin update public.quotes set status = 'refuse' where id = v_quote; raise exception 'devis accepté refusable';
  exception when sqlstate 'P0001' then null; end;
  begin update public.quotes set snapshot = '{}' where id = v_quote; raise exception 'snapshot modifiable';
  exception when sqlstate 'P0001' then null; end;
  begin insert into public.quote_items (quote_id, label, unit_price_cents) values (v_quote, '{"fr":"y"}', 1); raise exception 'ligne ajoutée à un devis accepté';
  exception when sqlstate 'P0001' then null; end;
  begin delete from public.quote_items where quote_id = v_quote; raise exception 'ligne supprimée d''un devis accepté';
  exception when sqlstate 'P0001' then null; end;

  -- signature : empreinte du contenu + signature vérifiable, facture d'acompte 50 %, horloge non démarrée
  select content_hash into v_hash from public.contracts where id = v_contract;
  if v_hash !~ '^[0-9a-f]{64}$' then raise exception 'empreinte du contenu absente'; end if;
  begin perform public.sign_contract(v_contract, 'A', 'hash', 'client:test'); raise exception 'nom trop court accepté';
  exception when sqlstate 'P0001' then null; end;
  v_inv := public.sign_contract(v_contract, 'Jean Test', 'hash', 'client:test');
  if (select total_cents from public.invoices where id = v_inv) <> 100000000 then raise exception 'acompte incorrect'; end if;
  select signature_hash into v_sig from public.contracts where id = v_contract;
  if v_sig <> (select encode(sha256(convert_to(content_hash || '|' || signer_name || '|' ||
       to_char(signed_at at time zone 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"'), 'UTF8')), 'hex')
       from public.contracts where id = v_contract) then raise exception 'signature non vérifiable'; end if;
  if public.sign_contract(v_contract, 'Autre Nom', 'hash', 'client:test') <> v_inv then raise exception 'sign non idempotent'; end if;
  if (select signer_name from public.contracts where id = v_contract) <> 'Jean Test' then raise exception 'signataire écrasé'; end if;
  if (select count(*) from public.invoices where contract_id = v_contract) <> 1 then raise exception 'facture en double'; end if;
  if (select clock_start_at from public.contracts where id = v_contract) is not null then raise exception 'horloge démarrée avant acompte'; end if;
  begin update public.contracts set body_snapshot = '{}' where id = v_contract; raise exception 'contrat signé modifiable';
  exception when sqlstate 'P0001' then null; end;
  begin update public.contracts set content_hash = 'x' where id = v_contract; raise exception 'empreinte modifiable';
  exception when sqlstate 'P0001' then null; end;
  begin update public.invoices set total_cents = 1 where id = v_inv; raise exception 'facture émise modifiable';
  exception when sqlstate 'P0001' then null; end;

  -- livraison avant acompte refusée
  select id into v_lot from public.contract_lots where contract_id = v_contract and lot_no = 1;
  begin perform public.mark_lot_delivered(v_lot, 'admin'); raise exception 'livraison avant acompte';
  exception when sqlstate 'P0001' then null; end;
  -- solde avant acompte refusé
  begin perform public.issue_balance_invoice(v_contract, 'admin'); raise exception 'solde avant acompte';
  exception when sqlstate 'P0001' then null; end;

  -- acompte confirmé : horloge, lot 1 échéance = départ + 5 j, lot 2 non démarré
  perform public.mark_deposit_received(v_contract, 'admin');
  perform public.mark_deposit_received(v_contract, 'admin');
  if (select due_at from public.contract_lots where id = v_lot) is null then raise exception 'lot 1 sans échéance'; end if;
  if (select due_at - (select clock_start_at from public.contracts where id = v_contract) from public.contract_lots where id = v_lot) <> interval '5 days' then
    raise exception 'échéance lot 1 <> 5 jours';
  end if;
  if (select due_at from public.contract_lots where contract_id = v_contract and lot_no = 2) is not null then raise exception 'lot 2 démarré trop tôt'; end if;
  if (select status from public.invoices where id = v_inv) <> 'payee' then raise exception 'facture non payée'; end if;

  perform public.mark_lot_delivered(v_lot, 'admin');
  if (select due_at from public.contract_lots where contract_id = v_contract and lot_no = 2) is null then raise exception 'lot 2 sans échéance'; end if;
  if (select due_at - now() from public.contract_lots where contract_id = v_contract and lot_no = 2) > interval '4 days 1 minute' then
    raise exception 'échéance lot 2 > 4 jours';
  end if;

  -- facture de solde : une seule, montant = total - acompte
  v_inv := public.issue_balance_invoice(v_contract, 'admin');
  if (select total_cents from public.invoices where id = v_inv) <> 100000000 then raise exception 'solde incorrect'; end if;
  if public.issue_balance_invoice(v_contract, 'admin') <> v_inv then raise exception 'solde en double'; end if;
  perform public.mark_invoice_paid(v_inv, 'admin');
  perform public.mark_invoice_paid(v_inv, 'admin');
  if (select status from public.invoices where id = v_inv) <> 'payee' then raise exception 'solde non encaissé'; end if;

  -- audit
  select count(*) into v_cnt from public.audit_log where entity_id = v_quote;
  if v_cnt < 3 then raise exception 'audit incomplet (%)', v_cnt; end if;

  -- commande directe : prix recalculés par la base
  r := public.create_order('{"name":"Acheteur","email":"buyer@example.test"}'::jsonb,
        '[{"code":"diagnostic","qty":1},{"code":"tableau-de-bord","qty":2}]'::jsonb, '{"organisation":"X"}'::jsonb,
        'fr', 'idem-key-0123456789', 'tokenhash1', 'cgv-test', '{"reference":"__ORDER_NUMBER__"}'::jsonb, 'Acheteur Test', 'iph', 50, (500000 + 2*1500000) * 100);
  if (r->>'created')::boolean is not true then raise exception 'commande non créée'; end if;
  if (select body_snapshot->>'reference' from public.contracts where order_id = (r->>'order_id')::uuid) <> r->>'number' then
    raise exception 'le contrat ne porte pas le numéro de commande';
  end if;
  if r->>'number' !~ '^CMD-[0-9]{4}-[0-9]{4}$' then raise exception 'numéro de commande mal formé'; end if;
  if (select total_cents from public.orders where id = (r->>'order_id')::uuid) <> (500000 + 2*1500000) * 100 then raise exception 'total commande incorrect'; end if;
  if (select total_cents from public.invoices where id = (r->>'invoice_id')::uuid) <> (500000 + 2*1500000) * 50 then raise exception 'acompte commande incorrect'; end if;
  if (select status from public.contracts where order_id = (r->>'order_id')::uuid) <> 'signe' then raise exception 'contrat non signé'; end if;
  if (select count(*) from public.contract_lots l join public.contracts c on c.id = l.contract_id where c.order_id = (r->>'order_id')::uuid) <> 2 then raise exception 'lots de commande'; end if;
  if (select count(*) from public.order_inputs where order_id = (r->>'order_id')::uuid) <> 1 then raise exception 'cadrage non enregistré'; end if;
  -- idempotence : même clé, même commande, rien de créé en double
  v_order := public.create_order('{"name":"Acheteur","email":"buyer@example.test"}'::jsonb,
        '[{"code":"diagnostic","qty":1}]'::jsonb, '{}'::jsonb, 'fr', 'idem-key-0123456789', 'tokenhash2', 'cgv-test', '{}'::jsonb, 'Acheteur Test', 'iph', 50, null);
  if (v_order->>'created')::boolean is not false or v_order->>'order_id' <> r->>'order_id' then raise exception 'idempotence create_order'; end if;
  if (select count(*) from public.orders where idempotency_key = 'idem-key-0123456789') <> 1 then raise exception 'commande en double'; end if;
  -- forfait non commandable, quantité folle, prix périmé : refus et rien d'écrit
  begin
    perform public.create_order('{"name":"A","email":"a@example.test"}'::jsonb, '[{"code":"pack-meal","qty":1}]'::jsonb, '{}'::jsonb, 'fr',
      'idem-key-other-01234', 'tokenhash3', 'cgv-test', '{}'::jsonb, 'A B', 'iph', 50, null);
    raise exception 'forfait non commandable accepté';
  exception when sqlstate 'P0001' then null; end;
  begin
    perform public.create_order('{"name":"A","email":"a@example.test"}'::jsonb, '[{"code":"diagnostic","qty":99}]'::jsonb, '{}'::jsonb, 'fr',
      'idem-key-other-01235', 'tokenhash4', 'cgv-test', '{}'::jsonb, 'A B', 'iph', 50, null);
    raise exception 'quantité 99 acceptée';
  exception when sqlstate 'P0001' then null; end;
  begin
    perform public.create_order('{"name":"A","email":"a@example.test"}'::jsonb, '[{"code":"diagnostic","qty":1}]'::jsonb, '{}'::jsonb, 'fr',
      'idem-key-other-01236', 'tokenhash5', 'cgv-test', '{}'::jsonb, 'A B', 'iph', 50, 1);
    raise exception 'prix périmé accepté';
  exception when sqlstate 'P0001' then
    if sqlerrm not like 'prix modifié%' then raise; end if;
  end;
  if exists (select 1 from public.clients where email = 'a@example.test') then raise exception 'client créé malgré le refus'; end if;

  -- RLS : anon ne voit rien ; deux clients authentifiés ne voient que leurs lignes
  insert into auth.users (id, aud, role, email) values (u1, 'authenticated', 'authenticated', 'u1@example.test'), (u2, 'authenticated', 'authenticated', 'u2@example.test');
  insert into public.clients (name, email, owner_user_id) values ('Client 1', 'c1@example.test', u1) returning id into c1;
  insert into public.clients (name, email, owner_user_id) values ('Client 2', 'c2@example.test', u2) returning id into c2;
  insert into public.quotes (client_id, total_cents) values (c1, 1) returning id into q1;
  insert into public.quotes (client_id, total_cents) values (c2, 2) returning id into q2;
  insert into public.invoices (client_id, kind, total_cents) values (c1, 'boutique', 10), (c2, 'boutique', 20);

  set local role anon;
  select count(*) into v_cnt from public.quotes; if v_cnt <> 0 then raise exception 'anon voit % devis', v_cnt; end if;
  select count(*) into v_cnt from public.clients; if v_cnt <> 0 then raise exception 'anon voit des clients'; end if;
  select count(*) into v_cnt from public.invoices; if v_cnt <> 0 then raise exception 'anon voit des factures'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', u1, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_cnt from public.quotes; if v_cnt <> 1 then raise exception 'client 1 voit % devis', v_cnt; end if;
  if not exists (select 1 from public.quotes where id = q1) or exists (select 1 from public.quotes where id = q2) then raise exception 'client 1 voit le devis du client 2'; end if;
  select count(*) into v_cnt from public.clients; if v_cnt <> 1 then raise exception 'client 1 voit % clients', v_cnt; end if;
  select count(*) into v_cnt from public.invoices; if v_cnt <> 1 then raise exception 'client 1 voit % factures', v_cnt; end if;
  select count(*) into v_cnt from public.contracts; if v_cnt <> 0 then raise exception 'client 1 voit des contrats'; end if;
  select count(*) into v_cnt from public.audit_log; if v_cnt <> 0 then raise exception 'client non admin lit l''audit'; end if;
  select count(*) into v_cnt from public.doc_counters; if v_cnt <> 0 then raise exception 'client lit les compteurs'; end if;
  -- aucune écriture directe, aucune exécution des fonctions serveur
  update public.quotes set total_cents = 99 where id = q1;
  get diagnostics v_cnt = row_count;
  if v_cnt <> 0 then raise exception 'client modifie un devis'; end if;
  begin
    insert into public.quotes (client_id, total_cents) values (c1, 1);
    raise exception 'client crée un devis';
  exception when insufficient_privilege then null; end;
  begin perform public.accept_quote(q1, 'x', '{}', 50, 'x'); raise exception 'authenticated exécute accept_quote';
  exception when insufficient_privilege then null; end;
  begin perform public.next_doc_number('quote'); raise exception 'authenticated exécute next_doc_number';
  exception when insufficient_privilege then null; end;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', u2, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into v_cnt from public.quotes; if v_cnt <> 1 then raise exception 'client 2 voit % devis', v_cnt; end if;
  if exists (select 1 from public.quotes where id = q1) then raise exception 'client 2 voit le devis du client 1'; end if;
  reset role;

  raise exception 'TOUS_LES_TESTS_OK';
end $t$;
