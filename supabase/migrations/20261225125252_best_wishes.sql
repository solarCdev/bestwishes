create schema wishes_private;
revoke all on schema wishes_private from public, anon, authenticated;
grant usage on schema wishes_private to service_role;

create table wishes_private.wishes (
  id uuid primary key default gen_random_uuid(),
  nickname text check (char_length(nickname) between 1 and 30),
  content text not null check (char_length(content) between 1 and 300 and content ~ '[^[:space:]]'),
  color text not null default 'gold' check (color in ('gold','ivory','coral','lavender','sky','mint')),
  created_at timestamptz not null default now(),
  hidden boolean not null default false,
  author uuid not null,
  request_id uuid not null unique
);
create table wishes_private.reports (
  wish_id uuid references wishes_private.wishes on delete cascade,
  reporter uuid not null,
  created_at timestamptz not null default now(),
  primary key (wish_id, reporter)
);
create table wishes_private.activity (
  actor uuid not null,
  action text not null,
  stamp timestamptz not null default now()
);
create index recent_events on wishes_private.activity (actor, action, stamp);
create index cleanup_events on wishes_private.activity (stamp);
alter table wishes_private.wishes enable row level security;
alter table wishes_private.reports enable row level security;
alter table wishes_private.activity enable row level security;
revoke all on all tables in schema wishes_private from public, anon, authenticated;
grant select, insert on all tables in schema wishes_private to service_role;
grant delete on wishes_private.activity to service_role;

-- Only the Edge Function may invoke this transaction. Serialize requests by
-- verified actor before checking both idempotency and the sliding window.
create function public.wish_action(actor_id uuid, operation text, payload jsonb)
returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  msg text;
  nick text;
  shade text;
  rid uuid;
  result jsonb;
  prior wishes_private.wishes%rowtype;
  exclusions uuid[];
  whitespace text := E' \t\r\n\013\f' || U&'\00A0\1680\2000\2001\2002\2003\2004\2005\2006\2007\2008\2009\200A\2028\2029\202F\205F\3000\FEFF';
begin
  if actor_id is null or operation is null or operation not in ('submit','read','report')
    or jsonb_typeof(payload) is distinct from 'object' then
    raise exception 'invalid';
  end if;
  perform pg_advisory_xact_lock(hashtextextended(actor_id::text,0));
  if operation='submit' then
    if jsonb_typeof(payload->'content') is distinct from 'string'
      or jsonb_typeof(payload->'color') is distinct from 'string'
      or (payload ? 'nickname' and jsonb_typeof(payload->'nickname') not in ('string','null'))
      or payload - array['content','nickname','requestId','color'] <> '{}'::jsonb then
      raise exception 'invalid';
    end if;
    msg := btrim(payload->>'content', whitespace);
    nick := nullif(btrim(payload->>'nickname',whitespace),'');
    shade := payload->>'color';
    rid := (payload->>'requestId')::uuid;
    if rid is null or char_length(msg) not between 1 and 300 or char_length(nick)>30
      or shade not in ('gold','ivory','coral','lavender','sky','mint') then
      raise exception 'invalid';
    end if;
    select * into prior from wishes_private.wishes where request_id=rid;
    if found then
      if prior.author<>actor_id or prior.content<>msg or prior.nickname is distinct from nick or prior.color<>shade then
        raise exception 'conflict';
      end if;
      return jsonb_build_object('id',prior.id);
    end if;
  elsif operation='read' then
    if jsonb_typeof(payload->'excluded') is distinct from 'array' or payload-'excluded'<>'{}'::jsonb
      or jsonb_array_length(payload->'excluded')>20 then raise exception 'invalid'; end if;
    exclusions:=array(select value::uuid from jsonb_array_elements_text(payload->'excluded'));
    if array_position(exclusions,null) is not null then raise exception 'invalid'; end if;
  else
    rid:=(payload->>'id')::uuid;
    if rid is null or payload-'id'<>'{}'::jsonb then raise exception 'invalid'; end if;
  end if;

  if (select count(*) from wishes_private.activity
      where actor=actor_id and action=operation and stamp>now()-interval '1 minute')
      >= (case operation when 'submit' then 1 when 'report' then 5 else 40 end) then
    raise exception 'limited';
  end if;
  insert into wishes_private.activity(actor,action) values(actor_id,operation);
  if random()<.02 then delete from wishes_private.activity where stamp<now()-interval '1 hour'; end if;

  if operation='read' then
    select jsonb_build_object('id',id,'content',content,'nickname',nickname,'color',color,'created_at',created_at)
      into result from wishes_private.wishes where not hidden
      order by (id=any(exclusions)),random() limit 1;
  elsif operation='submit' then
    insert into wishes_private.wishes(author,request_id,content,nickname,color)
      values(actor_id,rid,msg,nick,shade) returning jsonb_build_object('id',id) into result;
  else
    insert into wishes_private.reports(wish_id,reporter)
      select id,actor_id from wishes_private.wishes where id=rid and not hidden
      on conflict do nothing;
    result:=jsonb_build_object('reported',found);
  end if;
  return result;
end;
$$;
revoke all on function public.wish_action(uuid,text,jsonb) from public, anon, authenticated;
grant execute on function public.wish_action(uuid,text,jsonb) to service_role;
