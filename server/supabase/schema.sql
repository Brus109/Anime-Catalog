create extension if not exists pgcrypto;

create table if not exists public.profiles (
    id uuid primary key references auth.users(id) on delete cascade,
    email text unique,
    display_name text,
    avatar_url text,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now()
);

create table if not exists public.watchlists (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    name text not null,
    description text,
    is_default boolean not null default false,
    created_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint watchlists_name_length check (char_length(name) between 2 and 60)
);

create unique index if not exists watchlists_one_default_per_user
    on public.watchlists (user_id)
    where is_default = true;

create table if not exists public.watchlist_items (
    id uuid primary key default gen_random_uuid(),
    watchlist_id uuid not null references public.watchlists(id) on delete cascade,
    mal_id bigint not null,
    anime_title text not null,
    anime_image text,
    user_status text not null default 'plan_to_watch',
    personal_score numeric(3,1),
    notes text,
    added_at timestamptz not null default now(),
    updated_at timestamptz not null default now(),
    constraint watchlist_items_status_check check (
        user_status in ('plan_to_watch', 'watching', 'completed', 'on_hold', 'dropped')
    ),
    constraint watchlist_items_score_check check (
        personal_score is null or (personal_score >= 0 and personal_score <= 10)
    ),
    constraint watchlist_items_unique unique (watchlist_id, mal_id)
);

create table if not exists public.user_anime_activity (
    id uuid primary key default gen_random_uuid(),
    user_id uuid not null references public.profiles(id) on delete cascade,
    mal_id bigint not null,
    activity_type text not null,
    metadata jsonb not null default '{}'::jsonb,
    created_at timestamptz not null default now(),
    constraint user_anime_activity_type_check check (
        activity_type in ('viewed', 'saved', 'rated', 'noted', 'removed')
    )
);

create index if not exists watchlists_user_id_idx on public.watchlists(user_id);
create index if not exists watchlist_items_watchlist_id_idx on public.watchlist_items(watchlist_id);
create index if not exists watchlist_items_mal_id_idx on public.watchlist_items(mal_id);
create index if not exists user_anime_activity_user_id_idx on public.user_anime_activity(user_id);
create index if not exists user_anime_activity_mal_id_idx on public.user_anime_activity(mal_id);

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
    insert into public.profiles (id, email)
    values (new.id, new.email)
    on conflict (id) do nothing;

    insert into public.watchlists (user_id, name, description, is_default)
    values (new.id, 'My Watchlist', 'Tus animes guardados para seguir despues.', true)
    on conflict do nothing;

    return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
    after insert on auth.users
    for each row execute procedure public.handle_new_user();

alter table public.profiles enable row level security;
alter table public.watchlists enable row level security;
alter table public.watchlist_items enable row level security;
alter table public.user_anime_activity enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own"
    on public.profiles for select
    using (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own"
    on public.profiles for update
    using (auth.uid() = id);

drop policy if exists "watchlists_manage_own" on public.watchlists;
create policy "watchlists_manage_own"
    on public.watchlists for all
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);

drop policy if exists "watchlist_items_manage_own" on public.watchlist_items;
create policy "watchlist_items_manage_own"
    on public.watchlist_items for all
    using (
        exists (
            select 1
            from public.watchlists w
            where w.id = watchlist_id
              and w.user_id = auth.uid()
        )
    )
    with check (
        exists (
            select 1
            from public.watchlists w
            where w.id = watchlist_id
              and w.user_id = auth.uid()
        )
    );

drop policy if exists "activity_manage_own" on public.user_anime_activity;
create policy "activity_manage_own"
    on public.user_anime_activity for all
    using (auth.uid() = user_id)
    with check (auth.uid() = user_id);
