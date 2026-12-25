-- Run in an empty development database. Nothing is committed.
begin;
do $$
declare
 a uuid:=gen_random_uuid();
 b uuid:=gen_random_uuid();
 x uuid;
 y uuid;
begin
 if has_schema_privilege('anon','wishes_private','usage') or
    has_schema_privilege('authenticated','wishes_private','usage') or
    has_function_privilege('anon','public.wish_action(uuid,text,jsonb)','execute') or
    has_function_privilege('authenticated','public.wish_action(uuid,text,jsonb)','execute')
    then raise exception 'browser privileges'; end if;
 x:=(public.wish_action(a,'submit',jsonb_build_object('requestId',gen_random_uuid(),'content','테스트 하나','color','mint'))->>'id')::uuid;
 y:=(public.wish_action(b,'submit',jsonb_build_object('requestId',gen_random_uuid(),'content','테스트 둘','color','gold'))->>'id')::uuid;
 if (public.wish_action(a,'read',jsonb_build_object('excluded',array[x]))->>'id')::uuid is distinct from y then raise exception 'exclusion failed'; end if;
 update wishes_private.wishes set hidden=true where id=y;
 if (public.wish_action(a,'read',jsonb_build_object('excluded',array[x]))->>'id')::uuid is distinct from x then raise exception 'hidden result'; end if;
 update wishes_private.wishes set hidden=true where id=x;
 if public.wish_action(a,'read','{"excluded":[]}') is not null then raise exception 'not empty'; end if;
end $$;
rollback;
