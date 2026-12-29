create table if not exists public.push_summary_preferences (
  user_id uuid primary key references auth.users(id) on delete cascade,
  weekly_enabled boolean not null default true,
  monthly_enabled boolean not null default true,
  include_income boolean not null default true,
  include_expenses boolean not null default true,
  include_net boolean not null default true,
  include_categories boolean not null default true,
  include_subcategories boolean not null default true,
  include_shared boolean not null default true,
  include_transfers boolean not null default true,
  include_loans boolean not null default true,
  include_comparison boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create table if not exists public.push_summary_deliveries (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade,
  summary_type text not null check (summary_type in ('weekly','monthly')),
  period_start date not null,
  period_end date not null,
  status text not null default 'pending' check (status in ('pending','sent')),
  sent_at timestamptz,
  created_at timestamptz not null default now(),
  unique(user_id,summary_type,period_start)
);
alter table public.push_summary_preferences enable row level security;
alter table public.push_summary_deliveries enable row level security;
drop policy if exists "Users manage own push summary preferences" on public.push_summary_preferences;
create policy "Users manage own push summary preferences" on public.push_summary_preferences
  for all using (auth.uid() = user_id) with check (auth.uid() = user_id);
