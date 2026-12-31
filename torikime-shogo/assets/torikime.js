/* トリキメ照合：旧版と新版の OpenAPI 定義（3.0・3.1）を比べて、変更を「壊れる・要注意・安全」に分ける
   画面（app.js）と Web Worker（worker.js）の両方から読む。Node からも require して試せる。
   判定は「送る側（リクエスト）」と「受け取る側（レスポンス）」で向きを変える。
   例: 選択肢（enum）の削除は、リクエストでは壊れる（送っていた値が拒否される）が、レスポンスでは安全。 */
(function (root) {
'use strict';

const Y = (typeof module !== 'undefined' && module.exports) ? require('./yaml.js') : root.TorikimeYaml;

const METHODS = ['get', 'put', 'post', 'delete', 'options', 'head', 'patch', 'trace'];
const LEVELS = ['breaking', 'caution', 'safe'];
const LEVEL_JA = {breaking: '壊れる', caution: '要注意', safe: '安全'};
const IN_JA = {query: 'クエリ', path: 'パス', header: 'ヘッダー', cookie: 'Cookie'};
const inJa = w => IN_JA[w] || String(w);
const MAX_DEPTH = 64;     // スキーマの入れ子をたどる深さの上限
const MAX_CHANGES = 3000; // これより多い変更は数えるだけにする（画面が固まらないように）
const MAX_REF_HOPS = 64;  // $ref が $ref を指す連鎖の上限

const hasOwn = (o, k) => o != null && Object.prototype.hasOwnProperty.call(o, k);
const isObj = v => v != null && typeof v === 'object' && !Array.isArray(v);
const jsonKey = v => { try { return JSON.stringify(v); } catch (e) { return String(v); } };
const show = v => {
  if (typeof v === 'string') return v;
  const s = jsonKey(v);
  return s === undefined ? String(v) : s;
};

/* ---------- 読み込み ---------- */

/* JSON.parse の「position 123」から行番号を出す */
function jsonErrorLine(text, msg) {
  const m = /position (\d+)/.exec(msg) || /line (\d+)/.exec(msg);
  if (!m) return 0;
  if (/line \d+/.test(m[0])) return +m[1];
  return text.slice(0, +m[1]).split('\n').length;
}

function load(text) {
  if (typeof text !== 'string') text = '';
  text = text.replace(/^\uFEFF/, '');
  if (!text.trim()) return {ok: false, error: '中身がありません。OpenAPI の定義（YAML か JSON）を貼り付けてください', line: 0};
  if (text.length > Y.MAX_CHARS) return {ok: false, error: '大きすぎるため読みません（' + Y.MAX_CHARS.toLocaleString('ja-JP') + ' 文字まで）', line: 0};
  let doc, format;
  if (/^\s*[{[]/.test(text)) {
    format = 'JSON';
    try { doc = JSON.parse(text); } catch (e) {
      // 「{openapi: 3.0.3, ...}」のような YAML の { } の書き方かもしれないので、YAML としても読んでみる
      const r = Y.parse(text);
      if (!r.ok) return {ok: false, error: 'JSON として読めません（カンマや括弧の閉じ忘れがないか確かめてください）', line: jsonErrorLine(text, String(e.message))};
      format = 'YAML';
      doc = Y.toJS(r.doc);
    }
  } else {
    format = 'YAML';
    const r = Y.parse(text);
    if (!r.ok) return {ok: false, error: 'YAML として読めません：' + r.error.msg, line: r.error.line};
    doc = Y.toJS(r.doc);
  }
  if (!isObj(doc)) return {ok: false, error: 'OpenAPI の定義になっていません（いちばん外側が「キー: 値」の形ではありません）', line: 0};
  if (hasOwn(doc, 'swagger')) return {ok: false, error: 'Swagger 2.0 の定義には対応していません。OpenAPI 3.0・3.1 の定義を使ってください', line: 0};
  if (!hasOwn(doc, 'openapi')) return {ok: false, error: '先頭に「openapi: 3.0.3」のような版の指定が見つかりません', line: 0};
  let version = doc.openapi;
  // YAML で引用符なしに「openapi: 3.0」と書くと数値の 3 として読まれるため、小数点以下を戻す
  if (typeof version === 'number') version = Number.isInteger(version) ? version.toFixed(1) : String(version);
  version = String(version);
  if (!/^3\.\d/.test(version)) return {ok: false, error: 'openapi の版「' + version + '」には対応していません（3.0・3.1 に対応）', line: 0};
  const notes = [];
  if (!/^3\.[01](\.|$)/.test(version)) notes.push('版 ' + version + ' は 3.1 として比べます');
  const paths = isObj(doc.paths) ? doc.paths : {};
  let ops = 0;
  for (const p of Object.keys(paths)) if (isObj(paths[p])) for (const m of METHODS) if (isObj(paths[p][m])) ops++;
  const info = isObj(doc.info) ? doc.info : {};
  return {
    ok: true, doc, format, version, notes,
    title: typeof info.title === 'string' ? info.title : '',
    apiVersion: info.version != null ? show(info.version) : '',
    pathCount: Object.keys(paths).length, opCount: ops,
    schemaCount: isObj(doc.components) && isObj(doc.components.schemas) ? Object.keys(doc.components.schemas).length : 0,
  };
}

/* ---------- $ref ---------- */

function pointer(doc, ref) {
  if (typeof ref !== 'string' || ref[0] !== '#') return undefined;
  const body = ref.slice(1);
  if (body === '') return doc;
  if (body[0] !== '/') return undefined;
  let cur = doc;
  for (const raw of body.slice(1).split('/')) {
    let seg;
    try { seg = decodeURIComponent(raw); } catch (e) { seg = raw; }
    seg = seg.replace(/~1/g, '/').replace(/~0/g, '~');
    if (cur == null || typeof cur !== 'object' || !hasOwn(cur, seg)) return undefined;
    cur = cur[seg];
  }
  return cur;
}

/* $ref をたどった先と、最初に名前の付いた参照（#/components/schemas/Room → Room）を返す */
function deref(doc, node) {
  let name = null, ref = null, hops = 0;
  while (isObj(node) && typeof node.$ref === 'string') {
    if (++hops > MAX_REF_HOPS) return {node: undefined, name, ref, broken: '参照の連鎖が長すぎます'};
    const r = node.$ref;
    if (r[0] !== '#') return {node: undefined, name: name || r, ref: ref || r, external: r};
    if (!ref) { ref = r; name = refName(r); }
    const next = pointer(doc, r);
    if (next === undefined) return {node: undefined, name, ref, broken: r};
    node = next;
  }
  return {node, name, ref};
}
function refName(r) {
  const seg = String(r).split('/').pop() || r;
  try { return decodeURIComponent(seg).replace(/~1/g, '/').replace(/~0/g, '~'); } catch (e) { return seg; }
}

/* ---------- 変更の集め方 ---------- */

/* 同じ部品（components/schemas の 1 つ）の変更は、使っている操作がいくつあっても 1 件にまとめ、
   「使われている所」に操作を足していく */
function Collector() {
  this.list = [];
  this.byKey = new Map();
  this.frames = [];
  this.overflow = 0;
  this.notes = [];
  this.noteSet = new Set();
}
Collector.prototype.note = function (msg) {
  if (this.noteSet.has(msg) || this.noteSet.size >= 30) return;
  this.noteSet.add(msg);
  this.notes.push(msg);
};
Collector.prototype.add = function (c) {
  const key = [c.comp || '', c.comp ? '' : (c.op || ''), c.loc || '', c.kind, c.dir || '', c.msg].join('\u0001');
  let ch = this.byKey.get(key);
  if (!ch) {
    if (this.list.length >= MAX_CHANGES) { this.overflow++; return null; }
    ch = {
      level: c.level, kind: c.kind, dir: c.dir || null, msg: c.msg,
      comp: c.comp || null, loc: c.loc || '', before: c.before, after: c.after,
      where: [], order: this.list.length,
    };
    this.byKey.set(key, ch);
    this.list.push(ch);
  }
  if (c.op) addWhere(ch, c.op, c.ctx);
  for (const f of this.frames) f.add(ch);
  return ch;
};
function addWhere(ch, op, ctx) {
  const label = op + (ctx ? ' ' + ctx : '');
  if (!ch.where.includes(label)) ch.where.push(label);
}

/* ---------- スキーマの比較 ---------- */

function typeSet(s) {
  if (!isObj(s)) return null;
  let t = s.type;
  if (t === undefined) {
    // type を書かずに properties や items だけを書いた定義は、形から型を決める（type: object を書き足しただけで「壊れる」と出ないように）
    if (isObj(s.properties) || hasOwn(s, 'additionalProperties') || Array.isArray(s.required)) t = 'object';
    else if (hasOwn(s, 'items')) t = 'array';
    else return null;
  }
  t = Array.isArray(t) ? t.slice() : [t];
  const set = new Set(t.filter(x => typeof x === 'string'));
  if (s.nullable === true) set.add('null');
  return set;
}
/* integer は number に含まれる（number を受け付けるなら integer も受け付ける） */
function covers(set, t) { return set.has(t) || (t === 'integer' && set.has('number')); }
function subset(a, b) { for (const t of a) if (!covers(b, t)) return false; return true; }
const typeLabel = set => set && set.size ? [...set].join(' / ') : '指定なし';

/* allOf を 1 つのスキーマに重ねる（properties と required は合わせ、そのほかは後のものを使う） */
function flatten(doc, s, depth) {
  if (!isObj(s) || !Array.isArray(s.allOf) || depth > MAX_DEPTH) return s;
  const out = {};
  for (const k of Object.keys(s)) if (k !== 'allOf') out[k] = s[k];
  const props = Object.assign({}, isObj(s.properties) ? s.properties : {});
  const req = new Set(Array.isArray(s.required) ? s.required : []);
  for (const part of s.allOf) {
    const p = flatten(doc, deref(doc, part).node, depth + 1);
    if (!isObj(p)) continue;
    for (const k of Object.keys(p)) {
      if (k === 'properties' && isObj(p.properties)) { for (const n of Object.keys(p.properties)) if (!hasOwn(props, n)) props[n] = p.properties[n]; }
      else if (k === 'required' && Array.isArray(p.required)) p.required.forEach(r => req.add(r));
      else if (!hasOwn(out, k)) out[k] = p[k];
    }
  }
  if (Object.keys(props).length) out.properties = props;
  if (req.size) out.required = [...req];
  return out;
}

/* 上限・下限を {v, excl} にそろえる（3.0 の exclusiveMaximum: true と、3.1 の exclusiveMaximum: 数値の両方） */
function bound(s, side) {
  const incl = side === 'upper' ? s.maximum : s.minimum;
  const ex = side === 'upper' ? s.exclusiveMaximum : s.exclusiveMinimum;
  let b = null;
  if (typeof incl === 'number') b = {v: incl, excl: ex === true};
  if (typeof ex === 'number') {
    const e = {v: ex, excl: true};
    if (!b) b = e;
    else if (side === 'upper' ? (e.v < b.v || (e.v === b.v)) : (e.v > b.v || (e.v === b.v))) b = e;
  }
  return b;
}
const boundLabel = (b, side) => b == null ? 'なし' : (side === 'upper' ? (b.excl ? b.v + ' 未満' : b.v + ' 以下') : (b.excl ? b.v + ' より大きい' : b.v + ' 以上'));
/* 新しい境界のほうが厳しいか（値の範囲が狭くなったか） */
function stricterBound(a, b, side) {
  if (b == null) return false;
  if (a == null) return true;
  if (side === 'upper') return b.v < a.v || (b.v === a.v && b.excl && !a.excl);
  return b.v > a.v || (b.v === a.v && b.excl && !a.excl);
}

const LIMITS = [
  ['maxLength', 'upper', '文字数の上限'], ['minLength', 'lower', '文字数の下限'],
  ['maxItems', 'upper', '要素の数の上限'], ['minItems', 'lower', '要素の数の下限'],
  ['maxProperties', 'upper', '項目の数の上限'], ['minProperties', 'lower', '項目の数の下限'],
];

function addlState(s) {
  if (!hasOwn(s, 'additionalProperties') || s.additionalProperties === true) return 'open';
  if (s.additionalProperties === false) return 'closed';
  if (isObj(s.additionalProperties)) return Object.keys(s.additionalProperties).length ? 'schema' : 'open';
  return 'open';
}

function Differ(A, B) {
  this.A = A; this.B = B;
  this.c = new Collector();
  this.memo = new Map();
  this.active = new Set();
}

/* 判定を向きで選ぶ。req: リクエストのときの level、res: レスポンスのときの level */
function pick(dir, req, res) { return dir === 'request' ? req : res; }
/* 制限の変更の種類（直し方の表を引くための名前） */
function limitKind(dir, level) {
  if (level === 'breaking') return 'constraint-stricter';
  if (level === 'caution') return 'constraint-looser-response';
  return dir === 'request' ? 'constraint-looser' : 'constraint-narrowed-response';
}

Differ.prototype.add = function (st, level, kind, msg, extra) {
  const c = Object.assign({level, kind, msg, dir: st.dir, op: st.op, ctx: st.ctx, comp: st.comp, loc: locOf(st)}, extra || {});
  return this.c.add(c);
};
function locOf(st) {
  if (st.comp) return st.comp + (st.rel.length ? ' › ' + st.rel.join(' › ') : '');
  return st.rel.join(' › ');
}
const child = (st, name) => Object.assign({}, st, {rel: st.rel.concat(name), depth: st.depth + 1});

Differ.prototype.schema = function (a0, b0, st) {
  if (st.depth > MAX_DEPTH) return;
  const ra = deref(this.A.doc, a0), rb = deref(this.B.doc, b0);
  if (ra.broken) this.c.note('旧版の参照 ' + ra.broken + ' の先が見つかりません');
  if (rb.broken) this.c.note('新版の参照 ' + rb.broken + ' の先が見つかりません');
  if (ra.external || rb.external) {
    this.c.note('別のファイルへの参照（' + (rb.external || ra.external) + '）は中身を比べられません');
    if ((ra.external || '') !== (rb.external || '')) this.add(st, 'caution', 'ref-changed', '参照先が変わった（' + (ra.external || ra.name || 'なし') + ' → ' + (rb.external || rb.name || 'なし') + '）', {before: ra.external || ra.name, after: rb.external || rb.name});
    return;
  }
  // 部品（components/schemas）に入ったら、場所をその部品からの相対で書き直す
  const name = rb.name || ra.name;
  if (name && (ra.ref || rb.ref)) {
    st = Object.assign({}, st, {comp: name, rel: []});
    if (ra.ref && rb.ref && ra.name !== rb.name) {
      this.add(st, 'caution', 'ref-renamed', '部品の名前が変わった（' + ra.name + ' → ' + rb.name + '。生成したコードの型の名前が変わる）', {before: ra.name, after: rb.name});
    }
  }
  const key = (ra.ref || '') + '\u0001' + (rb.ref || '') + '\u0001' + st.dir;
  const keyed = !!(ra.ref && rb.ref);
  if (keyed) {
    if (this.active.has(key)) return;  // 自分自身を含む部品（木構造など）。一度たどれば十分
    if (this.memo.has(key)) {
      for (const ch of this.memo.get(key)) { if (st.op) addWhere(ch, st.op, st.ctx); for (const f of this.c.frames) f.add(ch); }
      return;
    }
    this.active.add(key);
    const frame = new Set();
    this.c.frames.push(frame);
    try { this.schemaBody(ra.node, rb.node, st); } finally {
      this.c.frames.pop();
      this.active.delete(key);
      this.memo.set(key, frame);
    }
    return;
  }
  this.schemaBody(ra.node, rb.node, st);
};

Differ.prototype.schemaBody = function (a, b, st) {
  if (a === undefined && b === undefined) return;
  if (a === true || b === true || a === false || b === false) {
    if (a !== b) this.add(st, 'caution', 'schema-changed', 'スキーマが ' + show(a) + ' から ' + show(b) + ' に変わった');
    return;
  }
  if (!isObj(a) || !isObj(b)) return;
  a = flatten(this.A.doc, a, 0);
  b = flatten(this.B.doc, b, 0);
  const dir = st.dir;

  // 型
  const ta = typeSet(a), tb = typeSet(b);
  let typeBroken = false;
  if (ta && tb) {
    const ca = new Set([...ta].filter(t => t !== 'null')), cb = new Set([...tb].filter(t => t !== 'null'));
    const same = ca.size === cb.size && subset(ca, cb) && subset(cb, ca) && [...ca].every(t => cb.has(t));
    if (!same && (ca.size || cb.size)) {
      const widened = subset(ca, cb), narrowed = subset(cb, ca);
      const level = dir === 'request' ? (widened ? 'safe' : 'breaking') : (narrowed && cb.size ? 'safe' : 'breaking');
      const kind = level === 'safe' ? (dir === 'request' ? 'type-widened' : 'type-narrowed') : 'type-changed';
      this.add(st, level, kind, '型が変わった（' + typeLabel(ca) + ' → ' + typeLabel(cb) + '）', {before: typeLabel(ca), after: typeLabel(cb)});
      if (level === 'breaking') typeBroken = true;
    }
    const na = ta.has('null'), nb = tb.has('null');
    if (!na && nb) this.add(st, pick(dir, 'safe', 'breaking'), dir === 'request' ? 'nullable-added-request' : 'nullable-added-response', dir === 'request' ? 'null も受け付けるようになった' : 'null が返ることがあるようになった');
    if (na && !nb) this.add(st, pick(dir, 'breaking', 'safe'), dir === 'request' ? 'nullable-removed-request' : 'nullable-removed-response', dir === 'request' ? 'null を受け付けなくなった' : 'null が返らなくなった');
  } else if (ta && !tb) {
    this.add(st, pick(dir, 'safe', 'caution'), 'type-removed', '型の指定がなくなった（' + typeLabel(ta) + ' → 指定なし）');
  } else if (!ta && tb) {
    this.add(st, pick(dir, 'breaking', 'safe'), dir === 'request' ? 'type-restricted' : 'type-narrowed', '型が決められた（指定なし → ' + typeLabel(tb) + '）');
    typeBroken = dir === 'request';
  }
  if (typeBroken && !(ta && tb && [...ta].some(t => tb.has(t) && (t === 'object' || t === 'array')))) return;

  // format
  if ((a.format || null) !== (b.format || null)) {
    this.add(st, 'caution', 'format-changed', 'format が変わった（' + (a.format || 'なし') + ' → ' + (b.format || 'なし') + '）', {before: a.format, after: b.format});
  }

  // 選択肢（enum）
  const ea = Array.isArray(a.enum) ? a.enum : null, eb = Array.isArray(b.enum) ? b.enum : null;
  if (ea && eb) {
    const ka = new Map(ea.map(v => [jsonKey(v), v])), kb = new Map(eb.map(v => [jsonKey(v), v]));
    const removed = [...ka.keys()].filter(k => !kb.has(k)).map(k => ka.get(k));
    const added = [...kb.keys()].filter(k => !ka.has(k)).map(k => kb.get(k));
    if (removed.length) this.add(st, pick(dir, 'breaking', 'safe'), dir === 'request' ? 'enum-removed-request' : 'enum-removed-response', '選択肢 ' + removed.map(show).join('、') + ' がなくなった', {before: removed.map(show).join('、')});
    if (added.length) this.add(st, pick(dir, 'safe', 'caution'), dir === 'request' ? 'enum-added-request' : 'enum-added-response', '選択肢 ' + added.map(show).join('、') + ' が増えた', {after: added.map(show).join('、')});
  } else if (!ea && eb) {
    this.add(st, pick(dir, 'breaking', 'safe'), dir === 'request' ? 'enum-restricted-request' : 'enum-removed-response', '値が選択肢（' + eb.map(show).join('、') + '）に限られた');
  } else if (ea && !eb) {
    this.add(st, pick(dir, 'safe', 'caution'), dir === 'request' ? 'enum-added-request' : 'enum-added-response', '選択肢の制限がなくなった（どんな値も来る）');
  }

  // const
  if (hasOwn(a, 'const') || hasOwn(b, 'const')) {
    const ha = hasOwn(a, 'const'), hb = hasOwn(b, 'const');
    if (ha && hb && jsonKey(a.const) !== jsonKey(b.const)) this.add(st, 'breaking', 'const-changed', '決まった値（const）が変わった（' + show(a.const) + ' → ' + show(b.const) + '）');
    else if (!ha && hb) this.add(st, pick(dir, 'breaking', 'safe'), 'const-changed', '値が ' + show(b.const) + ' だけに決められた');
    else if (ha && !hb) this.add(st, pick(dir, 'safe', 'caution'), 'const-removed', '決まった値（const）の制限がなくなった');
  }

  // 既定値
  if (hasOwn(a, 'default') || hasOwn(b, 'default')) {
    const ha = hasOwn(a, 'default'), hb = hasOwn(b, 'default');
    if (!ha || !hb || jsonKey(a.default) !== jsonKey(b.default)) {
      const msg = ha && hb ? '既定値が変わった（' + show(a.default) + ' → ' + show(b.default) + '）'
        : hb ? '既定値 ' + show(b.default) + ' が決められた' : '既定値（' + show(a.default) + '）がなくなった';
      this.add(st, 'caution', 'default-changed', msg, {before: ha ? show(a.default) : null, after: hb ? show(b.default) : null});
    }
  }

  // 長さ・数・範囲の制限
  for (const [key, side, label] of LIMITS) {
    const va = typeof a[key] === 'number' ? {v: a[key], excl: false} : null;
    const vb = typeof b[key] === 'number' ? {v: b[key], excl: false} : null;
    if ((va && va.v) === (vb && vb.v) && !!va === !!vb) continue;
    this.limit(st, va, vb, side, label + '（' + key + '）', v => v == null ? 'なし' : String(v.v));
  }
  for (const side of ['upper', 'lower']) {
    const ba = bound(a, side), bb = bound(b, side);
    if (jsonKey(ba) === jsonKey(bb)) continue;
    this.limit(st, ba, bb, side, side === 'upper' ? '値の上限' : '値の下限', v => boundLabel(v, side));
  }
  if ((a.pattern || null) !== (b.pattern || null)) {
    const msg = !a.pattern ? '形式の制限（pattern）が付いた' : !b.pattern ? '形式の制限（pattern）がなくなった' : '形式の制限（pattern）が変わった';
    const tighter = !!b.pattern;
    const level = dir === 'request' ? (tighter ? 'breaking' : 'safe') : (a.pattern ? 'caution' : 'safe');
    this.add(st, level, limitKind(dir, level), msg + (a.pattern ? '（旧 ' + a.pattern + '）' : '') + (b.pattern ? '（新 ' + b.pattern + '）' : ''), {before: a.pattern, after: b.pattern});
  }
  if (jsonKey(a.multipleOf) !== jsonKey(b.multipleOf)) {
    const tighter = b.multipleOf !== undefined;
    const level = dir === 'request' ? (tighter ? 'breaking' : 'safe') : (a.multipleOf !== undefined ? 'caution' : 'safe');
    this.add(st, level, limitKind(dir, level), '倍数の制限（multipleOf）が変わった（' + show(a.multipleOf === undefined ? 'なし' : a.multipleOf) + ' → ' + show(b.multipleOf === undefined ? 'なし' : b.multipleOf) + '）');
  }
  if (!!a.uniqueItems !== !!b.uniqueItems) {
    if (b.uniqueItems) this.add(st, pick(dir, 'breaking', 'safe'), limitKind(dir, pick(dir, 'breaking', 'safe')), '要素の重複が許されなくなった（uniqueItems）');
    else this.add(st, pick(dir, 'safe', 'caution'), limitKind(dir, pick(dir, 'safe', 'caution')), '要素が重複することがあるようになった（uniqueItems）');
  }

  // 非推奨・読み書きの向き
  if (!a.deprecated && b.deprecated === true) this.add(st, 'caution', 'deprecated', '非推奨（deprecated）になった');
  if (!!a.readOnly !== !!b.readOnly || !!a.writeOnly !== !!b.writeOnly) {
    const lab = s => s.readOnly ? '読み取り専用' : s.writeOnly ? '書き込み専用' : '読み書きとも';
    this.add(st, 'caution', 'readwrite-changed', '読み書きの扱いが変わった（' + lab(a) + ' → ' + lab(b) + '）');
  }

  // 項目（properties）
  const pa = isObj(a.properties) ? a.properties : {}, pb = isObj(b.properties) ? b.properties : {};
  const reqA = new Set(Array.isArray(a.required) ? a.required : []), reqB = new Set(Array.isArray(b.required) ? b.required : []);
  const skip = (doc, s) => { const n = deref(doc, s).node; return isObj(n) && (dir === 'request' ? n.readOnly === true : n.writeOnly === true); };
  const closedB = addlState(b) === 'closed';
  for (const n of Object.keys(pa)) {
    if (hasOwn(pb, n)) continue;
    if (skip(this.A.doc, pa[n])) continue;
    if (dir === 'response') this.add(child(st, n), 'breaking', 'prop-removed-response', '項目 ' + n + ' がなくなった');
    else this.add(child(st, n), closedB ? 'breaking' : 'caution', 'prop-removed-request', '項目 ' + n + ' がなくなった' + (closedB ? '（送ると拒否される）' : '（送っても使われない）'));
  }
  for (const n of Object.keys(pb)) {
    if (hasOwn(pa, n)) continue;
    if (skip(this.B.doc, pb[n])) continue;
    if (dir === 'request' && reqB.has(n)) this.add(child(st, n), 'breaking', 'prop-added-required', '必須の項目 ' + n + ' が増えた');
    else this.add(child(st, n), 'safe', 'prop-added', (dir === 'request' ? '任意の項目 ' : '項目 ') + n + ' が増えた');
  }
  for (const n of Object.keys(pa)) {
    if (!hasOwn(pb, n)) continue;
    const cst = child(st, n);
    if (!(skip(this.B.doc, pb[n]) && skip(this.A.doc, pa[n]))) {
      if (!reqA.has(n) && reqB.has(n)) this.add(cst, pick(dir, 'breaking', 'safe'), dir === 'request' ? 'prop-required' : 'prop-required-response', '項目 ' + n + ' が必須になった');
      if (reqA.has(n) && !reqB.has(n)) this.add(cst, pick(dir, 'safe', 'breaking'), dir === 'request' ? 'prop-optional-request' : 'prop-optional-response', dir === 'request' ? '項目 ' + n + ' が任意になった' : '項目 ' + n + ' が必須でなくなった（返らないことがある）');
    }
    this.schema(pa[n], pb[n], cst);
  }

  // 決めていない項目（additionalProperties）
  const sa = addlState(a), sbs = addlState(b);
  if (sa !== sbs) {
    if (sbs === 'closed') this.add(st, pick(dir, 'breaking', 'safe'), dir === 'request' ? 'additional-closed' : 'additional-closed-response', '定義にない項目を受け付けなくなった（additionalProperties: false）');
    else if (sa === 'closed') this.add(st, pick(dir, 'safe', 'caution'), dir === 'request' ? 'additional-open-request' : 'additional-open', '定義にない項目が' + (dir === 'request' ? '送れる' : '返る') + 'ようになった（additionalProperties）');
  }
  if (sa === 'schema' && sbs === 'schema') this.schema(a.additionalProperties, b.additionalProperties, child(st, '{名前}'));

  // 配列の要素
  if (hasOwn(a, 'items') && hasOwn(b, 'items') && !Array.isArray(a.items) && !Array.isArray(b.items)) this.schema(a.items, b.items, child(st, '[]'));

  // oneOf / anyOf
  this.variants(a, b, st);

  // discriminator
  const da = isObj(a.discriminator) ? a.discriminator : null, db = isObj(b.discriminator) ? b.discriminator : null;
  if (da && db && da.propertyName !== db.propertyName) this.add(st, 'breaking', 'discriminator-changed', '見分ける項目（discriminator）が変わった（' + da.propertyName + ' → ' + db.propertyName + '）');
  else if ((da && db && jsonKey(da.mapping) !== jsonKey(db.mapping)) || (!!da !== !!db)) this.add(st, 'caution', 'composition-changed', '見分け方（discriminator）が変わった');
};

Differ.prototype.limit = function (st, va, vb, side, label, fmt) {
  const dir = st.dir;
  const stricter = stricterBound(va, vb, side);
  const level = dir === 'request' ? (stricter ? 'breaking' : 'safe') : (stricter ? 'safe' : 'caution');
  const kind = limitKind(dir, level);
  this.add(st, level, kind, label + 'が' + (stricter ? '厳しくなった' : '緩くなった') + '（' + fmt(va) + ' → ' + fmt(vb) + '）', {before: fmt(va), after: fmt(vb)});
};

Differ.prototype.variants = function (a, b, st) {
  const dir = st.dir;
  const kindOf = s => Array.isArray(s.oneOf) ? 'oneOf' : Array.isArray(s.anyOf) ? 'anyOf' : null;
  const ka = kindOf(a), kb = kindOf(b);
  if (!ka && !kb) return;
  if (!ka || !kb) {
    this.add(st, 'caution', 'composition-changed', '組み立て（' + (ka || 'なし') + ' → ' + (kb || 'なし') + '）が変わった。中身は個別に確かめてください');
    return;
  }
  if (ka !== kb) this.add(st, 'caution', 'composition-changed', '組み立てが ' + ka + ' から ' + kb + ' に変わった');
  const label = (s, i) => isObj(s) && typeof s.$ref === 'string' ? refName(s.$ref) : (isObj(s) && typeof s.title === 'string' ? s.title : '候補' + (i + 1));
  const ma = new Map(), mb = new Map();
  a[ka].forEach((s, i) => ma.set(label(s, i), s));
  b[kb].forEach((s, i) => mb.set(label(s, i), s));
  for (const [n] of ma) if (!mb.has(n)) this.add(st, pick(dir, 'breaking', 'safe'), dir === 'request' ? 'variant-removed-request' : 'variant-removed-response', '候補 ' + n + ' がなくなった（' + kb + '）');
  for (const [n] of mb) if (!ma.has(n)) this.add(st, pick(dir, 'safe', 'caution'), dir === 'request' ? 'variant-added-request' : 'variant-added-response', '候補 ' + n + ' が増えた（' + kb + '）');
  for (const [n, s] of ma) if (mb.has(n)) this.schema(s, mb.get(n), child(st, n));
};

/* ---------- 操作の比較 ---------- */

/* パスの変数名だけが違うもの（/rooms/{id} と /rooms/{roomId}）は同じパスとして扱う */
const normPath = p => String(p).replace(/\{[^}]*\}/g, '{}');
const pathVars = p => (String(p).match(/\{[^}]*\}/g) || []).map(v => v.slice(1, -1));

function collectOps(L) {
  const doc = L.doc, out = new Map();
  const paths = isObj(doc.paths) ? doc.paths : {};
  for (const p of Object.keys(paths)) {
    const item = deref(doc, paths[p]).node;
    if (!isObj(item)) continue;
    for (const m of METHODS) {
      if (!isObj(item[m])) continue;
      out.set(m.toUpperCase() + ' ' + normPath(p), {method: m.toUpperCase(), path: p, item, op: item[m]});
    }
  }
  return out;
}

function paramKey(p, vars) {
  const where = String(p.in || '');
  if (where === 'path') { const i = vars.indexOf(p.name); return 'path#' + (i < 0 ? p.name : i); }
  return where + ':' + (where === 'header' ? String(p.name).toLowerCase() : String(p.name));
}
function effectiveParams(doc, o) {
  const vars = pathVars(o.path);
  const out = new Map();
  for (const list of [o.item.parameters, o.op.parameters]) {
    if (!Array.isArray(list)) continue;
    for (const raw of list) {
      const p = deref(doc, raw).node;
      if (!isObj(p) || typeof p.name !== 'string' || typeof p.in !== 'string') continue;
      out.set(paramKey(p, vars), p);
    }
  }
  return out;
}
function paramStyle(p) {
  const style = p.style || (p.in === 'query' || p.in === 'cookie' ? 'form' : 'simple');
  const explode = typeof p.explode === 'boolean' ? p.explode : style === 'form';
  return style + (explode ? '・explode' : '');
}
function paramSchema(p) {
  if (hasOwn(p, 'schema')) return p.schema;
  if (isObj(p.content)) { const k = Object.keys(p.content)[0]; if (k && isObj(p.content[k])) return p.content[k].schema; }
  return undefined;
}

/* 認証の要件を「方式:スコープ」の並びに直す。空の要件 {} は「認証なしでも呼べる」 */
function securityOf(doc, op) {
  const list = Array.isArray(op.security) ? op.security : (Array.isArray(doc.security) ? doc.security : []);
  const reqs = list.filter(isObj).map(r => Object.keys(r).sort().map(k => k + (Array.isArray(r[k]) && r[k].length ? ':' + r[k].slice().sort().join(',') : '')).join(' + '));
  return {anon: reqs.length === 0 || reqs.includes(''), reqs: reqs.filter(Boolean)};
}

Differ.prototype.run = function () {
  const A = this.A, B = this.B, c = this.c;
  const oa = collectOps(A), ob = collectOps(B);
  const top = {dir: null, op: null, ctx: '', comp: null, rel: [], depth: 0};

  for (const [k, o] of oa) {
    if (ob.has(k)) continue;
    this.add(Object.assign({}, top, {op: o.method + ' ' + o.path}), 'breaking', 'op-removed', '操作 ' + o.method + ' ' + o.path + ' がなくなった');
  }
  for (const [k, o] of ob) {
    if (oa.has(k)) continue;
    this.add(Object.assign({}, top, {op: o.method + ' ' + o.path}), 'safe', 'op-added', '操作 ' + o.method + ' ' + o.path + ' が増えた');
  }
  for (const [k, a] of oa) {
    const b = ob.get(k);
    if (!b) continue;
    this.operation(a, b, Object.assign({}, top, {op: b.method + ' ' + b.path}));
  }

  this.servers(top);
  this.schemes(top);

  const list = c.list.slice().sort((x, y) => LEVELS.indexOf(x.level) - LEVELS.indexOf(y.level) || x.order - y.order);
  const counts = {breaking: 0, caution: 0, safe: 0};
  for (const ch of list) counts[ch.level]++;
  return {changes: list, counts, overflow: c.overflow, notes: c.notes};
};

Differ.prototype.operation = function (a, b, st) {
  const A = this.A.doc, B = this.B.doc;
  if (a.path !== b.path) {
    this.add(st, 'caution', 'path-param-renamed', 'パスの変数名が変わった（' + a.path + ' → ' + b.path + '。呼び出す URL は同じ）', {before: a.path, after: b.path});
  }
  if (!a.op.deprecated && b.op.deprecated === true) this.add(st, 'caution', 'op-deprecated', '操作が非推奨（deprecated）になった');
  if (a.op.operationId && b.op.operationId && a.op.operationId !== b.op.operationId) {
    this.add(st, 'caution', 'operationid-changed', 'operationId が変わった（' + a.op.operationId + ' → ' + b.op.operationId + '）', {before: a.op.operationId, after: b.op.operationId});
  }

  // 認証
  const sa = securityOf(A, a.op), sb = securityOf(B, b.op);
  if (sa.anon && !sb.anon) this.add(st, 'breaking', 'security-required', '認証が必要になった（' + sb.reqs.join(' または ') + '）');
  else if (!sa.anon && sb.anon) this.add(st, 'caution', 'security-relaxed', '認証なしでも呼べるようになった');
  else if (!sa.anon && !sb.anon && jsonKey(sa.reqs.slice().sort()) !== jsonKey(sb.reqs.slice().sort())) {
    const keeps = sa.reqs.every(r => sb.reqs.includes(r));
    if (keeps) this.add(st, 'safe', 'security-added-option', '認証の方法が増えた（' + sb.reqs.filter(r => !sa.reqs.includes(r)).join('、') + '）');
    else this.add(st, 'breaking', 'security-changed', '認証の方法・権限（スコープ）が変わった（' + sa.reqs.join(' または ') + ' → ' + sb.reqs.join(' または ') + '）', {before: sa.reqs.join(' / '), after: sb.reqs.join(' / ')});
  }

  // パラメータ
  const pa = effectiveParams(A, a), pb = effectiveParams(B, b);
  const reqSt = Object.assign({}, st, {dir: 'request', ctx: '', rel: []});
  for (const [k, p] of pa) {
    if (pb.has(k)) continue;
    this.add(reqSt, 'caution', 'param-removed', inJa(p.in) + 'パラメータ ' + p.name + ' がなくなった（送っても使われない）');
  }
  for (const [k, p] of pb) {
    if (pa.has(k)) continue;
    if (p.required === true || p.in === 'path') this.add(reqSt, 'breaking', 'param-added-required', '必須の' + inJa(p.in) + 'パラメータ ' + p.name + ' が増えた');
    else this.add(reqSt, 'safe', 'param-added', '任意の' + inJa(p.in) + 'パラメータ ' + p.name + ' が増えた');
  }
  for (const [k, p] of pa) {
    const q = pb.get(k);
    if (!q) continue;
    const pst = Object.assign({}, st, {dir: 'request', ctx: inJa(q.in) + 'パラメータ ' + q.name, rel: []});
    if (p.required !== true && q.required === true && q.in !== 'path') this.add(pst, 'breaking', 'param-required', inJa(q.in) + 'パラメータ ' + q.name + ' が必須になった');
    if (p.required === true && q.required !== true && q.in !== 'path') this.add(pst, 'safe', 'param-optional', inJa(q.in) + 'パラメータ ' + q.name + ' が任意になった');
    if (paramStyle(p) !== paramStyle(q)) this.add(pst, 'breaking', 'param-style', inJa(q.in) + 'パラメータ ' + q.name + ' の書き方（style・explode）が変わった（' + paramStyle(p) + ' → ' + paramStyle(q) + '）');
    if (!p.deprecated && q.deprecated === true) this.add(pst, 'caution', 'deprecated', inJa(q.in) + 'パラメータ ' + q.name + ' が非推奨（deprecated）になった');
    this.schema(paramSchema(p), paramSchema(q), pst);
  }

  // リクエスト本文
  const ba = deref(A, a.op.requestBody).node, bb = deref(B, b.op.requestBody).node;
  const bst = Object.assign({}, st, {dir: 'request', ctx: 'リクエスト本文', rel: []});
  if (!isObj(ba) && isObj(bb)) {
    if (bb.required === true) this.add(bst, 'breaking', 'body-added-required', 'リクエスト本文が必須になった');
    else this.add(bst, 'safe', 'body-added', 'リクエスト本文を送れるようになった（任意）');
  } else if (isObj(ba) && !isObj(bb)) {
    this.add(bst, 'caution', 'body-removed', 'リクエスト本文を受け取らなくなった（送っても使われない）');
  } else if (isObj(ba) && isObj(bb)) {
    if (ba.required !== true && bb.required === true) this.add(bst, 'breaking', 'body-required', 'リクエスト本文が必須になった');
    if (ba.required === true && bb.required !== true) this.add(bst, 'safe', 'body-optional', 'リクエスト本文が任意になった');
    this.content(ba.content, bb.content, bst, 'リクエスト本文');
  }

  // 応答
  const ra = isObj(a.op.responses) ? a.op.responses : {}, rb = isObj(b.op.responses) ? b.op.responses : {};
  const norm = code => String(code).replace(/x/g, 'X');
  const mapA = new Map(Object.keys(ra).map(k => [norm(k), ra[k]])), mapB = new Map(Object.keys(rb).map(k => [norm(k), rb[k]]));
  const success = code => /^2/.test(code);
  for (const [code] of mapA) {
    if (mapB.has(code)) continue;
    const rst = Object.assign({}, st, {dir: 'response', ctx: '', rel: []});
    if (success(code)) this.add(rst, 'breaking', 'status-removed-success', '成功の応答 ' + code + ' がなくなった');
    else this.add(rst, 'caution', 'status-removed', '応答 ' + code + ' の定義がなくなった');
  }
  for (const [code] of mapB) {
    if (mapA.has(code)) continue;
    const rst = Object.assign({}, st, {dir: 'response', ctx: '', rel: []});
    if (/^[23]/.test(code)) this.add(rst, 'caution', 'status-added-success', '応答 ' + code + ' が増えた（呼ぶ側が想定していない' + (success(code) ? '成功' : '転送') + 'の応答）');
    else this.add(rst, 'safe', 'status-added', '応答 ' + code + ' の定義が増えた');
  }
  for (const [code, r0] of mapA) {
    if (!mapB.has(code)) continue;
    const r1 = deref(A, r0).node, r2 = deref(B, mapB.get(code)).node;
    if (!isObj(r1) || !isObj(r2)) continue;
    const rst = Object.assign({}, st, {dir: 'response', ctx: '応答 ' + code, rel: []});
    this.content(r1.content, r2.content, rst, '応答 ' + code);
    this.headers(r1.headers, r2.headers, rst, code);
  }
};

Differ.prototype.content = function (ca, cb, st, label) {
  ca = isObj(ca) ? ca : {}; cb = isObj(cb) ? cb : {};
  const na = new Map(Object.keys(ca).map(k => [k.toLowerCase().replace(/\s/g, ''), k]));
  const nb = new Map(Object.keys(cb).map(k => [k.toLowerCase().replace(/\s/g, ''), k]));
  const req = st.dir === 'request';
  for (const [n, k] of na) if (!nb.has(n)) this.add(st, 'breaking', req ? 'media-removed-request' : 'media-removed-response', label + 'の形式 ' + k + ' がなくなった');
  for (const [n, k] of nb) if (!na.has(n)) this.add(st, 'safe', 'media-added', label + 'の形式 ' + k + ' が増えた');
  for (const [n, k] of na) {
    if (!nb.has(n)) continue;
    const ma = ca[k], mb = cb[nb.get(n)];
    if (!isObj(ma) || !isObj(mb)) continue;
    const many = na.size > 1 || nb.size > 1;
    this.schema(ma.schema, mb.schema, Object.assign({}, st, {ctx: many ? label + '（' + nb.get(n) + '）' : label, rel: []}));
  }
};

Differ.prototype.headers = function (ha, hb, st, code) {
  ha = isObj(ha) ? ha : {}; hb = isObj(hb) ? hb : {};
  const low = o => new Map(Object.keys(o).map(k => [k.toLowerCase(), k]));
  const la = low(ha), lb = low(hb);
  for (const [n, k] of la) {
    if (n === 'content-type') continue;
    if (!lb.has(n)) this.add(st, 'breaking', 'header-removed', '応答 ' + code + ' のヘッダー ' + k + ' がなくなった');
  }
  for (const [n, k] of lb) if (!la.has(n) && n !== 'content-type') this.add(st, 'safe', 'header-added', '応答 ' + code + ' のヘッダー ' + k + ' が増えた');
  for (const [n, k] of la) {
    if (!lb.has(n)) continue;
    const h1 = deref(this.A.doc, ha[k]).node, h2 = deref(this.B.doc, hb[lb.get(n)]).node;
    if (!isObj(h1) || !isObj(h2)) continue;
    const hst = Object.assign({}, st, {ctx: '応答 ' + code + ' のヘッダー ' + lb.get(n), rel: []});
    if (h1.required === true && h2.required !== true) this.add(hst, 'breaking', 'header-optional', 'ヘッダー ' + lb.get(n) + ' が必須でなくなった（返らないことがある）');
    this.schema(paramSchema(h1), paramSchema(h2), hst);
  }
};

Differ.prototype.servers = function (top) {
  const urls = d => (Array.isArray(d.servers) ? d.servers : []).filter(isObj).map(s => String(s.url || ''));
  const ua = urls(this.A.doc), ub = urls(this.B.doc);
  for (const u of ua) if (!ub.includes(u)) this.add(top, 'caution', 'server-removed', '接続先のサーバー ' + u + ' がなくなった');
  for (const u of ub) if (!ua.includes(u)) this.add(top, 'safe', 'server-added', '接続先のサーバー ' + u + ' が増えた');
};

Differ.prototype.schemes = function (top) {
  const get = d => isObj(d.components) && isObj(d.components.securitySchemes) ? d.components.securitySchemes : {};
  const sa = get(this.A.doc), sb = get(this.B.doc);
  for (const n of Object.keys(sa)) {
    if (!hasOwn(sb, n)) continue;
    const a = deref(this.A.doc, sa[n]).node, b = deref(this.B.doc, sb[n]).node;
    if (!isObj(a) || !isObj(b)) continue;
    const pick2 = s => jsonKey([s.type, s.in, s.name, String(s.scheme || '').toLowerCase(), s.bearerFormat, s.openIdConnectUrl]);
    if (pick2(a) !== pick2(b)) this.add(top, 'breaking', 'scheme-changed', '認証方式 ' + n + ' の設定（種類・送り方・名前）が変わった');
    else if (jsonKey(a.flows) !== jsonKey(b.flows)) this.add(top, 'caution', 'scheme-flows-changed', '認証方式 ' + n + ' のトークンの取り方（flows）が変わった');
  }
};

function compare(oldText, newText) {
  const A = load(oldText), B = load(newText);
  if (!A.ok || !B.ok) return {ok: false, old: A, new: B};
  const d = new Differ(A, B);
  const r = d.run();
  const strip = L => ({format: L.format, version: L.version, title: L.title, apiVersion: L.apiVersion, pathCount: L.pathCount, opCount: L.opCount, schemaCount: L.schemaCount, notes: L.notes});
  return Object.assign({ok: true, old: strip(A), new: strip(B)}, r);
}

/* ---------- 直し方と解説 ---------- */

const ADVICE = {
  'op-removed': ['この操作を呼んでいる箇所を探し、代わりの操作に切り替える。', 'すぐに消さず deprecated: true を付けて残し、呼び出しがなくなったのをログで確かめてから消す。消す日は事前に知らせる（Sunset ヘッダーなど）。', 'path-sakujo'],
  'op-added': ['使う場合だけ対応すればよい。', '対応は要らない。', null],
  'op-deprecated': ['代わりの操作への移行を計画する。', '代わりの操作と、使えなくなる予定の日を説明に書く。', 'path-sakujo'],
  'operationid-changed': ['定義からクライアントのコードを作り直し、呼び出している関数名を直す。', '理由がなければ operationId は変えない。生成したコードの関数名が変わり、呼ぶ側のコードが壊れる。', null],
  'path-param-renamed': ['URL は同じなので通信は変わらない。生成したコードの引数名が変わることがあるので、作り直して確かめる。', '理由がなければ変数名は変えない。', null],
  'param-removed': ['このパラメータを送っている箇所を消す。ほかのパラメータに意味が移っていないか説明を確かめる。', 'しばらくは受け取って無視し（拒否しない）、使えなくなったことを説明に書く。', 'hissu-ka'],
  'param-added-required': ['すべての呼び出しで、このパラメータを送るように直す。', '任意（required: false）にして、送られないときの既定の動きを決める。どうしても必須にするなら、新しい版のパスに分ける。', 'hissu-ka'],
  'param-added': ['必要なら使う。', '対応は要らない。', null],
  'param-required': ['すべての呼び出しで、このパラメータを送るように直す。', '任意のまま、送られないときの既定の動きを決める。必須にするなら新しい版に分ける。', 'hissu-ka'],
  'param-optional': ['そのままで動く。', '対応は要らない。', null],
  'param-style': ['配列やオブジェクトの送り方（区切り文字・繰り返し方）を新しい書式に合わせる。', '古い書式もしばらく受け付ける。', 'hissu-ka'],
  'body-added-required': ['リクエスト本文を送るように直す。', '本文がないときの動きを決めて、任意のままにする。', 'hissu-ka'],
  'body-required': ['リクエスト本文を必ず送るように直す。', '本文がないときの動きを決めて、任意のままにする。', 'hissu-ka'],
  'body-added': ['必要なら使う。', '対応は要らない。', null],
  'body-optional': ['そのままで動く。', '対応は要らない。', null],
  'body-removed': ['本文を送るのをやめる（送っても使われない）。', 'しばらくは本文を受け取って無視する。', 'hissu-ka'],
  'media-removed-request': ['残っている形式（Content-Type）で送るように直す。', '古い形式もしばらく受け付ける。', 'path-sakujo'],
  'media-removed-response': ['受け取る形式（Accept）を、残っている形式に直す。', '古い形式もしばらく返す。', 'path-sakujo'],
  'media-added': ['必要なら使う。', '対応は要らない。', null],
  'status-removed-success': ['成功の判定を新しいステータスコードに合わせる（200 だけを成功と見ていないか）。', '成功のコードは変えない。変えるなら新しい版に分ける。', 'path-sakujo'],
  'status-removed': ['そのコードを前提にした処理が残っていないか確かめる。', '説明から外しただけか、実際に返さなくなったのかを書く。', 'path-sakujo'],
  'status-added-success': ['2xx をまとめて成功として扱っているか確かめる。決まったコードだけを見ていると、失敗として扱ってしまう。', '新しいコードを返す条件を説明に書き、事前に知らせる。', 'path-sakujo'],
  'status-added': ['必要ならそのコードの扱いを足す。', '対応は要らない。', null],
  'header-removed': ['このヘッダーを読んでいる箇所を直す。', 'しばらくは返し続け、説明に非推奨と書く。', 'koumoku-sakujo'],
  'header-optional': ['このヘッダーがない応答も扱えるようにする。', '常に返せるなら必須のままにする。', 'koumoku-sakujo'],
  'header-added': ['必要なら使う。', '対応は要らない。', null],
  'prop-removed-response': ['この項目を読んでいる箇所を探し、項目がない場合の扱いを入れる。', 'すぐに消さず deprecated: true を付けて返し続け、次のメジャー版で消す。', 'koumoku-sakujo'],
  'prop-removed-request': ['この項目を送るのをやめる。', 'しばらくは受け取って無視する（拒否しない）。', 'koumoku-sakujo'],
  'prop-added-required': ['すべての呼び出しで、この項目を送るように直す。', '任意にして既定値を決める。必須にするなら新しい版で。', 'hissu-ka'],
  'prop-added': ['必要なら使う。知らない項目が来ても失敗しない読み方になっているかだけ確かめる。', '対応は要らない。', null],
  'prop-required': ['すべての呼び出しで、この項目を送るように直す。', '任意のまま既定値を決める。必須にするなら新しい版で。', 'hissu-ka'],
  'prop-required-response': ['そのままで動く。', '対応は要らない。', null],
  'prop-optional-request': ['そのままで動く。', '対応は要らない。', null],
  'prop-optional-response': ['この項目がない応答も扱えるようにする（ないときの既定の扱いを入れる）。', '常に返せるなら required に残す。', 'koumoku-sakujo'],
  'type-changed': ['この項目の型（例: 数値 → 文字列）に合わせて読み書きを直す。生成したコードは作り直す。', '型は変えずに、新しい型の項目を別の名前で足し、古い項目を deprecated にする。', 'kata-henkou'],
  'type-widened': ['そのままで動く。', '対応は要らない。', 'kata-henkou'],
  'type-narrowed': ['そのままで動く。', '対応は要らない。', 'kata-henkou'],
  'type-restricted': ['送っている値が新しい型に合うか確かめる。', '既存の呼び出しが送っている値の型を、ログで確かめてから決める。', 'kata-henkou'],
  'type-removed': ['どんな型の値が来ても止まらないか確かめる。', '型を外した理由を説明に書く。', 'kata-henkou'],
  'nullable-added-response': ['null が来たときの扱いを入れる。', 'null を返さず、項目を省くか既定値を返す。', 'kata-henkou'],
  'nullable-added-request': ['そのままで動く。', '対応は要らない。', null],
  'nullable-removed-request': ['null を送っている箇所を直す（項目を省くか、値を入れる）。', 'null もしばらく受け付ける。', 'kata-henkou'],
  'nullable-removed-response': ['そのままで動く。', '対応は要らない。', null],
  'format-changed': ['日付や数値の桁など、format に合わせた変換を確かめる（例: int32 → int64 は 32 ビットの変数からはみ出す。date → date-time は時刻が付く）。', 'format を変える理由と影響を説明に書く。', 'kata-henkou'],
  'enum-removed-request': ['送っている値が、なくなった選択肢でないか確かめ、残っている値に直す。', '古い値もしばらく受け付け、新しい値に読み替える。', 'sentakushi'],
  'enum-restricted-request': ['送っている値が、選択肢の中にあるか確かめる。', '既存の呼び出しが送っている値をログで確かめてから選択肢を決める。', 'sentakushi'],
  'enum-added-request': ['必要なら新しい値を使う。', '対応は要らない。', 'sentakushi'],
  'enum-added-response': ['知らない値が来ても止まらないように、「そのほか」の扱いを入れる（switch の default など）。', '新しい値を足すことを事前に知らせる。説明に「値は増えることがある」と書いておく。', 'sentakushi'],
  'enum-removed-response': ['そのままで動く。', '対応は要らない。', 'sentakushi'],
  'const-changed': ['決まった値を新しい値に合わせる。', '値は変えずに、新しい値を使う項目や候補を別に足す。', 'sentakushi'],
  'const-removed': ['どんな値が来ても止まらないか確かめる。', '制限を外した理由を説明に書く。', 'sentakushi'],
  'default-changed': ['この項目を省いて送っている呼び出しは、新しい既定値で動く。前と同じ動きが要るなら、値を明示して送る。', '既定値を変えると、省いて送るすべての呼び出しの動きが変わる。変えるなら事前に知らせる。', 'kitei-chi'],
  'constraint-stricter': ['送る値が新しい制限（長さ・範囲・形式）に収まるか確かめ、入力のチェックをそろえる。', '既存のデータや呼び出しが新しい制限に収まるか、ログで確かめてから厳しくする。', 'seiyaku'],
  'constraint-looser-response': ['受け取る値の長さや範囲を固定で見ていないか（画面の幅、データベースの列の長さ、入力チェック）確かめる。', '広げた範囲を説明に書き、事前に知らせる。', 'seiyaku'],
  'constraint-looser': ['そのままで動く。', '対応は要らない。', 'seiyaku'],
  'constraint-narrowed-response': ['そのままで動く。', '対応は要らない。', 'seiyaku'],
  'additional-closed': ['定義にない項目を送っていないか確かめる。', '知らない項目は拒否せず無視する。', 'seiyaku'],
  'additional-closed-response': ['そのままで動く。', '対応は要らない。', null],
  'additional-open': ['知らない項目が来ても失敗しない読み方（厳しすぎる型チェックを緩める）にする。', '対応は要らない。', 'seiyaku'],
  'additional-open-request': ['そのままで動く。', '対応は要らない。', null],
  'deprecated': ['代わりへの移行を計画する。', '代わりのものと、消す予定の日を説明に書く。', 'koumoku-sakujo'],
  'readwrite-changed': ['送る・受け取るの対象に入るかが変わる。送っている箇所と読んでいる箇所を確かめる。', 'readOnly・writeOnly を変える理由を説明に書く。', 'koumoku-sakujo'],
  'variant-removed-request': ['なくなった形の値を送っていないか確かめる。', 'しばらくは古い形も受け付ける。', 'sentakushi'],
  'variant-added-response': ['知らない形の値が来ても止まらないようにする。', '新しい形を足すことを事前に知らせる。', 'sentakushi'],
  'variant-added-request': ['必要なら使う。', '対応は要らない。', null],
  'variant-removed-response': ['そのままで動く。', '対応は要らない。', null],
  'composition-changed': ['組み立て（oneOf・anyOf・allOf・discriminator）の変更は自動では判定しきれないので、送る値と受け取る値を手で確かめる。', '変える理由と、送る値・返す値の例を説明に書く。', 'sentakushi'],
  'discriminator-changed': ['値の種類を見分ける項目を新しい名前に直す。', '見分ける項目の名前は変えない。', 'sentakushi'],
  'schema-changed': ['送る値と受け取る値を手で確かめる。', '変える理由を説明に書く。', null],
  'ref-changed': ['参照先のファイルの中身を手で見比べる。', '参照先を変えた理由を説明に書く。', null],
  'ref-renamed': ['生成したコードの型の名前が変わる。作り直して、型の名前を使っている箇所を直す。', '理由がなければ部品の名前は変えない。', null],
  'security-required': ['認証情報（トークン・API キー）を付けて呼ぶように直す。', '移行の期間を設け、認証なしの呼び出しを数えてから必須にする。', 'ninsho'],
  'security-changed': ['新しい認証方式・権限（スコープ）でトークンを取り直す。', '古い方式もしばらく受け付ける。権限を足すときは、既存のトークンが使えなくなることを知らせる。', 'ninsho'],
  'security-relaxed': ['そのままで動く。', '認証を外したのが意図どおりか確かめる。', 'ninsho'],
  'security-added-option': ['そのままで動く。', '対応は要らない。', 'ninsho'],
  'scheme-changed': ['認証情報の送り方（ヘッダー名・種類）を新しい設定に合わせる。', '古い送り方もしばらく受け付ける。', 'ninsho'],
  'scheme-flows-changed': ['トークンを取る URL や権限の一覧が変わっていないか確かめる。', '変える前に知らせる。', 'ninsho'],
  'server-removed': ['接続先の URL を新しいサーバーに直す。', '古い URL から新しい URL への転送を残す。', 'path-sakujo'],
  'server-added': ['必要なら使う。', '対応は要らない。', null],
};
function advice(kind) {
  const a = ADVICE[kind] || ['送る値と受け取る値を手で確かめる。', '変える理由を説明に書く。', null];
  return {client: a[0], server: a[1], guide: a[2]};
}

/* 場所の文（「Room › capacity」と「GET /rooms/{id} 応答 200 ほか2か所」） */
function whereText(ch, max) {
  if (!ch.where.length) return '';
  max = max || 1;
  const head = ch.where.slice(0, max).join('、');
  return ch.where.length > max ? head + ' ほか' + (ch.where.length - max) + 'か所' : head;
}

/* ---------- Markdown ---------- */

const mdEsc = s => String(s).replace(/([\\`*_[\]|<>])/g, '\\$1');
function mdLine(ch) {
  const w = whereText(ch, 2);
  const loc = ch.loc ? '（' + mdEsc(ch.loc) + '）' : '';
  return (w ? '**' + mdEsc(w) + '**: ' : '') + mdEsc(ch.msg) + loc;
}

function markdownPR(r) {
  const out = ['## API の互換性', ''];
  const ver = (r.old.apiVersion || r.new.apiVersion) ? '版 ' + (r.old.apiVersion || '不明') + ' → ' + (r.new.apiVersion || '不明') + '（' : '（';
  out.push(mdEsc(ver + 'OpenAPI ' + r.old.version + ' → ' + r.new.version + '）'), '');
  out.push('| 壊れる | 要注意 | 安全 |', '| --: | --: | --: |', '| ' + r.counts.breaking + ' | ' + r.counts.caution + ' | ' + r.counts.safe + ' |', '');
  const sec = (level, title, withFix) => {
    const list = r.changes.filter(c => c.level === level);
    if (!list.length) return;
    out.push('### ' + title, '');
    for (const ch of list) {
      out.push('- ' + mdLine(ch));
      if (withFix) {
        const a = advice(ch.kind);
        out.push('  - 呼ぶ側: ' + mdEsc(a.client));
        out.push('  - 提供する側: ' + mdEsc(a.server));
      }
    }
    out.push('');
  };
  sec('breaking', '壊れる変更', true);
  sec('caution', '要注意の変更', true);
  sec('safe', '安全な追加・変更', false);
  if (!r.changes.length) out.push('API の取り決めに関わる変更は見つかりませんでした。', '');
  if (r.overflow) out.push('ほかに ' + r.overflow + ' 件の変更があります（多すぎるため省略）。', '');
  out.push('> トリキメ照合の自動判定です。判定は参考で、最終的な確認は各自で行ってください。');
  return out.join('\n') + '\n';
}

function markdownRelease(r) {
  const v = r.new.apiVersion ? '（' + mdEsc(r.new.apiVersion) + '）' : '';
  const out = ['## API の変更点' + v, ''];
  const sec = (level, title, lead, withClient) => {
    const list = r.changes.filter(c => c.level === level);
    if (!list.length) return;
    out.push('### ' + title, '');
    if (lead) out.push(lead, '');
    for (const ch of list) {
      out.push('- ' + mdLine(ch));
      if (withClient) out.push('  - 対応: ' + mdEsc(advice(ch.kind).client));
    }
    out.push('');
  };
  sec('breaking', '互換性のない変更', 'この版に上げる前に、次の対応が必要です。', true);
  sec('caution', '注意が必要な変更', '動きが変わることがあります。お使いの箇所をご確認ください。', true);
  sec('safe', '追加・そのほかの変更', '', false);
  if (!r.changes.length) out.push('API の取り決めに関わる変更はありません。', '');
  return out.join('\n') + '\n';
}

/* ---------- 例 ---------- */

const SAMPLE_OLD = `openapi: 3.0.3
info:
  title: 会議室の予約 API
  version: 1.4.0
servers:
  - url: https://api.example.com/v1
paths:
  /rooms:
    get:
      operationId: listRooms
      parameters:
        - name: floor
          in: query
          schema:
            type: integer
        - name: limit
          in: query
          schema:
            type: integer
            maximum: 100
            default: 20
      responses:
        '200':
          description: 会議室の一覧
          content:
            application/json:
              schema:
                type: array
                items:
                  $ref: '#/components/schemas/Room'
  /rooms/{roomId}:
    get:
      operationId: getRoom
      parameters:
        - name: roomId
          in: path
          required: true
          schema:
            type: string
      responses:
        '200':
          description: 会議室
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Room'
        '404':
          description: 見つからない
  /reservations:
    post:
      operationId: createReservation
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/NewReservation'
      responses:
        '200':
          description: 予約できた
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Reservation'
  /reservations/{id}:
    get:
      operationId: getReservation
      parameters:
        - name: id
          in: path
          required: true
          schema:
            type: string
      responses:
        '200':
          description: 予約
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Reservation'
  /reservations/{id}/cancel:
    post:
      operationId: cancelReservation
      parameters:
        - name: id
          in: path
          required: true
          schema:
            type: string
      responses:
        '204':
          description: 取り消した
components:
  schemas:
    Room:
      type: object
      required: [id, name, capacity]
      properties:
        id:
          type: string
        name:
          type: string
        capacity:
          type: integer
        floor:
          type: integer
        equipment:
          type: array
          items:
            type: string
            enum: [projector, whiteboard]
    NewReservation:
      type: object
      required: [roomId, start, end]
      properties:
        roomId:
          type: string
        start:
          type: string
          format: date-time
        end:
          type: string
          format: date-time
        title:
          type: string
          maxLength: 100
        visibility:
          type: string
          enum: [public, private, internal]
    Reservation:
      type: object
      required: [id, roomId, start, end, status]
      properties:
        id:
          type: string
        roomId:
          type: string
        start:
          type: string
          format: date-time
        end:
          type: string
          format: date-time
        status:
          type: string
          enum: [confirmed, tentative]
        attendees:
          type: integer
`;

const SAMPLE_NEW = `openapi: 3.1.0
info:
  title: 会議室の予約 API
  version: 2.0.0
servers:
  - url: https://api.example.com/v2
paths:
  /rooms:
    get:
      operationId: listRooms
      parameters:
        - name: floor
          in: query
          schema:
            type: integer
        - name: limit
          in: query
          schema:
            type: integer
            maximum: 50
            default: 10
        - name: building
          in: query
          required: true
          schema:
            type: string
      responses:
        '200':
          description: 会議室の一覧
          content:
            application/json:
              schema:
                type: array
                items:
                  $ref: '#/components/schemas/Room'
  /rooms/{id}:
    get:
      operationId: getRoom
      parameters:
        - name: id
          in: path
          required: true
          schema:
            type: string
      responses:
        '200':
          description: 会議室
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Room'
        '404':
          description: 見つからない
  /reservations:
    post:
      operationId: createReservation
      security:
        - bearer: []
      requestBody:
        required: true
        content:
          application/json:
            schema:
              $ref: '#/components/schemas/NewReservation'
      responses:
        '201':
          description: 予約できた
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Reservation'
    get:
      operationId: listReservations
      responses:
        '200':
          description: 予約の一覧
          content:
            application/json:
              schema:
                type: array
                items:
                  $ref: '#/components/schemas/Reservation'
  /reservations/{id}:
    get:
      operationId: getReservation
      parameters:
        - name: id
          in: path
          required: true
          schema:
            type: string
      responses:
        '200':
          description: 予約
          content:
            application/json:
              schema:
                $ref: '#/components/schemas/Reservation'
components:
  securitySchemes:
    bearer:
      type: http
      scheme: bearer
  schemas:
    Room:
      type: object
      required: [id, name]
      properties:
        id:
          type: string
        name:
          type: string
        capacity:
          type: [integer, 'null']
        floor:
          type: string
        equipment:
          type: array
          items:
            type: string
            enum: [projector, whiteboard, monitor]
    NewReservation:
      type: object
      required: [roomId, start, end, organizerEmail]
      properties:
        roomId:
          type: string
        start:
          type: string
          format: date-time
        end:
          type: string
          format: date-time
        title:
          type: string
          maxLength: 50
        visibility:
          type: string
          enum: [public, private]
        organizerEmail:
          type: string
          format: email
    Reservation:
      type: object
      required: [id, roomId, start, end, status]
      properties:
        id:
          type: string
        roomId:
          type: string
        start:
          type: string
          format: date-time
        end:
          type: string
          format: date-time
        status:
          type: string
          enum: [confirmed, tentative, waitlisted]
        note:
          type: string
`;

const API = {
  load, compare, deref, pointer, advice, whereText, markdownPR, markdownRelease,
  LEVELS, LEVEL_JA, SAMPLE_OLD, SAMPLE_NEW, MAX_CHANGES,
};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.Torikime = API;
})(typeof self !== 'undefined' ? self : this);
