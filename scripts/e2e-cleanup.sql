-- Nettoyage des données créées par les tests E2E (adresses @example.test, jamais livrables).
-- Les triggers d'immutabilité (devis envoyé, contrat signé, facture émise) interdisent volontairement
-- la suppression via l'API : on les neutralise ici, dans une transaction, pour les seules lignes de test.
-- Les compteurs de numérotation sont remis à zéro uniquement si plus aucun document n'existe.
-- Paramètre : :since (date ISO) remplacé par scripts/e2e-local.mjs ; bornes des paniers créés pendant le test.
begin;
set local session_replication_role = replica;

create temp table _c on commit drop as
  select id from public.clients where lower(email) like '%@example.test';
create temp table _q on commit drop as select id from public.quotes where client_id in (select id from _c);
create temp table _o on commit drop as select id from public.orders where client_id in (select id from _c);
create temp table _k on commit drop as select id from public.contracts where client_id in (select id from _c);
create temp table _i on commit drop as select id from public.invoices where client_id in (select id from _c);
create temp table _p on commit drop as select id from public.projects where client_id in (select id from _c);
create temp table _l on commit drop as select id from public.deliverable_lots where project_id in (select id from _p);
create temp table _s on commit drop as select id from public.subscriptions where client_id in (select id from _c);
create temp table _r on commit drop as select id from public.subscription_reports where subscription_id in (select id from _s);
-- Boutique : droits de téléchargement des commandes de test et des inscriptions de test (adresses @example.test).
create temp table _g on commit drop as
  select id from public.download_grants
   where order_id in (select id from _o)
      or signup_id in (select id from public.lead_magnet_signups where lower(email) like '%@example.test');

delete from public.audit_log where entity_id in (
  select id from _q union select id from _o union select id from _k union select id from _i
  union select id from _p union select id from _l union select id from _s union select id from _r
  union select id from public.payments where invoice_id in (select id from _i));
delete from public.payments where invoice_id in (select id from _i);
-- Rapports d'abonnement : fichiers du stockage privé (préfixe = identifiant de l'abonnement), puis lignes.
delete from storage.objects where bucket_id = 'reports' and split_part(name, '/', 1) in (select id::text from _s);
delete from public.subscription_reports where id in (select id from _r);
-- Boutique : droits, inscriptions de test, fichiers des produits d'essai (code « e2e-… ») dans le stockage privé.
delete from public.download_grants where id in (select id from _g);
delete from public.lead_magnet_signups where lower(email) like '%@example.test';
delete from storage.objects where bucket_id = 'products'
   and split_part(name, '/', 1) in (select id::text from public.products where slug like 'e2e-%');
delete from public.messages where project_id in (select id from _p);
delete from public.deliverable_files where lot_id in (select id from _l);
delete from public.deliverable_lots where id in (select id from _l);
delete from public.projects where id in (select id from _p);
delete from public.notification_log where to_email like '%@example.test';
delete from public.webhook_events where event_id like 'e2e-%';
-- Comptes de connexion factices des tests (adresses @example.test) : dépendances d'abord, la table des comptes en dernier.
delete from public.admins where user_id in (select id from auth.users where email like '%@example.test');
delete from public.profiles where user_id in (select id from auth.users where email like '%@example.test');
delete from auth.identities where user_id in (select id from auth.users where email like '%@example.test');
delete from auth.sessions where user_id in (select id from auth.users where email like '%@example.test');
delete from auth.refresh_tokens where user_id::uuid in (select id from auth.users where email like '%@example.test');
delete from auth.users where email like '%@example.test';
delete from public.documents where client_id in (select id from _c);
delete from public.invoice_lines where invoice_id in (select id from _i);
delete from public.invoices where id in (select id from _i);
delete from public.subscriptions where id in (select id from _s);
delete from public.contract_lots where contract_id in (select id from _k);
delete from public.contracts where id in (select id from _k);
delete from public.order_items where order_id in (select id from _o);
delete from public.order_inputs where order_id in (select id from _o);
delete from public.orders where id in (select id from _o);
delete from public.products where slug like 'e2e-%';
delete from public.quote_items where quote_id in (select id from _q);
delete from public.quotes where id in (select id from _q);
delete from public.clients where id in (select id from _c);

delete from public.cart_products where cart_id in (select id from public.carts where created_at >= '__SINCE__'::timestamptz);
delete from public.cart_items where cart_id in (select id from public.carts where created_at >= '__SINCE__'::timestamptz);
delete from public.carts where created_at >= '__SINCE__'::timestamptz;

delete from public.doc_counters
 where not exists (select 1 from public.quotes)
   and not exists (select 1 from public.orders)
   and not exists (select 1 from public.invoices)
   and not exists (select 1 from public.contracts)
   and not exists (select 1 from public.subscriptions);
commit;
select (select count(*) from auth.users where email like '%@example.test') as test_users, (select count(*) from public.projects) as projects,
       (select count(*) from public.payments) as payments, (select count(*) from public.clients) as clients, (select count(*) from public.quotes) as quotes,
       (select count(*) from public.orders) as orders, (select count(*) from public.invoices) as invoices,
       (select count(*) from public.carts) as carts, (select count(*) from public.doc_counters) as counters,
       (select count(*) from public.subscriptions) as subscriptions, (select count(*) from public.subscription_reports) as reports,
       (select count(*) from public.products) as products, (select count(*) from public.download_grants) as grants,
       (select count(*) from public.lead_magnet_signups) as signups;
