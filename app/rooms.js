'use strict';
/* 출석방 자료: 폰에 먼저 저장하고, 인터넷이 되면 서버와 맞춤 (안드로이드 앱의 Rooms.java 와 같은 방식) */
const API = 'https://hzxpegtinhkdfvbbdbry.supabase.co/rest/v1/rpc/attend'; // 연동 통로
const KEY = 'sb_publishable_4LNAbPBrY-lAS-Kx1YI2_w_mtyf2Xwx'; // 누구나 봐도 되는 공개용 키 (비밀번호와 QR 확인은 서버의 attend 함수가 함)
const QR = 'https://bogus7427.github.io/dasan-attend/app/'; // 방 QR 에 담기는 주소
const disk = {
  get(k, d) { try { const v = localStorage.getItem('dasan.' + k); return v === null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('dasan.' + k, JSON.stringify(v)); return true; } catch { return false; } },
  del(k) { try { localStorage.removeItem('dasan.' + k); } catch {} },
  keys() { try { return Object.keys(localStorage).filter(k => k.startsWith('dasan.')).map(k => k.slice(6)); } catch { return []; } },
};
const flat = s => s.replace(/\s/g, '');
const tidy = (s, n = 30) => String(s).replace(/\s+/g, ' ').trim().slice(0, n);
const code = n => [...crypto.getRandomValues(new Uint8Array(n))].map(x => 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'[x % 32]).join('');
const dayOf = t => new Date(t + 9 * 3600e3).toISOString().slice(0, 10); // 한국 날짜
const today = () => dayOf(Date.now());
const dayLabel = d => `${+d.slice(5, 7)}월 ${+d.slice(8)}일(${'일월화수목금토'[new Date(d + 'T12:00:00Z').getUTCDay()]})`;
/** 붙여 넣은 명단을 이름 목록으로: 앞 번호를 떼고 같은 이름은 한 번만 */
function namesOf(s) {
  const l = [], seen = new Set();
  for (let x of s.split(/[\n,]/)) { x = tidy(x.replace(/^\s*\d{1,3}\s*[.)]\s*/, '')); if (x && !seen.has(flat(x))) { seen.add(flat(x)); l.push(x); } }
  return l;
}

const Rooms = {
  all: new Map(), open: disk.get('open', []), closed: false, changed: () => {}, full: false,
  get name() { return disk.get('name', ''); },
  set name(v) { disk.set('name', v); },

  load() {
    for (const k of disk.keys()) if (k.startsWith('room.')) {
      const o = disk.get(k, null);
      if (o?.id) this.all.set(o.id, { ...o, dm: new Set(o.dm), dk: new Set(o.dk), busy: false, offline: false });
    }
  },
  save(r) {
    const { busy, offline, wait, ...o } = r;
    const ok = disk.set('room.' + r.id, { ...o, dm: [...r.dm], dk: [...r.dk] });
    this.full = !ok;
    return ok;
  },
  mine() { return [...this.all.values()].sort((a, b) => a.name.localeCompare(b.name, 'ko', { numeric: true })); },

  list(r) { return Object.values(r.m).filter(x => !x.removed).sort((a, b) => a.sort - b.sort || a.name.localeCompare(b.name, 'ko')); },
  here(r, d, id) { return r.marks[d]?.[id]?.[0] === 1; },
  count(r, d) { return Object.values(r.marks[d] ?? {}).filter(v => v[0] === 1).length; },
  days(r) { return Object.keys(r.marks).filter(d => this.count(r, d)).sort(); },
  locked(r) { return r.shared && !r.token && !r.pass; },

  /* 고치기 */
  /** 방을 만들면 바로 연동됨. 비밀번호는 아무도 모르는 값이라, 정해 주기 전에는 만든 폰만 볼 수 있음 */
  create(name, names) {
    const r = { id: code(10), qr: code(12), owner: code(24), name, pass: code(16), listed: false, token: '', shared: true, gone: false, err: '', since: 0, m: {}, marks: {}, dm: new Set(), dk: new Set() };
    this.all.set(r.id, r);
    this.roster(r, names);
    return r;
  },
  touch(r) { this.save(r); this.changed(); if (r.shared) { clearTimeout(r.wait); r.wait = setTimeout(() => this.sync(r), 500); } },
  mark(r, d, id, on) {
    const old = r.marks[d]?.[id];
    (r.marks[d] ??= {})[id] = [on ? 1 : 0, Math.max(Date.now(), old ? old[1] + 1 : 0)];
    r.dk.add(d + '|' + id);
    this.touch(r);
  },
  find(r, name) { return this.list(r).find(x => flat(x.name) === flat(name)); },
  add(r, name) {
    const s = Math.max(0, ...Object.values(r.m).map(x => x.sort)) + 1;
    let x = Object.values(r.m).find(x => x.removed && flat(x.name) === flat(name)); // 뺐던 분이면 지난 기록과 함께 다시 넣음
    if (!x) { x = { id: code(6), name }; r.m[x.id] = x; }
    Object.assign(x, { sort: s, removed: false, at: Date.now() });
    r.dm.add(x.id);
    return x;
  },
  /** 이름 적어서 출석. 명단에 없으면 더함. 돌려주는 값: 이미 출석했는지 */
  write(r, d, name) {
    const x = this.find(r, name) ?? this.add(r, name), was = this.here(r, d, x.id);
    if (was) this.touch(r); else this.mark(r, d, x.id, true);
    return was;
  },
  roster(r, names) {
    const old = this.list(r), now = Date.now(), want = new Set(names.map(flat)), have = new Set(old.map(x => flat(x.name)));
    const put = (x, o) => { Object.assign(x, o, { at: now }); r.dm.add(x.id); };
    if (old.length === names.length) old.forEach((x, i) => { if (!want.has(flat(x.name)) && !have.has(flat(names[i]))) put(x, { name: names[i] }); }); // 이름만 고친 경우
    for (const x of old) if (!want.has(flat(x.name))) put(x, { removed: true });
    names.forEach((n, i) => { const x = this.find(r, n) ?? this.add(r, n); if (x.sort !== i + 1 || x.name !== n) put(x, { sort: i + 1, name: n }); });
    this.touch(r);
  },
  share(r) { if (!r.shared) { Object.assign(r, { pass: code(16), listed: false, shared: true, err: '', token: '' }); this.touch(r); } },
  drop(r) { clearTimeout(r.wait); this.all.delete(r.id); disk.del('room.' + r.id); this.changed(); },

  /* 인터넷. 연결이 안 되면 null */
  async ask(body) {
    if (window.claude?.use) { this.closed = true; return null; } // 클로드 안에서 미리 볼 때는 서버가 없음
    const stop = new AbortController(), t = setTimeout(() => stop.abort(), 15000);
    try {
      const res = await fetch(API, { method: 'POST', headers: { apikey: KEY, 'Content-Type': 'application/json' }, body: JSON.stringify({ b: body }), signal: stop.signal });
      const json = (res.headers.get('content-type') ?? '').includes('json');
      if (!json) { return null; } // 서버에 출석 기능이 아직 없음
      const j = await res.json();
      if (!('ok' in j) && !('error' in j)) { if (res.status === 404) this.closed = true; return null; }
      this.closed = false;
      return { code: 200, ...j };
    } catch { return null; } finally { clearTimeout(t); }
  },
  async refresh() {
    const j = await this.ask({ do: 'list' });
    if (j?.ok) { this.open = (j.rooms ?? []).map(r => ({ id: String(r.id), name: String(r.name) })); disk.set('open', this.open); }
    this.changed();
  },
  async enter(id, name, pass) {
    const j = await this.ask({ do: 'enter', id, pass });
    if (j?.ok) {
      const r = this.all.get(id) ?? { id, owner: '', since: 0, m: {}, marks: {}, dm: new Set(), dk: new Set() };
      this.all.set(id, r);
      Object.assign(r, { name: j.name ?? name, token: j.token, qr: j.qr, shared: true, listed: true, gone: false, pass: '', err: '' });
      this.touch(r);
      await this.sync(r);
    }
    return j;
  },
  async sync(r) {
    if (!r.shared || r.busy || r.gone || this.locked(r)) return;
    r.busy = true;
    let made = null, j = null;
    const sm = [], sk = [];
    try {
      if (!r.token) {
        made = await this.ask({ do: 'create', id: r.id, name: r.name, pass: r.pass, qr: r.qr, owner: r.owner, listed: !!r.listed });
        if (made?.ok) { r.token = made.token; r.pass = ''; r.err = ''; for (const id in r.m) r.dm.add(id); }
        else if (made && made.code < 500) { Object.assign(r, { shared: false, pass: '', err: made.error }); return; }
      }
      if (!made || made.ok) if (r.token) {
        for (const id of [...r.dm].slice(0, 1500)) { const { name, sort, removed, at } = r.m[id]; sm.push({ id, name, sort, removed, at }); }
        for (const s of [...r.dk].slice(0, 3000)) { const [d, m] = s.split('|'), [v, at] = r.marks[d][m]; sk.push({ d, m, v, at }); }
        j = await this.ask({ do: 'sync', id: r.id, token: r.token, since: r.since, members: sm, marks: sk });
      }
      if (this.all.get(r.id) !== r) return;
      if (!j || j.code >= 500) { r.offline = true; return; }
      r.offline = false;
      if (j.code === 401) { r.token = ''; return; }
      if (j.code === 404) { r.gone = true; return; }
      if (!j.ok) { r.err = j.error; return; }
      r.err = ''; r.name = j.name ?? r.name; r.since = Math.max(r.since, j.rev ?? 0);
      for (const x of sm) if (r.m[x.id].at === x.at) r.dm.delete(x.id);
      for (const x of sk) if (r.marks[x.d][x.m][1] === x.at) r.dk.delete(x.d + '|' + x.m);
      for (const x of j.members ?? []) { const y = r.m[x.id]; if (!y || !r.dm.has(x.id) || x.at > y.at) { r.m[x.id] = { id: x.id, name: x.name, sort: x.sort, removed: !!x.removed, at: x.at }; r.dm.delete(x.id); } }
      for (const x of j.marks ?? []) { const s = x.d + '|' + x.m, y = r.marks[x.d]?.[x.m]; if (!y || !r.dk.has(s) || x.at > y[1]) { (r.marks[x.d] ??= {})[x.m] = [x.v, x.at]; r.dk.delete(s); } }
      if (r.dm.size || r.dk.size) { clearTimeout(r.wait); r.wait = setTimeout(() => this.sync(r), 500); }
    } finally {
      r.busy = false;
      if (this.all.get(r.id) === r) { this.save(r); this.changed(); }
    }
  },

  /* QR 출석 */
  url(r) { return `${QR}?r=${r.id}&k=${r.qr}`; },
  /** 출석 QR 이면 [방, 암호] */
  check(s) {
    try {
      const u = new URL(s.trim()), r = u.searchParams.get('r') ?? '', k = u.searchParams.get('k') ?? '';
      return u.origin + u.pathname === QR && /^[A-Z0-9]{8,16}$/.test(r) && /^[A-Z0-9]{8,40}$/.test(k) ? [r, k] : null;
    } catch { return null; }
  },
  async checkIn([id, k], name, live) {
    const r = this.all.get(id), here = () => ({ ok: true, already: this.write(r, today(), name), room: r.name, date: today() });
    const body = { do: 'check', id, k, name, at: Date.now() };
    if (live) { const j = await this.ask(body); if (r) this.sync(r); return j; } // 단추로 하는 출석은 그 자리에서만
    if (r && !r.gone && r.qr === k) { // 이 폰에 있는 방이면 인터넷이 없어도 바로 표시하고 뒤에서 연동
      if (this.find(r, name) || r.offline || !r.shared) return here();
      const j = await this.ask(body);
      if (!j || j.code >= 500) return here();
      this.sync(r);
      return j;
    }
    disk.set('queue', [...disk.get('queue', []), body]); // 먼저 폰에 적어 두고 보냄. 못 보내면 나중에 flush 가 다시 보냄
    const j = await this.ask(body);
    if (!j || j.code >= 500) { setTimeout(() => this.flush(), 20000); return null; }
    disk.set('queue', disk.get('queue', []).filter(x => x.at !== body.at || x.name !== body.name));
    if (r) this.sync(r);
    return j;
  },
  /** 밀린 QR 출석 보내기 (방금 찍어서 보내는 중인 것은 건너뜀) */
  async flush() {
    if (this.flushing) return;
    this.flushing = true;
    try {
      for (const x of disk.get('queue', []).filter(x => Date.now() - x.at > 14000)) {
        const j = await this.ask(x);
        if (!j || j.code >= 500) break;
        disk.set('queue', disk.get('queue', []).filter(y => y.at !== x.at || y.name !== x.name));
      }
    } finally { this.flushing = false; }
  },
  wake() { this.flush(); for (const r of this.all.values()) this.sync(r); },
};
