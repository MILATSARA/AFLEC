-- Tests d'intégration SQL du Prompt 5 : boutique unifiée (produits numériques, panier mixte, droits de téléchargement,
-- aimants à prospects, sécurité par ligne, bucket privé).
--
-- Tout s'exécute dans UN bloc qui se termine par une exception : la transaction est annulée, aucune donnée
-- ne reste en base. Le résultat se lit dans le message d'erreur final : « TESTS_OK: n assertions » ou « FAIL: ... ».
-- Le temps est simulé en passant `p_now` à consume_download et renew_download_grant.
-- Lancement : node scripts/db-tests.mjs

do $test$
declare
  n int := 0;
  cnt int;
  v_text text;
  v_num bigint;
  v_status text;
  r jsonb;
  now0 timestamptz := now();
  pid_paid uuid; pid_two uuid; pid_free uuid; pid_off uuid;
  o1 jsonb; o2 jsonb; o3 jsonb; o4 jsonb;
  ord1 uuid; ord2 uuid; ord3 uuid;
  inv1 uuid; inv2 uuid; inv3 uuid; inv4 uuid;
  con2 uuid; con3 uuid;
  g1 uuid := gen_random_uuid(); g2 uuid := gen_random_uuid(); g3 uuid := gen_random_uuid();
  sg uuid := gen_random_uuid();
  signup uuid;
  user_a uuid := gen_random_uuid();
  user_b uuid := gen_random_uuid();
  key1 text := 'shop-key-1-' || gen_random_uuid()::text;
  key2 text := 'shop-key-2-' || gen_random_uuid()::text;
  key3 text := 'shop-key-3-' || gen_random_uuid()::text;
  key4 text := 'shop-key-4-' || gen_random_uuid()::text;
  body jsonb := '{"reference":"__ORDER_NUMBER__","locale":"fr","version":"test","depositCents":0}'::jsonb;
  files2 jsonb := '[{"path":"p/a.xlsx","name":"a.xlsx","size":10},{"path":"p/b.pdf","name":"b.pdf","size":20}]'::jsonb;
begin
  -- ---------------------------------------------------------------------------------------------------
  -- 0. Fondations : produit de démonstration masqué, bucket privé, RLS partout, vue du catalogue
  -- ---------------------------------------------------------------------------------------------------
  select count(*) into cnt from public.products where slug = 'produit-demonstration' and active = false;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 0a: produit de démonstration absent ou actif' using errcode = 'XX001'; end if;
  select count(*) into cnt from public.products where active;
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 0b: % produit(s) actif(s) livré(s) par défaut (aucun faux produit attendu)', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from storage.buckets where id = 'products' and public = false;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 0c: bucket products absent ou public' using errcode = 'XX001'; end if;
  select count(*) into cnt from pg_policies where schemaname = 'storage' and tablename = 'objects' and (qual ilike '%products%' or with_check ilike '%products%');
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 0d: % politique(s) de stockage touchent le bucket products', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from pg_tables where schemaname = 'public' and tablename in ('products', 'cart_products', 'lead_magnet_signups', 'download_grants') and rowsecurity;
  n := n + 1; if cnt <> 4 then raise exception 'FAIL 0e: RLS manquante sur % table(s) de la boutique', 4 - cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.catalog_items where item_type = 'forfait' and slug = 'diagnostic';
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 0f: forfait absent de la vue du catalogue' using errcode = 'XX001'; end if;
  select count(*) into cnt from public.catalog_items where slug = 'abonnement';
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 0g: le forfait technique « abonnement » ne doit pas doubler la formule' using errcode = 'XX001'; end if;
  select count(*) into cnt from public.catalog_items where item_type = 'abonnement' and billing_interval is not null;
  n := n + 1; if cnt < 1 then raise exception 'FAIL 0h: formule d''abonnement absente de la vue ou sans durée' using errcode = 'XX001'; end if;

  -- Produits d'essai
  insert into public.products (slug, kind, title, description, price_mga, files, active, sectors)
  values ('t-paid', 'payant', '{"fr":"Modèle payant"}', '{}', 20000, files2, true, '{agriculture}') returning id into pid_paid;
  insert into public.products (slug, kind, title, description, price_mga, files, active)
  values ('t-two', 'payant', '{"fr":"Second modèle"}', '{}', 5000, '[{"path":"p/c.xlsx","name":"c.xlsx","size":5}]'::jsonb, true) returning id into pid_two;
  insert into public.products (slug, kind, title, description, files, active)
  values ('t-free', 'gratuit', '{"fr":"Guide gratuit"}', '{}', '[{"path":"p/g.pdf","name":"g.pdf","size":5}]'::jsonb, true) returning id into pid_free;
  insert into public.products (slug, kind, title, description, price_mga, files, active)
  values ('t-off', 'payant', '{"fr":"Masqué"}', '{}', 1000, '[{"path":"p/x.pdf","name":"x.pdf","size":5}]'::jsonb, false) returning id into pid_off;

  -- Contraintes des produits
  begin
    insert into public.products (slug, kind, title, price_mga, files, active) values ('t-bad1', 'payant', '{"fr":"x"}', 1000, '[]'::jsonb, true);
    raise exception 'FAIL 1a: produit actif sans fichier accepté' using errcode = 'XX001';
  exception when check_violation then n := n + 1; end;
  begin
    insert into public.products (slug, kind, title, files) values ('t-bad2', 'payant', '{"fr":"x"}', '[]'::jsonb);
    raise exception 'FAIL 1b: produit payant sans prix accepté' using errcode = 'XX001';
  exception when check_violation then n := n + 1; end;
  begin
    insert into public.products (slug, kind, title, price_mga, files) values ('t-bad3', 'gratuit', '{"fr":"x"}', 100, '[]'::jsonb);
    raise exception 'FAIL 1c: produit gratuit avec prix accepté' using errcode = 'XX001';
  exception when check_violation then n := n + 1; end;
  begin
    insert into public.products (slug, kind, title, price_mga, files) values ('T Bad 4', 'payant', '{"fr":"x"}', 100, '[]'::jsonb);
    raise exception 'FAIL 1d: slug invalide accepté' using errcode = 'XX001';
  exception when check_violation then n := n + 1; end;

  -- ---------------------------------------------------------------------------------------------------
  -- 2. Commande de produits seuls : facture « boutique », prix recalculé, idempotence
  -- ---------------------------------------------------------------------------------------------------
  o1 := public.create_product_order(
    '{"name":"Shop A","email":"shop-a@example.test"}'::jsonb, '[{"slug":"t-paid"},{"slug":"t-two"}]'::jsonb,
    'fr', key1, 'tok-' || key1, 'boutique-1', 'Shop A', 'iphash-a', 2500000);
  ord1 := (o1 ->> 'order_id')::uuid; inv1 := (o1 ->> 'invoice_id')::uuid;
  n := n + 1; if (o1 ->> 'created')::boolean is not true then raise exception 'FAIL 2a: commande non créée' using errcode = 'XX001'; end if;
  select status, total_cents, terms_version into v_status, v_num, v_text from public.orders where id = ord1;
  n := n + 1; if v_status <> 'en_attente_paiement' or v_num <> 2500000 or v_text <> 'boutique-1' then
    raise exception 'FAIL 2b: commande % % %', v_status, v_num, v_text using errcode = 'XX001'; end if;
  select status, kind, total_cents into v_status, v_text, v_num from public.invoices where id = inv1;
  n := n + 1; if v_status <> 'emise' or v_text <> 'boutique' or v_num <> 2500000 then
    raise exception 'FAIL 2c: facture % % %', v_status, v_text, v_num using errcode = 'XX001'; end if;
  select count(*) into cnt from public.invoice_lines where invoice_id = inv1;
  n := n + 1; if cnt <> 2 then raise exception 'FAIL 2d: % ligne(s) de facture au lieu de 2', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.order_items where order_id = ord1 and product_id is not null and service_id is null and delivery_days is null;
  n := n + 1; if cnt <> 2 then raise exception 'FAIL 2e: lignes de produit mal formées (%)', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.contracts where order_id = ord1;
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 2f: un contrat a été créé pour des produits seuls' using errcode = 'XX001'; end if;

  r := public.create_product_order(
    '{"name":"Shop A","email":"shop-a@example.test"}'::jsonb, '[{"slug":"t-paid"},{"slug":"t-two"}]'::jsonb,
    'fr', key1, 'tok-' || key1, 'boutique-1', 'Shop A', 'iphash-a', 2500000);
  n := n + 1; if (r ->> 'created')::boolean or (r ->> 'order_id')::uuid <> ord1 or (r ->> 'invoice_id')::uuid <> inv1 then
    raise exception 'FAIL 2g: la même clé crée une seconde commande' using errcode = 'XX001'; end if;
  select count(*) into cnt from public.invoices where order_id = ord1;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 2h: % factures après rejeu', cnt using errcode = 'XX001'; end if;

  begin
    perform public.create_product_order('{"name":"X","email":"x@example.test"}'::jsonb, '[{"slug":"t-paid"}]'::jsonb, 'fr', key2, 'tok-' || key2, 'b', 'X Y', 'ip', 1);
    raise exception 'FAIL 2i: prix périmé accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin
    perform public.create_product_order('{"name":"X","email":"x@example.test"}'::jsonb, '[{"slug":"t-off"}]'::jsonb, 'fr', key2, 'tok-' || key2, 'b', 'X Y', 'ip', null);
    raise exception 'FAIL 2j: produit masqué commandable' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin
    perform public.create_product_order('{"name":"X","email":"x@example.test"}'::jsonb, '[{"slug":"t-free"}]'::jsonb, 'fr', key2, 'tok-' || key2, 'b', 'X Y', 'ip', null);
    raise exception 'FAIL 2k: produit gratuit commandable' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin
    perform public.create_product_order('{"name":"X","email":"x@example.test"}'::jsonb, '[{"slug":"t-paid"},{"slug":"t-paid"}]'::jsonb, 'fr', key2, 'tok-' || key2, 'b', 'X Y', 'ip', null);
    raise exception 'FAIL 2l: produit en double accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin
    perform public.create_product_order('{"name":"X","email":"pas-un-mail"}'::jsonb, '[{"slug":"t-paid"}]'::jsonb, 'fr', key2, 'tok-' || key2, 'b', 'X Y', 'ip', null);
    raise exception 'FAIL 2m: e-mail invalide accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin
    perform public.create_product_order('{"name":"X","email":"x@example.test"}'::jsonb, '[]'::jsonb, 'fr', key2, 'tok-' || key2, 'b', 'X Y', 'ip', null);
    raise exception 'FAIL 2n: panier vide accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;

  -- ---------------------------------------------------------------------------------------------------
  -- 3. Encaissement : la commande passe à « payée », l'opération est idempotente
  -- ---------------------------------------------------------------------------------------------------
  perform public.mark_invoice_paid(inv1, 'test');
  perform public.mark_invoice_paid(inv1, 'test');
  select status into v_status from public.orders where id = ord1;
  n := n + 1; if v_status <> 'paye' then raise exception 'FAIL 3a: commande % après paiement', v_status using errcode = 'XX001'; end if;
  select status into v_status from public.invoices where id = inv1;
  n := n + 1; if v_status <> 'payee' then raise exception 'FAIL 3b: facture %', v_status using errcode = 'XX001'; end if;

  -- ---------------------------------------------------------------------------------------------------
  -- 4. Droits de téléchargement : jeton, expiration, plafond, commande réglée, renouvellement limité
  -- ---------------------------------------------------------------------------------------------------
  begin
    insert into public.download_grants (order_id, product_id, token_hash, expires_at) values (null, pid_paid, 'h', now() + interval '1 day');
    raise exception 'FAIL 4a: droit sans commande ni inscription accepté' using errcode = 'XX001';
  exception when check_violation then n := n + 1; end;

  insert into public.download_grants (id, order_id, product_id, token_hash, expires_at, max_downloads)
  values (g1, ord1, pid_paid, 'hash-g1', now0 + interval '30 days', 3);
  begin
    insert into public.download_grants (order_id, product_id, token_hash, expires_at) values (ord1, pid_paid, 'autre', now0 + interval '30 days');
    raise exception 'FAIL 4b: deux droits pour le même (commande, produit)' using errcode = 'XX001';
  exception when unique_violation then n := n + 1; end;

  r := public.consume_download(g1, 'hash-g1', 0, now0);
  n := n + 1; if r ->> 'path' <> 'p/a.xlsx' or (r ->> 'remaining')::int <> 2 then raise exception 'FAIL 4c: téléchargement % ', r using errcode = 'XX001'; end if;
  r := public.consume_download(g1, 'hash-g1', 1, now0);
  n := n + 1; if r ->> 'path' <> 'p/b.pdf' then raise exception 'FAIL 4d: second fichier %', r using errcode = 'XX001'; end if;
  begin
    perform public.consume_download(g1, 'mauvais-jeton', 0, now0);
    raise exception 'FAIL 4e: mauvais jeton accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin
    perform public.consume_download(g1, 'hash-g1', 7, now0);
    raise exception 'FAIL 4f: fichier inexistant accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  select used into cnt from public.download_grants where id = g1;
  n := n + 1; if cnt <> 2 then raise exception 'FAIL 4g: compteur % (2 attendu : les refus ne comptent pas)', cnt using errcode = 'XX001'; end if;
  perform public.consume_download(g1, 'hash-g1', 0, now0);
  begin
    perform public.consume_download(g1, 'hash-g1', 0, now0);
    raise exception 'FAIL 4h: lien épuisé accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then
    get stacked diagnostics v_text = message_text;
    n := n + 1; if v_text not like '%épuisés%' then raise exception 'FAIL 4h2: message %', v_text using errcode = 'XX001'; end if;
  end;
  begin
    perform public.consume_download(g1, 'hash-g1', 0, now0 + interval '31 days');
    raise exception 'FAIL 4i: lien expiré accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;

  -- Renouvellement : compteur remis à zéro, trois fois au plus
  r := public.renew_download_grant(g1, 'client', 30, now0 + interval '31 days');
  select used, renewals into cnt, v_num from public.download_grants where id = g1;
  n := n + 1; if cnt <> 0 or v_num <> 1 then raise exception 'FAIL 4j: renouvellement used=% renewals=%', cnt, v_num using errcode = 'XX001'; end if;
  perform public.consume_download(g1, 'hash-g1', 0, now0 + interval '32 days');
  n := n + 1;
  perform public.renew_download_grant(g1, 'client');
  perform public.renew_download_grant(g1, 'client');
  begin
    perform public.renew_download_grant(g1, 'client');
    raise exception 'FAIL 4k: quatrième renouvellement accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;

  -- Une commande non réglée ne donne aucun droit de télécharger, même avec un droit créé par erreur
  o2 := public.create_product_order('{"name":"Shop B","email":"shop-b@example.test"}'::jsonb, '[{"slug":"t-two"}]'::jsonb, 'fr', key3, 'tok-' || key3, 'boutique-1', 'Shop B', 'iphash-b', 500000);
  ord2 := (o2 ->> 'order_id')::uuid; inv2 := (o2 ->> 'invoice_id')::uuid;
  insert into public.download_grants (id, order_id, product_id, token_hash, expires_at) values (g2, ord2, pid_two, 'hash-g2', now0 + interval '30 days');
  begin
    perform public.consume_download(g2, 'hash-g2', 0, now0);
    raise exception 'FAIL 4l: téléchargement d''une commande non réglée accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then
    get stacked diagnostics v_text = message_text;
    n := n + 1; if v_text not like '%non réglée%' then raise exception 'FAIL 4l2: message %', v_text using errcode = 'XX001'; end if;
  end;
  begin
    perform public.renew_download_grant(g2, 'client');
    raise exception 'FAIL 4m: renouvellement d''une commande non réglée accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;

  -- ---------------------------------------------------------------------------------------------------
  -- 5. Ressource gratuite : double consentement, une inscription par (e-mail, produit), droit lié à l'inscription
  -- ---------------------------------------------------------------------------------------------------
  begin
    insert into public.lead_magnet_signups (email, product_id, consent) values ('lead@example.test', pid_free, false);
    raise exception 'FAIL 5a: inscription sans consentement acceptée' using errcode = 'XX001';
  exception when check_violation then n := n + 1; end;
  begin
    insert into public.lead_magnet_signups (email, product_id, consent) values ('Lead@Example.test', pid_free, true);
    raise exception 'FAIL 5b: e-mail non normalisé accepté' using errcode = 'XX001';
  exception when check_violation then n := n + 1; end;
  insert into public.lead_magnet_signups (id, email, product_id, consent, token_hash, token_sent_at)
  values (sg, 'lead@example.test', pid_free, true, 'sg-token', now0) returning id into signup;
  begin
    insert into public.lead_magnet_signups (email, product_id, consent) values ('lead@example.test', pid_free, true);
    raise exception 'FAIL 5c: doublon (e-mail, produit) accepté' using errcode = 'XX001';
  exception when unique_violation then n := n + 1; end;

  insert into public.download_grants (id, signup_id, product_id, token_hash, expires_at, max_downloads)
  values (g3, signup, pid_free, 'hash-g3', now0 + interval '30 days', 5);
  begin
    perform public.consume_download(g3, 'hash-g3', 0, now0);
    raise exception 'FAIL 5d: téléchargement avant confirmation accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  update public.lead_magnet_signups set confirmed_at = now0, token_hash = null where id = signup;
  r := public.consume_download(g3, 'hash-g3', 0, now0);
  n := n + 1; if r ->> 'path' <> 'p/g.pdf' then raise exception 'FAIL 5e: %', r using errcode = 'XX001'; end if;

  -- ---------------------------------------------------------------------------------------------------
  -- 6. Panier mixte : une seule facture (acompte des forfaits + produits en totalité), solde sur les forfaits seuls
  -- ---------------------------------------------------------------------------------------------------
  -- Ancien appel à 12 paramètres : toujours valide, sans produit
  o3 := public.create_order('{"name":"Mixte","email":"mixte@example.test"}'::jsonb, '[{"code":"diagnostic","qty":1}]'::jsonb, '{}'::jsonb,
    'fr', key4, 'tok-' || key4, 'test', body, 'Mixte', 'iphash-m', 50, null);
  select total_cents into v_num from public.invoices where id = (o3 ->> 'invoice_id')::uuid;
  n := n + 1; if v_num <> 25000000 then raise exception 'FAIL 6a: acompte sans produit % (25 000 000 attendus)', v_num using errcode = 'XX001'; end if;

  o4 := public.create_order('{"name":"Mixte 2","email":"mixte2@example.test"}'::jsonb, '[{"code":"diagnostic","qty":1}]'::jsonb, '{}'::jsonb,
    'fr', key4 || 'b', 'tok-' || key4 || 'b', 'test', body, 'Mixte 2', 'iphash-m', 50, 52500000, '[{"slug":"t-paid"},{"slug":"t-two"}]'::jsonb);
  ord3 := (o4 ->> 'order_id')::uuid; inv3 := (o4 ->> 'invoice_id')::uuid; con3 := (o4 ->> 'contract_id')::uuid;
  select total_cents into v_num from public.orders where id = ord3;
  n := n + 1; if v_num <> 52500000 then raise exception 'FAIL 6b: total de commande % (52 500 000 attendus)', v_num using errcode = 'XX001'; end if;
  select total_cents, kind into v_num, v_text from public.invoices where id = inv3;
  n := n + 1; if v_num <> 27500000 or v_text <> 'acompte' then raise exception 'FAIL 6c: facture unique % % (27 500 000 acompte attendus)', v_num, v_text using errcode = 'XX001'; end if;
  select count(*) into cnt from public.invoices where order_id = ord3;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 6d: % factures pour un panier mixte', cnt using errcode = 'XX001'; end if;
  select count(*) into cnt from public.invoice_lines where invoice_id = inv3;
  n := n + 1; if cnt <> 3 then raise exception 'FAIL 6e: % lignes (acompte + 2 produits attendus)', cnt using errcode = 'XX001'; end if;
  select coalesce(sum(unit_price_cents * qty), 0) into v_num from public.invoice_lines where invoice_id = inv3;
  n := n + 1; if v_num <> 27500000 then raise exception 'FAIL 6f: lignes % ≠ total de facture', v_num using errcode = 'XX001'; end if;
  select count(*) into cnt from public.contract_lots where contract_id = con3;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 6g: % lot(s) de contrat (un par forfait, aucun pour les produits)', cnt using errcode = 'XX001'; end if;
  begin
    perform public.create_order('{"name":"M","email":"m3@example.test"}'::jsonb, '[{"code":"diagnostic","qty":1}]'::jsonb, '{}'::jsonb,
      'fr', key4 || 'c', 'tok-' || key4 || 'c', 'test', body, 'M 3', 'iphash-m', 50, 50000000, '[{"slug":"t-paid"}]'::jsonb);
    raise exception 'FAIL 6h: total périmé accepté' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;
  begin
    perform public.create_order('{"name":"M","email":"m3@example.test"}'::jsonb, '[{"code":"diagnostic","qty":1}]'::jsonb, '{}'::jsonb,
      'fr', key4 || 'd', 'tok-' || key4 || 'd', 'test', body, 'M 3', 'iphash-m', 50, null, '[{"slug":"t-off"}]'::jsonb);
    raise exception 'FAIL 6i: produit masqué accepté dans un panier mixte' using errcode = 'XX001';
  exception when sqlstate 'P0001' then n := n + 1; end;

  -- Paiement de la facture unique : acompte reçu, projet démarré, produits livrables ; solde = forfaits seuls
  perform public.mark_deposit_received(con3, 'test');
  perform public.mark_invoice_paid(inv3, 'test');
  select status into v_status from public.orders where id = ord3;
  n := n + 1; if v_status <> 'en_cours' then raise exception 'FAIL 6j: commande % après acompte', v_status using errcode = 'XX001'; end if;
  perform public.issue_balance_invoice(con3, 'test');
  select total_cents into v_num from public.invoices where contract_id = con3 and kind = 'solde';
  n := n + 1; if v_num <> 25000000 then raise exception 'FAIL 6k: solde % (25 000 000 attendus : forfaits seuls)', v_num using errcode = 'XX001'; end if;
  n := n + 1;
  r := jsonb_build_object('rejeu', public.issue_balance_invoice(con3, 'test'));
  select count(*) into cnt from public.invoices where contract_id = con3 and kind = 'solde';
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 6l: % factures de solde après rejeu', cnt using errcode = 'XX001'; end if;

  -- ---------------------------------------------------------------------------------------------------
  -- 7. Sécurité par ligne : chacun ne voit que ses droits ; jetons, fichiers et inscrits jamais lisibles par l'API
  -- ---------------------------------------------------------------------------------------------------
  insert into auth.users (id, aud, role, email, email_confirmed_at, created_at, updated_at)
  values (user_a, 'authenticated', 'authenticated', 'shop-a@example.test', now(), now(), now()),
         (user_b, 'authenticated', 'authenticated', 'shop-b@example.test', now(), now(), now());
  perform public.link_client_to_user(user_a, 'shop-a@example.test');
  perform public.link_client_to_user(user_b, 'shop-b@example.test');
  perform public.mark_invoice_paid(inv2, 'test');

  perform set_config('request.jwt.claims', json_build_object('sub', user_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into cnt from public.download_grants;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 7a: A voit % droit(s) au lieu d''un seul (le sien)', cnt; end if;
  select count(*) into cnt from public.download_grants where id in (g2, g3);
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 7b: A voit le droit d''un autre acheteur ou une inscription'; end if;
  begin
    perform token_hash from public.download_grants;
    raise exception 'FAIL 7c: A lit l''empreinte du jeton';
  exception when insufficient_privilege then n := n + 1; end;
  begin
    perform files from public.products;
    raise exception 'FAIL 7d: A lit la liste des fichiers d''un produit';
  exception when insufficient_privilege then n := n + 1; end;
  select count(*) into cnt from public.lead_magnet_signups;
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 7e: A lit % inscrit(s)', cnt; end if;
  begin
    perform token_hash from public.lead_magnet_signups;
    raise exception 'FAIL 7f: A lit les empreintes de jetons des inscrits';
  exception when insufficient_privilege then n := n + 1; end;
  select count(*) into cnt from public.products where slug = 't-off';
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 7g: A voit un produit masqué'; end if;
  reset role;

  perform set_config('request.jwt.claims', json_build_object('sub', user_b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select count(*) into cnt from public.download_grants;
  n := n + 1; if cnt <> 1 then raise exception 'FAIL 7h: B voit % droit(s) au lieu d''un seul', cnt; end if;
  select count(*) into cnt from public.download_grants where id = g1;
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 7i: B voit le droit de A'; end if;
  reset role;

  perform set_config('request.jwt.claims', '{"role":"anon"}', true);
  set local role anon;
  select count(*) into cnt from public.products where slug in ('t-paid', 't-two', 't-free');
  n := n + 1; if cnt <> 3 then raise exception 'FAIL 7j: anon lit % fiche(s) publique(s) sur 3', cnt; end if;
  select count(*) into cnt from public.products where slug = 't-off';
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 7k: anon lit un produit masqué'; end if;
  begin
    perform files from public.products;
    raise exception 'FAIL 7l: anon lit la liste des fichiers';
  exception when insufficient_privilege then n := n + 1; end;
  begin
    perform 1 from public.download_grants;
    raise exception 'FAIL 7m: anon lit les droits de téléchargement';
  exception when insufficient_privilege then n := n + 1; end;
  begin
    perform 1 from public.lead_magnet_signups;
    raise exception 'FAIL 7n: anon lit les inscrits';
  exception when insufficient_privilege then n := n + 1; end;
  select count(*) into cnt from public.catalog_items where slug in ('t-paid', 't-two', 't-free') and item_type = 'produit';
  n := n + 1; if cnt <> 3 then raise exception 'FAIL 7o: anon voit % produit(s) actif(s) dans le catalogue sur 3', cnt; end if;
  select count(*) into cnt from public.catalog_items where slug = 't-off';
  n := n + 1; if cnt <> 0 then raise exception 'FAIL 7p: le catalogue public montre un produit masqué'; end if;
  begin
    perform public.consume_download(g1, 'hash-g1', 0, now0);
    raise exception 'FAIL 7q: anon appelle consume_download';
  exception when insufficient_privilege then n := n + 1; end;
  begin
    perform public.create_product_order('{"name":"X","email":"x@example.test"}'::jsonb, '[{"slug":"t-paid"}]'::jsonb, 'fr', 'abcdefghijklmnopqrstuv', 'h', 'b', 'X Y', 'ip', null);
    raise exception 'FAIL 7r: anon appelle create_product_order';
  exception when insufficient_privilege then n := n + 1; end;
  reset role;

  raise exception 'TESTS_OK: % assertions', n;
end
$test$;
