-- Prompt 1 : suivi de l'envoi du jeton de confirmation (expiration + limite par adresse).
-- Le jeton n'est jamais stocké en clair (token_hash) ; token_sent_at sert à l'expirer
-- et à ne pas renvoyer d'e-mail de confirmation trop souvent à la même adresse.

alter table public.newsletter_subscribers
  add column if not exists token_sent_at timestamptz;

create index if not exists subscribers_token_hash_idx
  on public.newsletter_subscribers (token_hash)
  where token_hash is not null;
