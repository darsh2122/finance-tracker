-- Ensure every existing and future auth user has push summary preferences.
-- Existing user choices are preserved by ON CONFLICT DO NOTHING.

insert into public.push_summary_preferences (user_id)
select id
from auth.users
on conflict (user_id) do nothing;

create or replace function public.create_default_push_summary_preferences()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.push_summary_preferences (user_id)
  values (new.id)
  on conflict (user_id) do nothing;

  return new;
end;
$$;

drop trigger if exists on_auth_user_created_push_summary_preferences on auth.users;

create trigger on_auth_user_created_push_summary_preferences
after insert on auth.users
for each row
execute function public.create_default_push_summary_preferences();

-- Keep the function callable only by the database trigger owner.
revoke all on function public.create_default_push_summary_preferences() from public, anon, authenticated;
