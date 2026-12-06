-- Painel de vendas: rode este arquivo inteiro no SQL Editor do Supabase (uma vez).

-- Vendas recebidas pelo webhook da Wiapy (uma linha por pagamento).
create table if not exists sales (
  id                text primary key,          -- payment.id da Wiapy
  status            text not null,             -- paid | unpaid | credit_card_declined | refunded | chargedback
  payment_method    text,                      -- pix | credit_card | boleto
  payment_type      text,                      -- payment | subscription
  amount_cents      integer not null default 0,
  fee_cents         integer not null default 0,
  orderbump_cents   integer not null default 0,
  created_at        timestamptz not null,
  updated_at        timestamptz not null,
  customer_name     text,
  customer_email    text,
  checkout_id       text,
  checkout_title    text,
  product_titles    text,
  utm_source        text,
  utm_medium        text,
  utm_campaign      text,
  utm_content       text,
  utm_term          text,
  ad_id             text,                      -- id do anúncio do Meta extraído da UTM
  fbc               text,
  fbp               text,
  raw               jsonb,
  received_at       timestamptz not null default now()
);
create index if not exists sales_created_at_idx on sales (created_at);
create index if not exists sales_ad_id_idx on sales (ad_id);

-- Métricas diárias de cada anúncio, vindas da API do Meta.
create table if not exists ad_insights (
  date               date not null,
  ad_id              text not null,
  account_id         text,
  campaign_id        text,
  campaign_name      text,
  adset_id           text,
  adset_name         text,
  ad_name            text,
  spend              numeric(12,2) not null default 0,
  impressions        integer not null default 0,
  reach              integer not null default 0,
  link_clicks        integer not null default 0,
  landing_page_views integer not null default 0,
  initiate_checkouts integer not null default 0,
  video_3s_views     integer not null default 0,
  thruplays          integer not null default 0,
  updated_at         timestamptz not null default now(),
  primary key (date, ad_id)
);

-- Dados do criativo (nome, tipo, miniatura).
create table if not exists ads (
  ad_id          text primary key,
  ad_name        text,
  adset_id       text,
  campaign_id    text,
  status         text,
  creative_type  text,                         -- video | image | carousel
  thumbnail_url  text,
  updated_at     timestamptz not null default now()
);

-- Configurações do painel (linha única, id = 1).
create table if not exists settings (
  id                         integer primary key default 1 check (id = 1),
  tax_percent                numeric(5,2) not null default 0,
  ad_tax_percent             numeric(5,2) not null default 0,
  fixed_cost_per_sale_cents  integer not null default 0,
  min_spend_to_judge         numeric(10,2) not null default 100,
  roi_pause                  numeric(8,2) not null default 0,
  roi_attention              numeric(8,2) not null default 50,
  roi_scale                  numeric(8,2) not null default 150,
  last_meta_sync_at          timestamptz,
  last_meta_sync_error       text
);
insert into settings (id) values (1) on conflict (id) do nothing;

-- Atualização (nov/2026): imposto/IOF sobre o gasto em anúncios. Seguro rodar mais de uma vez.
alter table settings add column if not exists ad_tax_percent numeric(5,2) not null default 0;

-- Atualização (nov/2026): páginas de venda. Seguro rodar mais de uma vez.
alter table ads add column if not exists link_url text;
create table if not exists pages (
  key         text primary key,               -- endereço normalizado, ex.: meusite.com/decisoes
  name        text,                           -- nome amigável
  merge_into  text,                           -- junta esta página com outra (key)
  updated_at  timestamptz not null default now()
);
create table if not exists product_pages (
  product   text primary key,                 -- nome do produto na Wiapy
  page_key  text not null                     -- página a que as vendas sem UTM desse produto pertencem
);
alter table pages enable row level security;
alter table product_pages enable row level security;

-- Atualização (dez/2026): vendas da Kiwify (plataforma de cada venda).
alter table sales add column if not exists platform text not null default 'wiapy';
create index if not exists sales_platform_idx on sales (platform);

-- Atualização (dez/2026): ciclo de escala (histórico de orçamento) e janela da Situação.
create table if not exists budget_state (
  object_id   text primary key,               -- id do conjunto (ABO) ou da campanha (CBO)
  level       text not null,                  -- adset | campaign
  name        text,
  budget      numeric(12,2),                  -- orçamento diário atual (R$)
  updated_at  timestamptz not null default now()
);
create table if not exists budget_changes (
  id          bigint generated always as identity primary key,
  object_id   text not null,
  level       text not null,
  name        text,
  changed_at  timestamptz not null default now(),
  old_budget  numeric(12,2),
  new_budget  numeric(12,2)
);
create index if not exists budget_changes_obj_idx on budget_changes (object_id, changed_at);
alter table budget_state enable row level security;
alter table budget_changes enable row level security;
alter table settings add column if not exists decision_window_days integer not null default 3;
alter table settings add column if not exists scale_wait_hours integer not null default 48;
alter table settings add column if not exists scale_step_percent numeric(5,2) not null default 20;
alter table settings add column if not exists scale_cpa_rise_percent numeric(5,2) not null default 20;

-- Atualização (dez/2026): retenção de vídeo, compras do Meta, frequência, rankings e novas regras.
alter table ad_insights add column if not exists video_p25 integer not null default 0;
alter table ad_insights add column if not exists video_p50 integer not null default 0;
alter table ad_insights add column if not exists video_p75 integer not null default 0;
alter table ad_insights add column if not exists video_p100 integer not null default 0;
alter table ad_insights add column if not exists video_plays integer not null default 0;
alter table ad_insights add column if not exists video_avg_time numeric(8,2) not null default 0;
alter table ad_insights add column if not exists meta_purchases integer not null default 0;
alter table ads add column if not exists reach_7d integer;
alter table ads add column if not exists frequency_7d numeric(6,2);
alter table ads add column if not exists quality_ranking text;
alter table ads add column if not exists engagement_ranking text;
alter table ads add column if not exists conversion_ranking text;
alter table settings add column if not exists min_sales_to_scale integer not null default 3;
alter table settings add column if not exists frequency_alert numeric(5,2) not null default 3;

-- Atualização (nov/2026): minerador de ofertas. Seguro rodar mais de uma vez.
-- Ofertas enviadas pelo minerador (no PC) ao fim de cada rodada.
create table if not exists minerador_ofertas (
  id             text primary key,             -- id da oferta no minerador
  nota           integer not null default 0,
  faixa          text,
  anunciante     text,
  page_id        text,
  dias           integer,
  anuncios       integer,
  dados          jsonb not null,               -- oferta completa, com a análise
  primeira_vez   timestamptz,
  atualizado_em  timestamptz not null default now()
);
-- Suas marcações no painel. O modelador lê só as "potencial".
create table if not exists minerador_marcacoes (
  oferta_id      text primary key,
  status         text not null check (status in ('potencial', 'modelada', 'descartada')),
  atualizado_em  timestamptz not null default now()
);
-- Anunciantes bloqueados no painel (esconde todas as ofertas deles).
create table if not exists minerador_bloqueios (
  page_id        text primary key,
  anunciante     text,
  atualizado_em  timestamptz not null default now()
);
-- Informações da última rodada enviada (linha única).
create table if not exists minerador_meta (
  id             integer primary key default 1 check (id = 1),
  ultima_rodada  jsonb,
  enviado_em     timestamptz
);
alter table minerador_ofertas enable row level security;
alter table minerador_marcacoes enable row level security;
alter table minerador_bloqueios enable row level security;
alter table minerador_meta enable row level security;

-- Segurança: o painel acessa o banco só pelo servidor (service role).
-- Bloqueia qualquer acesso público pela chave anon.
alter table sales enable row level security;
alter table ad_insights enable row level security;
alter table ads enable row level security;
alter table settings enable row level security;
