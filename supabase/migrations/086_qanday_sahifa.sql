-- 086 (1-yanvar 2027): /qanday/ sahifasi bor, do'kon qisqa havolasi bu nomni olmaydi
do $$ declare d text; begin
  select pg_get_functiondef('slug_reserved(text)'::regprocedure) into d;
  if position('''qanday''' in d) = 0 then execute replace(d, 'array[''admin'',', 'array[''admin'',''qanday'','); end if;
  if not slug_reserved('qanday') then raise exception '086: slug_reserved yangilanmadi'; end if;
end $$;
