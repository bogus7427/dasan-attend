'use strict';
{
const $ = id => document.getElementById(id);
/** 화면 조각 만들기. 글은 늘 글자로만 넣음 */
function el(tag, props, ...kids) {
  const [name, ...cls] = tag.split('.'), e = document.createElement(name);
  if (cls.length) e.className = cls.join(' ');
  for (const [k, v] of Object.entries(props ?? {})) if (k.startsWith('on')) e.addEventListener(k.slice(2), v); else if (k in e && k !== 'list') e[k] = v; else e.setAttribute(k, v);
  e.append(...kids.flat().filter(x => x !== null && x !== undefined && x !== false));
  return e;
}
const btn = (text, cls, onclick, more) => el('button' + cls, { type: 'button', onclick, ...more }, text);
let hush;
function toast(s) { const t = $('toast'); t.textContent = s; t.hidden = false; clearTimeout(hush); hush = setTimeout(() => { t.hidden = true; }, 3200); }

const ios = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
const kakao = /KAKAOTALK/i.test(navigator.userAgent);
const claude = window.claude?.use ? window.claude : null; // 클로드 안에서 미리 볼 때
let saver = null; claude?.use('downloads').then(d => { saver = d; }).catch(() => {});
const installed = !!claude || navigator.standalone === true || matchMedia('(display-mode: standalone)').matches;

/* ── 창 ── */
function dialog(title, ...body) {
  const d = el('dialog', { 'aria-label': title }, el('h2', null, title), ...body);
  d.addEventListener('close', () => d.remove());
  d.addEventListener('click', e => { if (e.target === d) d.close(); });
  document.body.append(d); d.showModal();
  return d;
}
function prompt(title, note, input, ok, done) {
  const send = e => { e.preventDefault(); const s = input.value.trim(); if (!s) return; d.close(); done(s); };
  const d = dialog(title, note && el('p.s', null, note), el('form', { onsubmit: send }, input, el('div.two', null, btn('닫기', '.b.w', () => d.close()), el('button.b.n', { type: 'submit' }, ok))));
  input.focus(); input.select?.();
}
function sure(title, note, ok, done) { const d = dialog(title, el('p.s', null, note), el('div.two', null, btn('닫기', '.b.w', () => d.close()), btn(ok, '.b.n', () => { d.close(); done(); }))); }
function menu(title, items) { const d = dialog(title, el('div.menu', null, items.map(([t, f]) => btn(t, '', () => { d.close(); f(); })))); }
const nameBox = (v = '') => el('input', { id: 'name', value: v, placeholder: '이름', maxLength: 30, autocomplete: 'off', enterKeyHint: 'done' });
const passBox = () => el('input', { id: 'room-word', placeholder: '비밀번호 (네 글자 이상)', maxLength: 60, autocomplete: 'off', autocapitalize: 'off', spellcheck: false });
const short = s => { if (s.length >= 4) return false; toast('비밀번호는 네 글자 이상이어야 합니다.'); return true; };
const offline = () => toast(Rooms.closed ? '아직 인터넷 연동을 열기 전입니다.' : '인터넷 연결을 확인해 주세요.');

/* ── 출석 탭: 화면 바꾸기 ── */
let up = null, fresh = null, room = null, awake = null;
function show(back, update, ...view) {
  stopCam(); document.activeElement?.blur?.();
  up = back; fresh = update; room = null;
  awake?.release?.().catch(() => {}); awake = null;
  $('att').className = ''; $('att').replaceChildren(...view); update?.();
}
const bar = (title, back, right, f, ...more) => el('header.bar', null, el('div.r', null, back && btn('‹', '.back', () => up?.(), { ariaLabel: '뒤로' }), el('h1', null, title), right && btn(right, '', f)), ...more);
Rooms.changed = () => { fresh?.(); if (Rooms.full) toast('폰에 저장할 자리가 없어 저장하지 못했습니다.'); };

/* ── 방 목록 ── */
function state(r) {
  if (r.err) return r.err;
  if (r.gone) return '만든 분이 없앤 방입니다';
  if (!r.shared) return '이 폰에만 저장';
  if (Rooms.locked(r)) return '비밀번호가 바뀌었습니다. 다시 넣어 주세요';
  if (claude) return '미리 보기';
  if (r.offline) return Rooms.closed ? '이 폰에 저장됨 · 아직 연동 전' : '인터넷이 되면 저절로 연동합니다';
  return !r.token || r.dm.size || r.dk.size ? '연동하는 중' : '연동됨';
}
function card(name, right, under, onclick) { return el('button.card', { type: 'button', onclick }, el('div', null, el('b', null, name), el('small', null, under)), el('span', null, right)); }
function installTip() {
  if (installed || !ios) return null;
  if (kakao) return el('div.tip', null, el('b', null, '먼저 사파리로 열어 주세요'), el('p.s', null, '카카오톡 안에서는 앱으로 추가할 수 없습니다.'), el('a.b', { href: 'kakaotalk://web/openExternal?url=' + encodeURIComponent(location.href) }, '사파리로 열기'));
  return el('div.tip', null, el('b', null, '아이폰에 앱으로 추가하기'), el('ol', null, ['아래쪽 공유 단추를 누릅니다. 안 보이면 ⋯ 를 먼저 누르세요.', '목록에서 ‘홈 화면에 추가’를 누릅니다.', '‘웹 앱으로 열기’가 보이면 켜 둔 채로 ‘추가’를 누릅니다.'].map(t => el('li', null, t))), el('p.s', null, '홈 화면에 생긴 아이콘으로 열어서 쓰세요. 여기서 만든 방은 그 앱으로 옮겨지지 않습니다.'));
}
function home() {
  const list = el('div');
  show(null, () => {
    const t = today(), mine = Rooms.mine();
    list.replaceChildren(...[
      mine.length && el('h2.t', null, '내가 출석 받는 방'), ...mine.map(r => card(r.name, `오늘 ${Rooms.count(r, t)}/${Rooms.list(r).length}명`, state(r), () => openRoom(r))),
      claude && el('p.s', { style: 'margin-top:18px' }, '여기는 미리 써 보는 화면입니다. 여기서 만든 방은 연동되지 않고, 실제 앱으로 옮겨지지 않습니다.'),
    ].filter(Boolean));
  }, bar('소그룹 출석', false, '내 이름', () => myName()), el('div.scroll', null, installTip(), el('button.press', { type: 'button', onclick: press }, '출석'), el('p.under', null, '같은 자리에서 누르면 바로 출석됩니다.'), btn('QR 찍기', '.b.w', scan), list,
    el('div.small', null, btn('출석방 만들기', '', make), btn('다른 분 방 함께 체크하기', '', others))));
}
/** 비밀번호를 정해 둔 방을 다른 폰에서 함께 체크할 때 */
function others() {
  const list = el('div');
  show(home, () => {
    const l = Rooms.open.filter(o => !Rooms.all.has(o.id));
    list.replaceChildren(...(l.length ? l.map(o => card(o.name, '들어가기', '비밀번호가 필요합니다', () => enter(o.id, o.name))) : [el('p.empty', null, '함께 체크할 수 있는 방이 없습니다.\n방을 만든 분이 메뉴에서 ‘함께 체크할 분 부르기’를 눌러 비밀번호를 정하면 여기에 나옵니다.')]));
  }, bar('함께 체크하기', true), el('div.scroll', null, list));
  Rooms.refresh();
}

/* ── 단추 하나로 출석: 가까이에서 출석 받는 방을 찾아 바로 출석 ── */
const place = () => new Promise((ok, no) => navigator.geolocation ? navigator.geolocation.getCurrentPosition(p => ok({ lat: p.coords.latitude, lon: p.coords.longitude, acc: p.coords.accuracy }), no, { enableHighAccuracy: true, timeout: 12000, maximumAge: 30000 }) : no(Error('위치')));
function say(title, note, ...more) { show(home, null, bar('출석', true), el('div.scroll', null, el('div.done', { ariaLive: 'polite' }, el('h1', null, title), note && el('p', null, note), ...more))); }
async function press() {
  if (!Rooms.name) return myName(press);
  say('가까운 출석방을 찾고 있습니다', '위치를 물어보면 허용해 주세요.');
  const mark = $('att').firstChild, here = () => mark.isConnected; // 기다리는 동안 다른 화면으로 갔으면 멈춤
  const again = [btn('다시 찾기', '.b', press), btn('QR 찍기', '.b.w', scan)];
  let p;
  try { p = await place(); } catch (e) { if (here()) say('위치를 알 수 없습니다', e?.code === 1 ? '휴대폰 설정에서 위치를 허용해 주세요.\nQR을 찍어서 출석해도 됩니다.' : 'QR을 찍어서 출석해 주세요.', ...again); return; }
  if (!here()) return;
  if (p.acc > 500) return say('위치가 정확하지 않습니다', '설정에서 ‘정확한 위치’를 켜 주세요.\nQR을 찍어서 출석해도 됩니다.', ...again);
  const j = await Rooms.ask({ do: 'near', ...p });
  if (!here()) return;
  if (!j?.ok) return say('연결하지 못했습니다', '인터넷 연결을 확인해 주세요.', ...again);
  const l = j.rooms ?? [];
  if (!l.length) return say('가까이에 열린 방이 없습니다', '출석 받는 분이 방에서\n‘출석 받기’를 눌렀는지 확인해 주세요.', ...again);
  if (l.length === 1) return done([l[0].id, l[0].k], Rooms.name, l[0].name);
  say('어느 방에 출석할까요?', '', ...l.map(o => btn(o.name, '.b', () => done([o.id, o.k], Rooms.name, o.name))));
}
function myName(then) {
  prompt('내 이름', '이 이름으로 출석됩니다. 처음 한 번만 적으면 됩니다.', nameBox(Rooms.name), '저장', s => { Rooms.name = tidy(s); then ? then() : toast(Rooms.name + ' 님으로 저장했습니다.'); });
}
function enter(id, name) {
  prompt(name, '만든 분이 정한 비밀번호를 넣어 주세요.', passBox(), '들어가기', async s => {
    const j = await Rooms.enter(id, name, s);
    if (!j) offline(); else if (j.ok) openRoom(Rooms.all.get(id)); else toast(j.error);
  });
}

/* ── 방 만들기 ── */
function make() {
  const n = el('input', { id: 'room-name', placeholder: '예: 1구역, 청년2부', maxLength: 40, autocomplete: 'off' }), m = el('textarea', { id: 'room-list', placeholder: '김은혜\n박성실\n이온유', spellcheck: false }); 
  const go = e => {
    e.preventDefault();
    const name = tidy(n.value, 40);
    if (!name) { toast('방 이름을 적어 주세요.'); n.focus(); return; }
    if (Rooms.mine().some(r => r.name === name)) return toast('같은 이름의 방이 이미 있습니다.');
    openRoom(Rooms.create(name, namesOf(m.value)));
    navigator.storage?.persist?.().catch(() => {});
  };
  show(home, null, bar('출석방 만들기', true), el('div.scroll', null, el('form', { onsubmit: go },
    el('label.f', null, '방 이름', n), el('label.f', null, '명단 (한 줄에 한 명)', m),
    el('p.s.gap', null, '명단과 출석 기록은 방을 만든 이 폰에서만 볼 수 있습니다.'),
    el('button.b.n.f', { type: 'submit' }, '방 만들기'))));
}

/* ── 방 ── */
let day = today();
function openRoom(r) { day = today(); roomView(r); }
function roomView(r) {
  const lab = el('span'), pick = el('input', { type: 'date', max: today(), ariaLabel: '날짜 고르기', onchange: () => { if (pick.value && pick.value <= today()) { day = pick.value; fresh(); } } });
  const n = el('b'), st = el('span'), box = el('input', { id: 'who', placeholder: '이름 적어서 출석', autocomplete: 'off', enterKeyHint: 'done' }), grid = el('div.grid'), none = el('p.empty', null, '명단이 비어 있습니다.\n이름을 적거나, 메뉴에서 명단을 넣어 주세요.');
  const next = btn('›', '', () => { const t = today(); if (day < t) { day = Rooms.days(r).find(d => d > day) ?? t; fresh(); } }, { ariaLabel: '다음 출석' });
  const prev = btn('‹', '', () => { const d = Rooms.days(r).filter(d => d < day).pop(); if (d) { day = d; fresh(); } else toast('이전 출석 기록이 없습니다.'); }, { ariaLabel: '지난 출석' });
  const go = e => { e.preventDefault(); const l = namesOf(box.value); if (!l.length) return; box.value = ''; toast(l.map(s => s + (Rooms.write(r, day, s) ? ' 님은 이미 출석하셨습니다.' : ' 님이 출석했습니다.')).join('\n')); };
  show(home, () => {
    const who = [...Rooms.list(r), ...Object.values(r.m).filter(m => m.removed && Rooms.here(r, day, m.id))], now = day === today(), top = grid.scrollTop;
    lab.textContent = dayLabel(day) + (now ? ' 오늘' : '') + ' ▾'; pick.value = day; next.disabled = now;
    n.textContent = `${who.filter(m => Rooms.here(r, day, m.id)).length}/${who.length}명`; st.textContent = state(r);
    none.hidden = !!who.length; grid.hidden = !who.length;
    grid.replaceChildren(...who.map(m => { const on = Rooms.here(r, day, m.id); return el(m.name.length > 5 ? 'button.long' : 'button', { type: 'button', ariaPressed: String(on), onclick: () => { Rooms.mark(r, day, m.id, !Rooms.here(r, day, m.id)); navigator.vibrate?.(20); } }, m.name, on && el('i.stamp', { ariaHidden: 'true' }, '출석')); }));
    grid.scrollTop = top;
  }, bar(r.name, true, '메뉴', () => roomMenu(r), el('div.r.day', null, prev, el('label', null, lab, pick), next), el('div.r.sum', null, n, st)),
  el('div.tools.wide', null, el('form', { onsubmit: go }, box, el('button.b.n', { type: 'submit' }, '출석')), el('div.two', null, btn('출석 받기', '.b', () => takeView(r)), btn('출석부 보내기', '.b.w', () => exportMenu(r)))), none, grid);
  room = r; Rooms.sync(r);
  if (Rooms.locked(r)) enter(r.id, r.name);
}
async function owner(r, set, done) {
  if (set.pass !== undefined && short(set.pass)) return;
  if (!r.shared) return done();
  if (!r.token && r.pass) { if (set.pass) r.pass = set.pass; done(); if (Rooms.all.has(r.id)) Rooms.touch(r); return; } // 아직 서버에 만들어지기 전
  const j = await Rooms.ask({ do: 'owner', id: r.id, owner: r.owner, ...set });
  if (!j) return offline();
  if (j.ok) { if (j.token) { r.token = j.token; Rooms.save(r); } done(); } else if (j.code === 404) done(); else toast(j.error);
}
/** 비밀번호를 정하면 다른 폰에서도 명단을 보며 함께 체크할 수 있음 */
function invite(r) {
  prompt(r.listed ? '비밀번호 바꾸기' : '함께 체크할 분 부르기', r.listed ? '바꾸면 다른 분들은 새 비밀번호를 다시 넣어야 합니다.' : '비밀번호를 정해 알려 주시면, 그분도 명단과 기록을 보며 함께 체크할 수 있습니다.', passBox(), '정하기', async pass => {
    if (short(pass)) return;
    Rooms.share(r); await Rooms.sync(r);
    owner(r, { pass }, () => { r.listed = true; Rooms.touch(r); toast('비밀번호를 정했습니다. 다른 분은 ‘다른 분 방 함께 체크하기’에서 들어옵니다.'); });
  });
}
function roomMenu(r) {
  const mine = !!r.owner, l = [['명단 고치기', () => rosterView(r)]];
  if (mine) l.push(['방 이름 바꾸기', () => prompt('방 이름 바꾸기', '', el('input', { id: 'room-name', value: r.name, maxLength: 40 }), '바꾸기', s => { const name = tidy(s, 40); owner(r, { name }, () => { r.name = name; r.err = ''; Rooms.touch(r); roomView(r); }); })]);
  if (mine) l.push([r.listed ? '비밀번호 바꾸기' : '함께 체크할 분 부르기', () => invite(r)], ['방 없애기', () => sure('방 없애기', `‘${r.name}’ 방과 출석 기록이 모두 지워지고 되돌릴 수 없습니다.`, '없애기', () => owner(r, { remove: true }, () => { Rooms.drop(r); home(); }))]);
  else l.push(['이 폰에서 방 빼기', () => sure('이 폰에서 방 빼기', '다른 폰의 방과 기록은 그대로 남습니다. 비밀번호를 넣으면 다시 들어올 수 있습니다.', '빼기', () => { Rooms.drop(r); home(); })]);
  menu(r.name, l);
}
function rosterView(r) {
  const m = el('textarea', { id: 'room-list', value: Rooms.list(r).map(x => x.name).join('\n'), spellcheck: false, style: 'min-height:46vh' });
  show(() => roomView(r), null, bar('명단 고치기', true), el('div.scroll', null, el('p.s', null, '한 줄에 한 명씩 적습니다. 지운 분의 지난 출석 기록은 남아 있습니다.'), el('div.gap', null, m), btn('명단 저장', '.b.n.f', () => { Rooms.roster(r, namesOf(m.value)); roomView(r); })));
}

/* ── 보내기 ── */
function exportMenu(r) {
  const t = monthOf(r, day.slice(0, 7));
  if (!t.days.length) return toast('이 달에는 출석 기록이 없습니다.');
  const out = (ext, make) => () => give(`${t.title}.${ext}`, () => make(t));
  menu(`${+day.slice(5, 7)}월 출석부 보내기`, [['엑셀 파일', out('xlsx', async t => toXlsx(t))], ['PDF 파일', out('pdf', toPdf)], ['이미지', out('png', toPng)]]);
}
/** 파일을 만든 뒤, 보내기나 저장을 고르게 함 */
async function give(name, make) {
  let file;
  try { const b = await make(); file = new File([b], name.replace(/[^\p{L}\p{N} ._-]/gu, ' '), { type: b.type }); } catch (e) { console.error(e); return toast('파일을 만들지 못했습니다.'); }
  if (saver) { try { await saver.save({ filename: file.name, data: file }); } catch (e) { if (e?.code !== 'declined') toast('여기서는 파일을 저장할 수 없습니다.'); } return; }
  const url = URL.createObjectURL(file), can = navigator.canShare?.({ files: [file] });
  const d = dialog('파일을 만들었습니다', el('p.s', null, file.name), can && btn('카톡 등으로 보내기', '.b', async () => { try { await navigator.share({ files: [file] }); d.close(); } catch (e) { if (e.name !== 'AbortError') toast('보내지 못했습니다. 파일로 저장해 주세요.'); } }), el('a.b.w', { href: url, download: file.name }, '파일로 저장'), btn('닫기', '.b.w', () => d.close()));
  d.addEventListener('close', () => setTimeout(() => URL.revokeObjectURL(url), 60000));
}

/* ── 출석 받기: 가까이 있는 분은 단추로, 나머지는 QR 로 ── */
async function takeView(r) {
  Rooms.share(r);
  const n = el('h1'), t = el('p', null, '가까이 있는 분들께 여는 중입니다.');
  show(() => roomView(r), () => { n.textContent = `오늘 ${Rooms.count(r, today())}명 출석`; }, bar(r.name, true), el('div.scroll.qr', null, n, t, qrCanvas(Rooms.url(r)), el('p', null, '이 QR을 찍어도 출석됩니다.'), btn('QR 그림 보내기', '.b.w', () => give(`${r.name} 출석 QR.png`, () => poster(r))),
    btn('그만 받기', '.b.n', async () => { roomView(r); await Rooms.ask({ do: 'close', id: r.id, token: r.token }); })));
  room = r;
  navigator.wakeLock?.request('screen').then(w => { if (t.isConnected) awake = w; else w.release(); }).catch(() => {});
  let p = null, j = null;
  try { p = await place(); if (p.acc > 500) p = null; } catch { /* QR 로만 받음 */ }
  if (p) { for (let i = 0; i < 20 && !r.token && !r.err && t.isConnected; i++) { await Rooms.sync(r); if (!r.token) await new Promise(ok => setTimeout(ok, 500)); } if (r.token) j = await Rooms.ask({ do: 'open', id: r.id, token: r.token, ...p }); }
  t.textContent = j?.ok ? '가까이 있는 분은 앱에서 ‘출석’만 누르면 됩니다. 한 시간 동안 열려 있습니다.' : p ? '인터넷이 되지 않아 가까운 폰에 열지 못했습니다. QR로 받아 주세요.' : '위치를 알 수 없어 QR로만 받습니다. 위치를 허용하면 단추로도 받을 수 있습니다.';
}

/* ── QR 찍기 ── */
let stream = null, loop = 0;
function stopCam() { clearTimeout(loop); stream?.getTracks().forEach(t => t.stop()); stream = null; }
const paper = document.createElement('canvas'), ink = paper.getContext('2d', { willReadFrequently: true });
let lib;
const needLib = () => lib ??= new Promise((ok, no) => { const s = el('script', { src: 'lib/jsQR.js', onload: ok, onerror: () => { lib = null; no(Error('jsQR')); } }); document.head.append(s); });
function decode(src, w, h, max) {
  const k = Math.min(1, max / Math.max(w, h)); paper.width = Math.round(w * k); paper.height = Math.round(h * k);
  ink.drawImage(src, 0, 0, paper.width, paper.height);
  const i = ink.getImageData(0, 0, paper.width, paper.height);
  return jsQR(i.data, i.width, i.height, { inversionAttempts: 'dontInvert' })?.data ?? '';
}
async function scan() {
  if (!Rooms.name) return myName(scan);
  const v = el('video', { playsInline: true, muted: true, autoplay: true }), msg = el('p', null, '카메라를 켜는 중입니다');
  v.setAttribute('playsinline', '');
  const shot = el('input', { type: 'file', accept: 'image/*', capture: 'environment', id: 'shot', onchange: async () => {
    const f = shot.files[0]; shot.value = ''; if (!f) return;
    const img = new Image(), u = URL.createObjectURL(f);
    try { await needLib(); img.src = u; await img.decode(); let s = ''; for (const m of [900, 1400, 600]) if ((s = decode(img, img.naturalWidth, img.naturalHeight, m))) break; found(s, true); } catch (e) { console.error(e); toast('사진을 읽지 못했습니다. 다시 찍어 주세요.'); } finally { URL.revokeObjectURL(u); }
  } });
  const found = (s, photo) => { const q = s && Rooms.check(s); if (q) { stopCam(); navigator.vibrate?.(120); done(q, Rooms.name); return true; } if (s) msg.textContent = '출석방 QR이 아닙니다.'; else if (photo) msg.textContent = '사진에서 QR을 찾지 못했습니다. 더 가까이 찍어 주세요.'; };
  show(home, null, v, el('div.aim'), el('div.up', null, btn('‹', '.back', home, { ariaLabel: '뒤로' }), btn(`${Rooms.name} 님 (이름 고치기)`, '.me', () => { stopCam(); myName(scan); })), el('div.down', null, msg, el('label', null, '사진으로 찍기', shot)));
  $('att').className = 'cam';
  try {
    const [s] = await Promise.all([navigator.mediaDevices.getUserMedia({ audio: false, video: { facingMode: 'environment', width: { ideal: 1280 }, height: { ideal: 720 } } }), needLib()]);
    if (!v.isConnected) return s.getTracks().forEach(t => t.stop());
    stream = s; v.srcObject = s; await v.play();
    msg.textContent = '출석 QR을 네모 안에 비춰 주세요';
    const look = () => { if (stream !== s) return; let t = ''; if (v.videoWidth) try { t = decode(v, v.videoWidth, v.videoHeight, 800); } catch (e) { console.error(e); } if (!found(t)) loop = setTimeout(look, 120); };
    look();
  } catch (e) { console.warn(e); if (v.isConnected) msg.textContent = '카메라를 켤 수 없습니다. 아래 ‘사진으로 찍기’를 누르거나, 설정에서 카메라를 허용해 주세요.'; }
}
async function done(q, name, where = '') {
  const r = Rooms.all.get(q[0]), s = el('div.stamp', { ariaHidden: 'true' }, '출석'), w = el('p', null, r?.name ?? where), t = el('p', null, '출석을 보내는 중입니다.');
  show(home, null, el('div.scroll', null, el('div.done', { ariaLive: 'polite' }, s, el('h1', null, name + ' 님'), w, t,
    btn('다른 분 이름으로 한 번 더', '.b.w', () => prompt('다른 분 출석', '휴대폰이 없는 분의 이름을 적어 주세요.', nameBox(), '출석', x => done(q, tidy(x), where))), btn('확인', '.b', home))));
  const j = await Rooms.checkIn(q, name, !!where);
  if (!t.isConnected) return;
  if (!j && where) { s.remove(); t.textContent = '보내지 못했습니다.\n인터넷을 확인하고 다시 눌러 주세요.'; return; }
  if (!j) { t.textContent = Rooms.closed ? '이 방은 아직 인터넷 연동 전입니다.\n폰에 저장해 두고, 연동되면 보냅니다.' : '출석을 폰에 저장했습니다.\n앱을 다시 열 때 인터넷이 되면 보냅니다.'; return; }
  if (!j.ok) { s.remove(); t.textContent = j.error; return; }
  w.textContent = j.room; t.textContent = dayLabel(j.date) + (j.already ? ' 이미 출석하셨습니다.' : ' 출석했습니다.');
}

/* ── 성경 ── */
const B = { b: disk.get('bible.b', 1), c: disk.get('bible.c', 1), size: disk.get('bible.size', 20), books: null, v: null, mode: 'read' };
const unit = b => b === 19 ? '편' : '장';
const text = async u => { const r = await fetch(u); if (!r.ok) throw Error(u); return r.text(); };
async function bible() {
  if (B.root) return;
  const where = btn('성경을 여는 중', '.where', pickBook), body = el('div.v.wide'), scroll = el('div.scroll', null, body);
  Object.assign(where.style, { flex: 1, textAlign: 'left', padding: 0, font: '24px dasan-head,sans-serif' });
  const q = el('input', { id: 'find', type: 'search', placeholder: '찾을 말씀 (예: 여호와는 나의 목자)', enterKeyHint: 'search', autocomplete: 'off' }), form = el('form', { hidden: true, onsubmit: e => { e.preventDefault(); q.blur(); find(q.value.trim()); } }, q);
  const foot = el('div.foot', null, el('div.two.wide', null, btn('‹ 이전 장', '.b.w', () => step(-1)), btn('다음 장 ›', '.b.w', () => step(1))));
  const zoom = d => { B.size = Math.max(16, Math.min(34, B.size + d)); disk.set('bible.size', B.size); body.style.setProperty('--fs', B.size + 'px'); };
  Object.assign(B, { root: true, where, body, scroll, form, q, foot });
  $('bible').replaceChildren(el('header.bar', null, el('div.r', null, where, btn('찾기', '', () => { form.hidden = !form.hidden; if (!form.hidden) q.focus(); else if (B.mode !== 'read') read(B.b, B.c); }), btn('가−', '', () => zoom(-2), { ariaLabel: '글자 작게' }), btn('가+', '', () => zoom(2), { ariaLabel: '글자 크게' })), form), scroll, foot);
  zoom(0);
  try {
    const [a, b] = await Promise.all([text('data/books.txt'), text('data/bible.txt')]);
    B.books = a.trim().split('\n').map(l => { const [n, c] = l.split('\t'); return { n, c: +c, at: [] }; });
    B.v = b.trim().split('\n').map(l => l.split('\t'));
    B.v.forEach(([b, c], i) => { const k = B.books[b - 1].at; k[c] ??= i; });
    read(B.b, B.c);
  } catch (e) { console.error(e); B.root = null; where.textContent = '성경을 열지 못했습니다'; body.replaceChildren(btn('다시 열기', '.b', bible)); }
}
const ref = v => `${B.books[v[0] - 1].n} ${v[1]}:${v[2]}`;
function read(b, c, at) {
  Object.assign(B, { b, c, mode: 'read' }); disk.set('bible.b', b); disk.set('bible.c', c);
  B.where.textContent = `${B.books[b - 1].n} ${c}${unit(b)} ▾`; B.foot.hidden = false;
  const out = []; let hit;
  for (let i = B.books[b - 1].at[c]; B.v[i] && +B.v[i][0] === b && +B.v[i][1] === c; i++) { const p = el('p', null, el('b', null, B.v[i][2]), B.v[i][3]); if (i === at) hit = p; out.push(p); }
  B.body.replaceChildren(...out); B.scroll.scrollTop = 0; hit?.scrollIntoView({ block: 'center' });
}
function step(d) {
  if (!B.v) return;
  let b = B.b, c = B.c + d;
  if (c < 1) { if (b === 1) return; c = B.books[--b - 1].c; } else if (c > B.books[b - 1].c) { if (b === 66) return; b++; c = 1; }
  read(b, c);
}
function find(s) {
  if (!B.v) return;
  if (s.length < 2) return toast('두 글자 이상 적어 주세요.');
  const w = s.split(/\s+/), l = []; let n = 0;
  B.v.forEach((v, i) => { if (w.every(x => v[3].includes(x)) && ++n <= 300) l.push(i); });
  B.mode = 'find'; B.foot.hidden = true;
  const paint = t => t.split(w[0]).flatMap((x, i) => i ? [el('mark', null, w[0]), x] : [x]);
  B.body.replaceChildren(el('p.s', null, n ? `${n}절을 찾았습니다.${n > 300 ? ' 앞의 300절만 보입니다.' : ''}` : '찾는 말씀이 없습니다.'), ...l.map(i => btn('', '', () => { B.form.hidden = true; read(+B.v[i][0], +B.v[i][1], i); })).map((e, k) => { const v = B.v[l[k]]; e.append(el('b', null, ref(v)), ...paint(v[3])); return e; }));
  B.scroll.scrollTop = 0;
}
function pickBook() {
  if (!B.v) return;
  B.mode = 'pick'; B.form.hidden = true; B.foot.hidden = true; B.where.textContent = '성경 고르기';
  const part = (t, a, b) => [el('h2.t', null, t), el('div.pick', null, B.books.slice(a, b).map((k, i) => btn(k.n, a + i + 1 === B.b ? '.on' : '', () => pickChapter(a + i + 1))))];
  B.body.replaceChildren(btn('읽던 곳으로 돌아가기', '.b.w', () => read(B.b, B.c)), ...part('구약 39권', 0, 39), ...part('신약 27권', 39, 66));
  B.scroll.scrollTop = 0; if (B.b > 39) B.body.children[3].scrollIntoView();
}
function pickChapter(b) {
  const k = B.books[b - 1];
  if (k.c === 1) return read(b, 1);
  B.where.textContent = `${k.n} 몇 ${unit(b)}?`;
  B.body.replaceChildren(btn('다른 책 고르기', '.b.w', pickBook), el('div.pick.n', null, Array.from({ length: k.c }, (_, i) => btn(String(i + 1), b === B.b && i + 1 === B.c ? '.on' : '', () => read(b, i + 1)))));
  B.scroll.scrollTop = 0;
}

/* ── 찬송가 (가사·악보는 저작권 때문에 싣지 않음) ── */
let hymns;
async function hymn() {
  if (hymns) return;
  const rows = el('div.rows'), scroll = el('div.scroll', null, el('p.s', null, '누르면 유튜브에서 찬송을 들을 수 있습니다. 가사와 악보는 한국찬송가공회에 저작권이 있어 싣지 않았습니다.'), rows);
  const q = el('input', { id: 'hymn-q', type: 'search', placeholder: '장 번호나 제목', autocomplete: 'off', oninput: () => { draw(q.value); scroll.scrollTop = 0; } });
  $('hymn').replaceChildren(el('header.bar', null, el('div.r', null, el('h1', null, '새찬송가')), q), scroll);
  try { hymns = (await text('data/hymns.txt')).trim().split('\n'); } catch { hymns = null; rows.replaceChildren(btn('다시 열기', '.b', hymn)); return; }
  const draw = s => {
    s = s.trim().replace(/^(\d+)\s*장$/, '$1'); const k = flat(s), num = /^\d+$/.test(s);
    const l = hymns.map((t, i) => [i + 1, t]).filter(([n, t]) => num ? String(n).startsWith(s) : flat(t).includes(k));
    rows.replaceChildren(...(l.length ? l.map(([n, t]) => el('a', { href: 'https://www.youtube.com/results?search_query=' + encodeURIComponent(`새찬송가 ${n}장 ${t}`), target: '_blank', rel: 'noopener' }, el('b', null, String(n)), el('span', null, t))) : [el('p.empty', null, '찾는 찬송이 없습니다.')]));
  };
  draw('');
}

/* ── 유튜브 ── */
const CHANNEL = 'https://www.youtube.com/channel/UCkod_nlZU68XS0ZSjyzvsog';
function tube() {
  if ($('tube').firstChild) return;
  const play = navigator.onLine !== false && !claude; // 채널에 올라온 영상을 최근 것부터 이어 보여 줌
  $('tube').replaceChildren(el('header.bar', null, el('div.r', null, el('h1', null, '고령다산교회 유튜브')), el('a.b.w', { href: CHANNEL + '/videos', target: '_blank', rel: 'noopener' }, '유튜브에서 채널 열기')),
    el('div.scroll', null, play ? el('iframe.film', { src: 'https://www.youtube.com/embed/videoseries?list=UUkod_nlZU68XS0ZSjyzvsog', title: '최근 영상', allow: 'encrypted-media; picture-in-picture; fullscreen', allowFullscreen: true, referrerPolicy: 'strict-origin-when-cross-origin' }) : el('p.empty', null, '위 단추를 누르면 유튜브에서 채널이 열립니다.'), play && el('p.s.gap', null, '최근 영상부터 나옵니다. 다른 영상은 화면 오른쪽 위 목록이나 ‘유튜브에서 채널 열기’에서 고르세요.')));
}

/* ── 메뉴와 시작 ── */
let tab = 'att';
const TAB = { att: () => {}, bible, hymn, tube };
function go(k) {
  if (k === tab) return;
  if (tab === 'att' && stream) home();
  tab = k;
  for (const b of $('nav').children) { const on = b.dataset.tab === k; $(b.dataset.tab).hidden = !on; if (on) b.setAttribute('aria-current', 'page'); else b.removeAttribute('aria-current'); }
  TAB[k]();
}
$('nav').addEventListener('click', e => { const k = e.target.dataset?.tab; if (k) go(k); });
// 방을 보는 동안 5초마다 받아 옴. 10분 넘게 그대로 두면 30초마다
let beat = 0, used = Date.now();
addEventListener('pointerdown', () => { used = Date.now(); }, true);
setInterval(() => { beat++; if (room && tab === 'att' && !document.hidden && (Date.now() - used < 600000 || beat % 6 === 0)) Rooms.sync(room); }, 5000);
addEventListener('online', () => Rooms.wake());
document.addEventListener('visibilitychange', () => { if (document.hidden) { if (stream) home(); } else { Rooms.wake(); fresh?.(); } });
// 다른 창에서 고친 것을 이어받음
addEventListener('storage', e => { if (e.key?.startsWith('dasan.room.')) { const id = room?.id; Rooms.load(); if (id && Rooms.all.has(id)) roomView(Rooms.all.get(id)); else if (!up) fresh?.(); } });

Rooms.load(); home(); Rooms.wake();
// 휴대폰 카메라로 방 QR 을 찍어 열린 경우: 이름만 있으면 바로 출석
const shot = Rooms.check(QR + location.search);
if (shot) { history.replaceState(null, '', location.pathname); Rooms.name ? done(shot, Rooms.name) : myName(() => done(shot, Rooms.name)); }
if (!claude && (location.protocol === 'https:' || location.hostname === 'localhost')) navigator.serviceWorker?.register('sw.js').catch(() => {});
}
