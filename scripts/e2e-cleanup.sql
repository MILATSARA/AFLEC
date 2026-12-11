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

delete from public.audit_log where entity_id in (select id from _q union select id from _o union select id from _k union select id from _i);
delete from public.documents where client_id in (select id from _c);
delete from public.invoice_lines where invoice_id in (select id from _i);
delete from public.invoices where id in (select id from _i);
delete from public.contract_lots where contract_id in (select id from _k);
delete from public.contracts where id in (select id from _k);
delete from public.order_items where order_id in (select id from _o);
delete from public.order_inputs where order_id in (select id from _o);
delete from public.orders where id in (select id from _o);
delete from public.quote_items where quote_id in (select id from _q);
delete from public.quotes where id in (select id from _q);
delete from public.clients where id in (select id from _c);

delete from public.cart_items where cart_id in (select id from public.carts where created_at >= '__SINCE__'::timestamptz);
delete from public.carts where created_at >= '__SINCE__'::timestamptz;

delete from public.doc_counters
 where not exists (select 1 from public.quotes)
   and not exists (select 1 from public.orders)
   and not exists (select 1 from public.invoices)
   and not exists (select 1 from public.contracts);
commit;
select (select count(*) from public.clients) as clients, (select count(*) from public.quotes) as quotes,
       (select count(*) from public.orders) as orders, (select count(*) from public.invoices) as invoices,
       (select count(*) from public.carts) as carts, (select count(*) from public.doc_counters) as counters;
