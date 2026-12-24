// エヒロイの画面のつなぎ込み。URL の見分けと ZIP は core.js（EHiroi）、中継は ../worker/index.mjs。
(function () {
  'use strict';

  const E = window.EHiroi;
  const STORE = 'e-hiroi.settings';
  // 同時に読む画像の数。中継とアメブロに一度に負担をかけないよう少なくする
  const PARALLEL = 3;

  const $ = (id) => document.getElementById(id);
  const urlInput = $('url');
  const msg = $('msg');
  const relay = $('relay');
  const relayUrl = $('relayUrl');
  const relayKey = $('relayKey');
  const relayMsg = $('relayMsg');
  const sheet = $('sheet');
  const frames = $('frames');
  const zipBtn = $('zip');
  const zipMsg = $('zipMsg');
  const ig = $('ig');
  const igFrame = $('igFrame');

  let settings = E.sanitizeSettings(null);
  try { settings = E.parseSettings(localStorage.getItem(STORE)); } catch (e) { /* 保存できない端末では毎回入れる */ }
  relayUrl.value = settings.relay;
  relayKey.value = settings.key;
  if (!settings.relay || !settings.key) relay.open = true;

  // いま表示している記事。新しく拾い直したら generation を進め、古い読み込みの結果を捨てる
  let current = null;
  let generation = 0;

  $('relayForm').addEventListener('submit', (e) => {
    e.preventDefault();
    const u = E.normalizeRelayUrl(relayUrl.value);
    if (!u) { relayMsg.textContent = 'https で始まる中継の URL を入れてください'; return; }
    if (relayKey.value.length < 16 || relayKey.value.length > 200) { relayMsg.textContent = '合言葉は 16〜200 文字です（中継に登録したものと同じ）'; return; }
    settings = { relay: u, key: relayKey.value };
    relayUrl.value = u;
    try { localStorage.setItem(STORE, JSON.stringify(settings)); relayMsg.textContent = '保存しました'; }
    catch (err) { relayMsg.textContent = 'この端末には保存できません。開いているあいだだけ使います'; }
  });
  $('relayClear').addEventListener('click', () => {
    settings = E.sanitizeSettings(null);
    relayUrl.value = '';
    relayKey.value = '';
    try { localStorage.removeItem(STORE); } catch (err) { /* 消せなくても画面の値は空にした */ }
    relayMsg.textContent = '消しました';
  });

  function clearSheet() {
    generation++;
    if (current) current.items.forEach((it) => { if (it.objectUrl) URL.revokeObjectURL(it.objectUrl); });
    current = null;
    frames.replaceChildren();
    sheet.hidden = true;
    zipMsg.textContent = '';
  }

  function relayFetch(path) {
    return fetch(settings.relay + path, { headers: { 'X-Access-Key': settings.key }, credentials: 'omit', referrerPolicy: 'no-referrer' });
  }

  async function errorText(res) {
    try { const j = await res.json(); if (j && typeof j.error === 'string') return j.error.slice(0, 200); } catch (e) { /* 本文が JSON でない */ }
    if (res.status === 403) return '中継に断られました。中継の ALLOWED_ORIGINS にこのページのアドレスが入っているか確かめてください';
    return '中継から HTTP ' + res.status + ' が返りました';
  }

  $('pickForm').addEventListener('submit', async (e) => {
    e.preventDefault();
    const input = E.classifyInput(urlInput.value);
    msg.textContent = '';
    ig.hidden = true;
    igFrame.replaceChildren();
    if (input.kind === 'instagram') { clearSheet(); showInstagram(input); return; }
    if (input.kind === 'empty') { msg.textContent = '記事の URL を貼ってください'; return; }
    if (input.kind === 'ameblo-not-entry') { msg.textContent = 'ブログのトップではなく、記事 1 本のページ（〜/entry-数字.html）の URL を貼ってください'; return; }
    if (input.kind === 'instagram-not-post') { msg.textContent = 'Instagram は投稿 1 件のページ（instagram.com/p/〜）の URL を貼ってください'; return; }
    if (input.kind !== 'ameblo') { msg.textContent = 'アメブロの記事の URL を貼ってください（ほかのサイトには対応していません）'; return; }
    if (!settings.relay || !settings.key) { relay.open = true; msg.textContent = '先に「中継の設定」を保存してください'; relayUrl.focus(); return; }

    clearSheet();
    const gen = generation;
    const btn = $('go');
    btn.disabled = true;
    msg.textContent = '記事を読んでいます…';
    try {
      const res = await relayFetch('/entry?url=' + encodeURIComponent(input.url));
      if (gen !== generation) return;
      if (!res.ok) { msg.textContent = await errorText(res); return; }
      const data = E.parseEntryResponse(await res.json());
      if (!data) { msg.textContent = '中継の答えが読めませんでした'; return; }
      if (!data.images.length) { msg.textContent = 'この記事の本文に画像は見つかりませんでした'; return; }
      msg.textContent = '';
      showSheet(data);
    } catch (err) {
      if (gen === generation) msg.textContent = '中継に届きませんでした。中継の URL、ネットの接続、中継の ALLOWED_ORIGINS にこのページのアドレスが入っているかを確かめてください';
    } finally {
      btn.disabled = false;
    }
  });

  function showInstagram(input) {
    ig.hidden = false;
    const show = $('igShow');
    show.hidden = false;
    show.onclick = () => {
      const frame = document.createElement('iframe');
      frame.src = input.embedUrl;
      frame.title = 'Instagram の投稿（公式の埋め込み）';
      frame.loading = 'lazy';
      frame.referrerPolicy = 'strict-origin-when-cross-origin';
      igFrame.replaceChildren(frame);
      show.hidden = true;
    };
  }

  function showSheet(data) {
    current = { blogId: data.blogId, entryId: data.entryId, items: [] };
    $('sheetTitle').textContent = data.title;
    $('count').textContent = String(data.images.length);
    data.images.forEach((src, i) => {
      const item = { src, name: E.fileName(data.blogId, data.entryId, i, src), blob: null, objectUrl: '', checked: true };
      const li = document.createElement('li');
      li.className = 'frame loading';
      const no = document.createElement('span');
      no.className = 'frame-no num';
      no.textContent = String(i + 1).padStart(2, '0');
      const box = document.createElement('div');
      box.className = 'frame-img';
      const foot = document.createElement('div');
      foot.className = 'frame-foot';
      const pick = document.createElement('label');
      pick.className = 'frame-pick';
      const check = document.createElement('input');
      check.type = 'checkbox';
      check.checked = true;
      check.addEventListener('change', () => { item.checked = check.checked; updateZip(); });
      pick.append(check, document.createTextNode('選ぶ'));
      const save = document.createElement('button');
      save.type = 'button';
      save.className = 'btn small';
      save.textContent = '保存';
      save.disabled = true;
      save.setAttribute('aria-label', (i + 1) + ' 枚目を保存');
      save.addEventListener('click', () => download(item.objectUrl, item.name));
      foot.append(pick, save);
      li.append(no, box, foot);
      frames.append(li);
      Object.assign(item, { li, box, check, save });
      current.items.push(item);
    });
    sheet.hidden = false;
    updateZip();
    loadAll(generation);
  }

  async function loadAll(gen) {
    const queue = current.items.slice();
    const worker = async () => {
      while (queue.length && gen === generation) await loadOne(queue.shift(), gen);
    };
    await Promise.all(Array.from({ length: PARALLEL }, worker));
    if (gen === generation) updateZip();
  }

  async function loadOne(item, gen) {
    try {
      const res = await relayFetch('/image?u=' + encodeURIComponent(item.src));
      if (gen !== generation) return;
      if (!res.ok) throw new Error(await errorText(res));
      const blob = await res.blob();
      if (gen !== generation) return;
      item.blob = blob;
      item.objectUrl = URL.createObjectURL(blob);
      const img = document.createElement('img');
      img.src = item.objectUrl;
      img.alt = item.li.querySelector('.frame-no').textContent + ' 枚目の画像';
      img.decoding = 'async';
      item.box.replaceChildren(img);
      item.save.disabled = false;
      item.li.classList.remove('loading');
    } catch (err) {
      if (gen !== generation) return;
      const p = document.createElement('p');
      p.className = 'frame-err';
      p.textContent = '読めませんでした';
      item.box.replaceChildren(p);
      item.check.checked = false;
      item.check.disabled = true;
      item.checked = false;
      item.li.classList.remove('loading');
      item.li.classList.add('failed');
    }
    updateZip();
  }

  function selected() {
    return current ? current.items.filter((it) => it.checked && it.blob) : [];
  }
  function updateZip() {
    const n = selected().length;
    zipBtn.disabled = n === 0;
    zipBtn.textContent = n ? '選んだ ' + n + ' 枚を ZIP で保存' : '選んだ画像を ZIP で保存';
  }
  function setAll(on) {
    if (!current) return;
    current.items.forEach((it) => { if (!it.check.disabled) { it.check.checked = on; it.checked = on; } });
    updateZip();
  }
  $('selAll').addEventListener('click', () => setAll(true));
  $('selNone').addEventListener('click', () => setAll(false));

  function download(href, name) {
    if (!href) return;
    const a = document.createElement('a');
    a.href = href;
    a.download = name;
    document.body.append(a);
    a.click();
    a.remove();
  }

  zipBtn.addEventListener('click', async () => {
    const items = selected();
    if (!items.length || !current) return;
    const gen = generation;
    zipBtn.disabled = true;
    zipMsg.textContent = 'まとめています…';
    try {
      const files = [];
      for (const it of items) files.push({ name: it.name, data: new Uint8Array(await it.blob.arrayBuffer()) });
      if (gen !== generation) return;
      const url = URL.createObjectURL(new Blob([E.makeZip(files)], { type: 'application/zip' }));
      download(url, current.blogId + '_' + current.entryId + '.zip');
      setTimeout(() => URL.revokeObjectURL(url), 60000);
      zipMsg.textContent = files.length + ' 枚をまとめました';
    } catch (err) {
      zipMsg.textContent = 'まとめられませんでした（端末のメモリが足りないかもしれません）';
    } finally {
      updateZip();
    }
  });
})();
