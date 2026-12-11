do $t$
declare
  v_client uuid; v_quote uuid; v_contract uuid; v_inv uuid; v_lot uuid; v_n text; v_n2 text; r jsonb; v_order jsonb; v_cnt int; v_status text;
begin
  -- numérotation
  v_n := public.next_doc_number('quote'); v_n2 := public.next_doc_number('quote');
  if v_n2 <> regexp_replace(v_n, '\d{4}$', lpad((right(v_n,4)::int + 1)::text, 4, '0')) then raise exception 'numérotation non séquentielle % %', v_n, v_n2; end if;

  insert into public.clients (name, email) values ('Test Client', 'T-Client@Example.test') returning id into v_client;
  begin
    insert into public.clients (name, email) values ('Doublon', 't-client@example.test');
    raise exception 'doublon e-mail accepté';
  exception when unique_violation then null; end;

  insert into public.quotes (client_id, valid_until, total_cents, status) values (v_client, current_date + 10, 0, 'brouillon') returning id into v_quote;
  -- règle des 5 jours : 6 refusé
  begin
    insert into public.quote_items (quote_id, label, unit_price_cents, delivery_days) values (v_quote, '{"fr":"x"}', 100, 6);
    raise exception '6 jours accepté';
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

  v_contract := public.accept_quote(v_quote, 'cgv-test', '{"clauses":[]}'::jsonb, 50, 'client:test');
  if v_contract is null then raise exception 'pas de contrat'; end if;
  if public.accept_quote(v_quote, 'cgv-test', '{}'::jsonb, 50, 'client:test') <> v_contract then raise exception 'accept non idempotent'; end if;
  select count(*) into v_cnt from public.contract_lots where contract_id = v_contract;
  if v_cnt <> 2 then raise exception 'lots attendus 2, obtenu %', v_cnt; end if;

  -- devis accepté figé
  begin update public.quotes set total_cents = 5 where id = v_quote; raise exception 'devis accepté modifiable';
  exception when sqlstate 'P0001' then null; end;
  begin insert into public.quote_items (quote_id, label, unit_price_cents) values (v_quote, '{"fr":"y"}', 1); raise exception 'ligne ajoutée à un devis accepté';
  exception when sqlstate 'P0001' then null; end;

  -- signature : facture d'acompte 50 % = 100 000 000 ; horloge non démarrée
  v_inv := public.sign_contract(v_contract, 'Jean Test', 'hash', 'sig', 'client:test');
  select total_cents into v_cnt from public.invoices where id = v_inv;
  if (select total_cents from public.invoices where id = v_inv) <> 100000000 then raise exception 'acompte incorrect'; end if;
  if public.sign_contract(v_contract, 'Jean Test', 'hash', 'sig', 'client:test') <> v_inv then raise exception 'sign non idempotent'; end if;
  if (select count(*) from public.invoices where contract_id = v_contract) <> 1 then raise exception 'facture en double'; end if;
  if (select clock_start_at from public.contracts where id = v_contract) is not null then raise exception 'horloge démarrée avant acompte'; end if;
  begin update public.contracts set body_snapshot = '{}' where id = v_contract; raise exception 'contrat signé modifiable';
  exception when sqlstate 'P0001' then null; end;
  begin update public.invoices set total_cents = 1 where id = v_inv; raise exception 'facture émise modifiable';
  exception when sqlstate 'P0001' then null; end;

  -- lot non démarré
  select id into v_lot from public.contract_lots where contract_id = v_contract and lot_no = 1;
  begin perform public.mark_lot_delivered(v_lot, 'admin'); raise exception 'livraison avant acompte';
  exception when sqlstate 'P0001' then null; end;

  -- acompte confirmé : horloge, lot 1 échéance = start + 5 j, lot 2 non démarré
  perform public.mark_deposit_received(v_contract, 'admin');
  perform public.mark_deposit_received(v_contract, 'admin');
  if (select due_at from public.contract_lots where id = v_lot) is null then raise exception 'lot 1 sans échéance'; end if;
  if (select due_at - (select clock_start_at from public.contracts where id = v_contract) from public.contract_lots where id = v_lot) <> interval '5 days' then raise exception 'échéance lot 1 <> 5 jours'; end if;
  if (select due_at from public.contract_lots where contract_id = v_contract and lot_no = 2) is not null then raise exception 'lot 2 démarré trop tôt'; end if;
  if (select status from public.invoices where id = v_inv) <> 'payee' then raise exception 'facture non payée'; end if;

  perform public.mark_lot_delivered(v_lot, 'admin');
  if (select due_at - now() from public.contract_lots where contract_id = v_contract and lot_no = 2) > interval '4 days 1 minute' then raise exception 'échéance lot 2 > 4 jours'; end if;
  if (select due_at from public.contract_lots where contract_id = v_contract and lot_no = 2) is null then raise exception 'lot 2 sans échéance'; end if;

  -- audit
  select count(*) into v_cnt from public.audit_log where entity_id = v_quote;
  if v_cnt < 3 then raise exception 'audit incomplet (%)', v_cnt; end if;

  -- commande directe
  r := public.create_order('{"name":"Acheteur","email":"buyer@example.test"}'::jsonb,
        '[{"code":"diagnostic","qty":1},{"code":"tableau-de-bord","qty":2}]'::jsonb, '{"organisation":"X"}'::jsonb,
        'fr', 'idem-key-0123456789', 'tokenhash1', 'cgv-test', '{}'::jsonb, 'Acheteur Test', 'iph', 'sig2', 50);
  if (r->>'created')::boolean is not true then raise exception 'commande non créée'; end if;
  select total_cents into v_cnt from public.orders where id = (r->>'order_id')::uuid;
  if (select total_cents from public.orders where id = (r->>'order_id')::uuid) <> (500000 + 2*1500000) * 100 then raise exception 'total commande incorrect'; end if;
  if (select total_cents from public.invoices where id = (r->>'invoice_id')::uuid) <> (500000 + 2*1500000) * 50 then raise exception 'acompte commande incorrect'; end if;
  v_order := public.create_order('{"name":"Acheteur","email":"buyer@example.test"}'::jsonb,
        '[{"code":"diagnostic","qty":1}]'::jsonb, '{}'::jsonb, 'fr', 'idem-key-0123456789', 'tokenhash2', 'cgv-test', '{}'::jsonb, 'Acheteur Test', 'iph', 'sig2', 50);
  if (v_order->>'created')::boolean is not false or v_order->>'order_id' <> r->>'order_id' then raise exception 'idempotence create_order'; end if;
  begin
    perform public.create_order('{"name":"A","email":"a@example.test"}'::jsonb, '[{"code":"pack-meal","qty":1}]'::jsonb, '{}'::jsonb, 'fr',
      'idem-key-other-01234', 'tokenhash3', 'cgv-test', '{}'::jsonb, 'A B', 'iph', 'sig', 50);
    raise exception 'forfait non commandable accepté';
  exception when sqlstate 'P0001' then null; end;

  -- RLS : anon / authenticated sans admin ne voient rien
  set local role anon;
  select count(*) into v_cnt from public.quotes;
  if v_cnt <> 0 then raise exception 'anon voit % devis', v_cnt; end if;
  select count(*) into v_cnt from public.clients;
  if v_cnt <> 0 then raise exception 'anon voit des clients'; end if;
  reset role;
  set local role authenticated;
  select count(*) into v_cnt from public.quotes;
  if v_cnt <> 0 then raise exception 'authenticated non-admin voit % devis', v_cnt; end if;
  begin perform public.accept_quote(v_quote, 'x', '{}', 50, 'x'); raise exception 'authenticated exécute accept_quote'; exception when insufficient_privilege then null; end;
  reset role;
  raise exception 'TOUS_LES_TESTS_OK';
end $t$;
