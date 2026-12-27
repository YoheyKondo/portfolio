/* フウトウヨミ：ファイルを開く（.xml・.gz・.zip）
   .gz はブラウザの DecompressionStream('gzip')、.zip は中央ディレクトリを自前で読み、
   圧縮された中身は DecompressionStream('deflate-raw') で戻す。
   Why not zip のライブラリ: 公開するページに外部のパッケージを読み込まない決まりのため。
   受信事業者の zip は「保存（無圧縮）」と「deflate」だけなので、その 2 つに絞る（暗号化・ZIP64 は読まない）。
   展開後の大きさに上限を設け、上限を超えたら途中でやめる（zip 爆弾で端末が固まらないように） */
(function (root) {
'use strict';

const LIMITS = {
  file: 20 * 1024 * 1024,     // 選んだファイル 1 つの大きさ
  inflated: 60 * 1024 * 1024, // 展開後のレポート 1 通の大きさ
  total: 300 * 1024 * 1024,   // 1 回の読み込みで展開する合計
  entries: 2000               // zip の中のファイル数
};

class TooBig extends Error {}

function kind(bytes) {
  if (bytes.length >= 2 && bytes[0] === 0x1f && bytes[1] === 0x8b) return 'gzip';
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04) return 'zip';
  if (bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x05 && bytes[3] === 0x06) return 'zip';
  return 'plain';
}

/* DecompressionStream で戻す。limit を超えたら止めて TooBig を投げる */
async function inflate(bytes, format, limit) {
  if (typeof DecompressionStream === 'undefined') throw new Error('このブラウザは圧縮ファイルの展開に対応していません');
  const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream(format));
  const reader = stream.getReader();
  const parts = [];
  let size = 0;
  for (;;) {
    const {done, value} = await reader.read();
    if (done) break;
    size += value.length;
    if (size > limit) { try { await reader.cancel(); } catch (e) {} throw new TooBig('展開すると大きすぎます'); }
    parts.push(value);
  }
  const out = new Uint8Array(size);
  let off = 0;
  for (const p of parts) { out.set(p, off); off += p.length; }
  return out;
}

const u16 = (b, o) => b[o] | (b[o + 1] << 8);
const u32 = (b, o) => (b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0;

/* zip の中央ディレクトリから、ファイルの一覧（名前・方式・大きさ・ローカルヘッダーの位置）を読む */
function zipEntries(b) {
  let eocd = -1;
  for (let i = b.length - 22; i >= Math.max(0, b.length - 22 - 65535); i--) {
    if (u32(b, i) === 0x06054b50) { eocd = i; break; }
  }
  if (eocd < 0) throw new Error('zip の終わりの情報が見つかりません（壊れているか、分割された zip です）');
  const count = u16(b, eocd + 10), cdSize = u32(b, eocd + 12), cdOff = u32(b, eocd + 16);
  if (count === 0xffff || cdOff === 0xffffffff) throw new Error('ZIP64 形式の zip には対応していません');
  if (cdOff + cdSize > b.length) throw new Error('zip が途中で切れています');
  if (count > LIMITS.entries) throw new TooBig('zip の中のファイルが多すぎます');
  const out = [];
  const dec = new TextDecoder('utf-8');
  let p = cdOff;
  for (let k = 0; k < count; k++) {
    if (p + 46 > b.length || u32(b, p) !== 0x02014b50) throw new Error('zip の目次が読めません');
    const flags = u16(b, p + 8), method = u16(b, p + 10);
    const csize = u32(b, p + 20), usize = u32(b, p + 24);
    const nlen = u16(b, p + 28), xlen = u16(b, p + 30), clen = u16(b, p + 32);
    const local = u32(b, p + 42);
    const name = dec.decode(b.subarray(p + 46, p + 46 + nlen));
    out.push({name, method, csize, usize, local, encrypted: (flags & 1) === 1, dir: name.endsWith('/')});
    p += 46 + nlen + xlen + clen;
  }
  return out;
}

async function zipRead(b, e, limit) {
  if (e.local + 30 > b.length || u32(b, e.local) !== 0x04034b50) throw new Error(e.name + ' の位置が読めません');
  const start = e.local + 30 + u16(b, e.local + 26) + u16(b, e.local + 28);
  const data = b.subarray(start, start + e.csize);
  if (data.length < e.csize) throw new Error(e.name + ' が途中で切れています');
  if (e.method === 0) {
    if (data.length > limit) throw new TooBig('展開すると大きすぎます');
    return data;
  }
  if (e.method === 8) return inflate(data, 'deflate-raw', limit);
  throw new Error(e.name + ' は対応していない圧縮方式です（方式 ' + e.method + '）');
}

/* 文字コード。XML 宣言の encoding があればそれで読み、なければ UTF-8 */
function decodeText(bytes) {
  const head = new TextDecoder('latin1').decode(bytes.subarray(0, 200));
  const m = /^\s*<\?xml[^>]*encoding\s*=\s*["']([A-Za-z0-9._-]+)["']/.exec(head.replace(/^\uFEFF|^ï»¿/, ''));
  if (m) { try { return new TextDecoder(m[1]).decode(bytes); } catch (e) { /* 知らない名前なら UTF-8 で読む */ } }
  return new TextDecoder('utf-8').decode(bytes);
}

/* 失敗レポート（ruf）やメールそのもの。個人情報を含みうるので中身を読まない */
function looksLikeMail(text) {
  const head = text.slice(0, 4000);
  if (/^\s*</.test(head)) return false;
  return /^(Received|Return-Path|From|To|Subject|Date|Message-ID|MIME-Version|Content-Type|Feedback-Type|Arrival-Date|Delivered-To|DKIM-Signature)\s*:/im.test(head);
}
const MAIL_EXT = /\.(eml|msg|mbox)$/i;

/* 1 つのファイルから、中のレポートの文字列を取り出す。
   戻り値: {items: [{name, text}], problems: [{name, code, msg}]} */
async function extract(name, bytes, budget) {
  const items = [], problems = [];
  const take = n => { budget.left -= n; if (budget.left < 0) throw new TooBig('一度に読み込む量が多すぎます'); };
  async function one(nm, b, depth) {
    if (MAIL_EXT.test(nm)) { problems.push({name: nm, code: 'mail', msg: 'メールのファイルは読み込みません（失敗レポートは個人情報を含みうるため）'}); return; }
    const k = kind(b);
    if (k === 'gzip') {
      const out = await inflate(b, 'gzip', Math.min(LIMITS.inflated, budget.left));
      take(out.length);
      return one(nm.replace(/\.gz$/i, ''), out, depth + 1);
    }
    if (k === 'zip') {
      if (depth > 1) { problems.push({name: nm, code: 'nested', msg: 'zip の中の zip は読みません'}); return; }
      for (const e of zipEntries(b)) {
        if (e.dir) continue;
        const inner = nm + ' › ' + e.name;
        if (e.encrypted) { problems.push({name: inner, code: 'encrypted', msg: 'パスワード付きの zip は読めません'}); continue; }
        if (!/\.(xml|gz|zip)$/i.test(e.name)) { problems.push({name: inner, code: 'skip', msg: 'XML ではないので読み飛ばしました'}); continue; }
        try {
          const data = await zipRead(b, e, Math.min(LIMITS.inflated, budget.left));
          take(data.length);
          await one(inner, data, depth + 1);
        } catch (err) {
          if (err instanceof TooBig) throw err;
          problems.push({name: inner, code: 'broken', msg: err.message});
        }
      }
      return;
    }
    const text = decodeText(b);
    if (looksLikeMail(text)) { problems.push({name: nm, code: 'mail', msg: 'メールの形をしたファイルは読み込みません（失敗レポートは個人情報を含みうるため）'}); return; }
    items.push({name: nm, text});
  }
  await one(name, bytes, 0);
  return {items, problems};
}

const API = {extract, inflate, zipEntries, decodeText, looksLikeMail, kind, LIMITS, TooBig};
if (typeof module !== 'undefined' && module.exports) module.exports = API;
else root.FuutouUnpack = API;
})(typeof self !== 'undefined' ? self : this);
