-- Prompt 3 (suite) : un client ne voit les fichiers d'un lot qu'une fois ce lot livré.
-- Avant livraison, l'administrateur peut déposer des fichiers sans que leur existence (ni leur nom) soit lisible.

drop policy "deliverable_files_own_select" on public.deliverable_files;
create policy "deliverable_files_own_select" on public.deliverable_files for select to authenticated
  using (exists (
    select 1 from public.deliverable_lots l join public.projects p on p.id = l.project_id
    where l.id = lot_id
      and l.status in ('livre', 'valide', 'a_corriger')
      and public.owns_client(p.client_id)));
