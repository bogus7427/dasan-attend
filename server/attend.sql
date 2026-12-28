-- 다산교회 소그룹출석: 표 2개, 함수 3개. 기존 표는 건드리지 않음 (여러 번 실행해도 안전)
-- 용량을 줄이려고 명단은 방마다 한 줄, 출석은 방마다 하루 한 줄에 묶어 둠
-- 시각은 2026-01-01 00:00(한국)부터 센 초. 명단에서 뺀 사람과 출석을 지운 사람은 음수

create table if not exists public.attendance_rooms (
  no int generated always as identity primary key,
  id text not null unique check (id ~ '^[A-Z0-9]{8,16}$'),
  name text not null check (char_length(name) between 1 and 40),
  pass text not null,                      -- 비밀번호 (scrypt 로 바꾼 값)
  qr text not null check (char_length(qr) between 8 and 40),
  owner text not null,                     -- 만든 폰의 열쇠 (sha256)
  fails smallint not null default 0,       -- 비밀번호를 연달아 틀린 횟수
  fail_at timestamptz,
  members jsonb not null default '{}',     -- {사람: [이름, 순서, 시각]}
  mrev int not null default 0,             -- 명단이 마지막으로 바뀐 번호
  rev int not null default 0               -- 바뀔 때마다 1씩
);
create table if not exists public.attendance_days (
  room int not null references public.attendance_rooms (no) on delete cascade,
  date date not null,
  marks jsonb not null,                    -- {사람: 시각}
  rev int not null,
  primary key (room, date)
);

alter table public.attendance_rooms
  add column if not exists listed boolean not null default false, -- 비밀번호를 정해 다른 분도 함께 체크하는 방
  add column if not exists lat real,                               -- '출석 받기'를 누른 자리. 한 시간 뒤 지움
  add column if not exists lon real,
  add column if not exists acc real,
  add column if not exists near_key text,
  add column if not exists near_until timestamptz;

-- 이름이 들어 있으므로 아무도 직접 읽거나 쓰지 못함 (맨 아래 attend 함수만 가능)
alter table public.attendance_rooms enable row level security;
alter table public.attendance_days enable row level security;
revoke all on public.attendance_rooms, public.attendance_days from public, anon, authenticated;

-- 폰에서 바뀐 것을 합치고(나중 것이 이김), 그 폰이 아직 모르는 것을 돌려줌
create or replace function public.attendance_sync(p_room int, p_since int, p_members jsonb, p_marks jsonb)
returns jsonb language plpgsql set search_path = public as $$
declare
  t0 constant bigint := 1767193200;
  cap bigint := extract(epoch from clock_timestamp())::bigint - t0;
  r attendance_rooms; add jsonb; cur jsonb; x record;
begin
  if jsonb_array_length(p_members) + jsonb_array_length(p_marks) > 0 then
    select * into r from attendance_rooms where no = p_room for update;
    select coalesce(jsonb_object_agg(i, jsonb_build_array(n, s, case when gone then -a else a end)), '{}') into add from (
      select distinct on (m ->> 'id') m ->> 'id' i, left(btrim(m ->> 'name'), 30) n, coalesce((m ->> 'sort')::int, 0) s, coalesce((m ->> 'removed')::boolean, false) gone, greatest(1, least((m ->> 'at')::bigint / 1000 - t0, cap)) a
      from jsonb_array_elements(p_members) m where m ->> 'id' ~ '^[A-Za-z0-9]{4,32}$' and btrim(coalesce(m ->> 'name', '')) <> ''
    ) q where a >= abs(coalesce((r.members -> i ->> 2)::bigint, 0));
    if add <> '{}' then
      r.members := r.members || add; r.rev := r.rev + 1; r.mrev := r.rev;
      if (select count(*) from jsonb_object_keys(r.members)) > 2000 then raise exception 'full'; end if;
      update attendance_rooms set members = r.members, mrev = r.mrev, rev = r.rev where no = p_room;
    end if;
    for x in
      select d, jsonb_object_agg(i, case when v = 1 then a else -a end) marks from (
        select distinct on (m ->> 'd', m ->> 'm') (m ->> 'd')::date d, m ->> 'm' i, (m ->> 'v')::int v, greatest(1, least((m ->> 'at')::bigint / 1000 - t0, cap)) a
        from jsonb_array_elements(p_marks) m where m ->> 'd' ~ '^20\d\d-\d\d-\d\d$' and m ->> 'm' ~ '^[A-Za-z0-9]{4,32}$'
      ) q group by d
    loop
      select marks into cur from attendance_days where room = p_room and date = x.d;
      select coalesce(jsonb_object_agg(e.key, e.value), '{}') into add from jsonb_each(x.marks) e where abs(e.value::bigint) >= abs(coalesce((cur ->> e.key)::bigint, 0));
      continue when add = '{}';
      r.rev := r.rev + 1;
      insert into attendance_days as t (room, date, marks, rev) values (p_room, x.d, add, r.rev)
        on conflict (room, date) do update set marks = t.marks || excluded.marks, rev = excluded.rev;
      update attendance_rooms set rev = r.rev where no = p_room;
    end loop;
  end if;
  select * into r from attendance_rooms where no = p_room;
  return jsonb_build_object(
    'rev', r.rev,
    'members', case when r.mrev > p_since then (select coalesce(jsonb_agg(jsonb_build_object('id', e.key, 'name', e.value ->> 0, 'sort', (e.value ->> 1)::int, 'removed', (e.value ->> 2)::bigint < 0, 'at', (abs((e.value ->> 2)::bigint) + t0) * 1000)), '[]') from jsonb_each(r.members) e) else '[]'::jsonb end,
    'marks', (select coalesce(jsonb_agg(jsonb_build_object('d', d.date::text, 'm', e.key, 'v', case when e.value::bigint > 0 then 1 else 0 end, 'at', (abs(e.value::bigint) + t0) * 1000)), '[]') from attendance_days d, jsonb_each(d.marks) e where d.room = p_room and d.rev > p_since));
end $$;

-- QR 을 찍은 사람의 출석: 명단에 같은 이름이 있으면 그 사람, 없으면 명단에 더함
create or replace function public.attendance_check(p_room int, p_name text, p_date date, p_at bigint)
returns jsonb language plpgsql set search_path = public as $$
declare a bigint := greatest(1, p_at / 1000 - 1767193200); r attendance_rooms; who text; was bigint;
begin
  select * into r from attendance_rooms where no = p_room for update;
  select e.key into who from jsonb_each(r.members) e
    where (e.value ->> 2)::bigint > 0 and regexp_replace(e.value ->> 0, '\s', '', 'g') = regexp_replace(p_name, '\s', '', 'g')
    order by (e.value ->> 1)::int, e.key limit 1;
  if who is null then
    if (select count(*) from jsonb_object_keys(r.members)) >= 2000 then raise exception 'full'; end if;
    loop who := upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 6)); exit when not r.members ? who; end loop;
    r.rev := r.rev + 1; r.mrev := r.rev;
    r.members := r.members || jsonb_build_object(who, jsonb_build_array(p_name, coalesce((select max((e.value ->> 1)::int) from jsonb_each(r.members) e), 0) + 1, a));
  end if;
  select (marks ->> who)::bigint into was from attendance_days where room = p_room and date = p_date;
  if coalesce(was, 0) <= 0 then
    r.rev := r.rev + 1;
    insert into attendance_days as t (room, date, marks, rev) values (p_room, p_date, jsonb_build_object(who, greatest(a, abs(coalesce(was, 0)))), r.rev)
      on conflict (room, date) do update set marks = t.marks || excluded.marks, rev = excluded.rev;
  end if;
  update attendance_rooms set members = r.members, mrev = r.mrev, rev = r.rev where no = p_room;
  return jsonb_build_object('already', coalesce(was, 0) > 0);
end $$;

-- 앱이 부르는 단 하나의 문. 비밀번호와 QR 암호를 여기서 확인함
--  list 함께 체크하는 방 이름 목록 / near 가까이에서 출석 받는 방 / open·close 출석 받기 시작·끝 / create 방 만들기 / enter 비밀번호로 들어가기 / sync 연동 / check QR 출석 / owner 만든 사람만: 이름·비밀번호 바꾸기, 방 삭제
create or replace function public.attend(b jsonb)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  what text := b ->> 'do'; rid text := coalesce(b ->> 'id', ''); pw text := coalesce(b ->> 'pass', '');
  now_ms bigint := (extract(epoch from clock_timestamp()) * 1000)::bigint;
  r attendance_rooms; nm text; recent boolean; t bigint; d date; la float8; lo float8; ac float8;
begin
  if pg_column_size(b) > 1000000 then return jsonb_build_object('error', '한 번에 보내기에 너무 많습니다.', 'code', 413); end if;
  if what = 'list' then
    return jsonb_build_object('ok', true, 'rooms', (select coalesce(jsonb_agg(jsonb_build_object('id', id, 'name', name) order by name), '[]') from attendance_rooms where listed));
  end if;
  if what = 'near' then -- 찾는 분의 위치는 거리만 재고 저장하지 않음
    update attendance_rooms set lat = null, lon = null, acc = null, near_key = null, near_until = null where near_until < now();
    la := (b ->> 'lat')::float8; lo := (b ->> 'lon')::float8; ac := least(greatest(coalesce((b ->> 'acc')::float8, 0), 0), 150);
    return jsonb_build_object('ok', true, 'rooms', (select coalesce(jsonb_agg(jsonb_build_object('id', q.id, 'name', q.name, 'k', q.near_key) order by q.m), '[]') from (
      select x.id, x.name, x.near_key, 12742000 * asin(least(1, sqrt(power(sin(radians(x.lat - la) / 2), 2) + cos(radians(la)) * cos(radians(x.lat)) * power(sin(radians(x.lon - lo) / 2), 2)))) m, x.acc
      from attendance_rooms x where x.near_key is not null order by m limit 5) q where q.m <= 150 + ac + least(coalesce(q.acc, 0), 150)));
  end if;
  if rid !~ '^[A-Z0-9]{8,16}$' then return jsonb_build_object('error', '잘못된 요청입니다.', 'code', 400); end if;
  select * into r from attendance_rooms where id = rid;
  nm := btrim(regexp_replace(coalesce(b ->> 'name', ''), '[[:cntrl:][:space:]]+', ' ', 'g'));

  if what = 'create' then
    nm := btrim(left(nm, 40));
    if nm = '' then return jsonb_build_object('error', '방 이름을 적어 주세요.', 'code', 400); end if;
    if char_length(pw) not between 4 and 60 then return jsonb_build_object('error', '비밀번호는 네 글자 이상이어야 합니다.', 'code', 400); end if;
    if coalesce(b ->> 'qr', '') !~ '^[A-Z0-9]{8,40}$' or char_length(coalesce(b ->> 'owner', '')) < 16 then return jsonb_build_object('error', '잘못된 요청입니다.', 'code', 400); end if;
    if r.no is null then
      if coalesce((b ->> 'listed')::boolean, false) and exists (select 1 from attendance_rooms where name = nm and listed) then return jsonb_build_object('error', '같은 이름의 방이 이미 있습니다. 다른 이름을 적어 주세요.', 'code', 409); end if;
      if (select count(*) from attendance_rooms) >= 1000 then return jsonb_build_object('error', '방이 너무 많아 더 만들 수 없습니다.', 'code', 409); end if;
      insert into attendance_rooms (id, name, pass, qr, owner, listed) values (rid, nm, crypt(pw, gen_salt('bf', 8)), b ->> 'qr', encode(digest(b ->> 'owner', 'sha256'), 'base64'), coalesce((b ->> 'listed')::boolean, false)) returning * into r;
    elsif r.owner <> encode(digest(b ->> 'owner', 'sha256'), 'base64') then return jsonb_build_object('error', '방을 만들지 못했습니다. 다시 해 주세요.', 'code', 409);
    end if;
    return jsonb_build_object('ok', true, 'token', encode(digest(r.id || r.pass, 'sha256'), 'base64'), 'name', r.name);
  end if;

  if r.no is null then return jsonb_build_object('error', '없어진 방입니다.', 'code', 404); end if;

  if what = 'enter' then -- 비밀번호를 10번 틀리면 5분 동안 막음
    if not r.listed then return jsonb_build_object('error', '만든 분만 쓰는 방입니다.', 'code', 403); end if;
    select * into r from attendance_rooms where no = r.no for update;
    recent := coalesce(r.fail_at > now() - interval '5 minutes', false);
    if recent and r.fails >= 10 then return jsonb_build_object('error', '비밀번호를 여러 번 틀렸습니다. 5분 뒤에 다시 해 주세요.', 'code', 429); end if;
    if crypt(pw, r.pass) <> r.pass then
      update attendance_rooms set fails = case when recent then r.fails + 1 else 1 end, fail_at = now() where no = r.no;
      return jsonb_build_object('error', '비밀번호가 맞지 않습니다.', 'code', 401);
    end if;
    return jsonb_build_object('ok', true, 'token', encode(digest(r.id || r.pass, 'sha256'), 'base64'), 'name', r.name, 'qr', r.qr);
  end if;

  if what = 'sync' then -- 표(token)는 비밀번호가 바뀌면 저절로 못 쓰게 됨
    if coalesce(b ->> 'token', '') <> encode(digest(r.id || r.pass, 'sha256'), 'base64') then return jsonb_build_object('error', '비밀번호가 바뀌었습니다.', 'code', 401); end if;
    return jsonb_build_object('ok', true, 'name', r.name) || attendance_sync(r.no, least(greatest(coalesce((b ->> 'since')::numeric, 0), 0), 2000000000)::int, coalesce(b -> 'members', '[]'), coalesce(b -> 'marks', '[]'));
  end if;

  if what in ('open', 'close') then
    if coalesce(b ->> 'token', '') <> encode(digest(r.id || r.pass, 'sha256'), 'base64') then return jsonb_build_object('error', '비밀번호가 바뀌었습니다.', 'code', 401); end if;
    if what = 'close' then update attendance_rooms set lat = null, lon = null, acc = null, near_key = null, near_until = null where no = r.no; return jsonb_build_object('ok', true); end if;
    la := (b ->> 'lat')::float8; lo := (b ->> 'lon')::float8;
    if la is null or lo is null or abs(la) > 90 or abs(lo) > 180 then return jsonb_build_object('error', '위치를 알 수 없습니다.', 'code', 400); end if;
    update attendance_rooms set lat = la, lon = lo, acc = least(greatest(coalesce((b ->> 'acc')::float8, 0), 0), 100000), near_until = now() + interval '1 hour',
      near_key = case when near_until > now() then near_key else upper(substr(replace(gen_random_uuid()::text, '-', ''), 1, 16)) end where no = r.no;
    return jsonb_build_object('ok', true);
  end if;

  if what = 'check' then
    if coalesce(b ->> 'k', '') <> r.qr and not coalesce(b ->> 'k' = r.near_key and r.near_until > now(), false) then return jsonb_build_object('error', '지금 쓰는 출석 QR이 아닙니다.', 'code', 403); end if;
    nm := btrim(left(nm, 30));
    if nm = '' then return jsonb_build_object('error', '이름을 적어 주세요.', 'code', 400); end if;
    t := coalesce((b ->> 'at')::numeric, 0)::bigint; -- 인터넷이 없어 나중에 보낸 출석은 찍은 시각(최근 7일) 날짜로 저장
    if t not between now_ms - 7 * 86400000 and now_ms then t := now_ms; end if;
    d := (to_timestamp(t / 1000.0) at time zone 'Asia/Seoul')::date;
    return jsonb_build_object('ok', true, 'room', r.name, 'date', d::text, 'name', nm) || attendance_check(r.no, nm, d, t);
  end if;

  if what = 'owner' then
    if r.owner <> encode(digest(coalesce(b ->> 'owner', ''), 'sha256'), 'base64') then return jsonb_build_object('error', '방을 만든 분만 할 수 있습니다.', 'code', 403); end if;
    if (b ->> 'remove')::boolean then delete from attendance_rooms where no = r.no; return jsonb_build_object('ok', true); end if;
    if b ? 'name' then
      nm := btrim(left(nm, 40));
      if nm = '' then return jsonb_build_object('error', '방 이름을 적어 주세요.', 'code', 400); end if;
      update attendance_rooms set name = nm where no = r.no returning * into r;
    end if;
    if b ? 'pass' then
      if char_length(pw) not between 4 and 60 then return jsonb_build_object('error', '비밀번호는 네 글자 이상이어야 합니다.', 'code', 400); end if;
      if exists (select 1 from attendance_rooms where name = r.name and listed and no <> r.no) then return jsonb_build_object('error', '같은 이름의 방이 이미 있습니다. 방 이름을 먼저 바꿔 주세요.', 'code', 409); end if;
      update attendance_rooms set pass = crypt(pw, gen_salt('bf', 8)), fails = 0, listed = true where no = r.no returning * into r;
    end if;
    return jsonb_build_object('ok', true, 'name', r.name, 'token', encode(digest(r.id || r.pass, 'sha256'), 'base64'));
  end if;
  return jsonb_build_object('error', '잘못된 요청입니다.', 'code', 400);
end $$;

revoke all on public.attendance_rooms, public.attendance_days from service_role;
revoke all on function public.attendance_sync(int, int, jsonb, jsonb), public.attendance_check(int, text, date, bigint), public.attend(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.attend(jsonb) to anon, authenticated;
