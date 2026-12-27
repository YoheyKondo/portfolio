# カガリタビの主人公の絵（assets/chars/hero.webp・stand.webp・face.webp・icons/）と assets/sprites.js を、作者のキャラ素材から書き出すスクリプト。
# 使い方: python3 -I kagari-tabi/tools/build-sprites.py <素材フォルダ> kagari-tabi （Pillow が要る）
#   素材フォルダ: Drive「2D_Action_ゲーム用_主要ポーズ版/Atlas」から落とした action.json と各ページの PNG、00_立ち絵の standing.png
# やること: action.json の clips から使う動作のこまだけを選び、ページから rect を切り出し（overlay があれば README の指示どおり同じ rect を重ねる）、
# 透明でない範囲に詰めて、全こま同じ倍率で縮め、1 枚の webp に並べる。こまの位置と足もとの原点は sprites.js に書き出す。
# 切り出し・重ね・縮小以外の加工（色・形の補正）はしない。
import json
import sys
from pathlib import Path

from PIL import Image

SRC = Path(sys.argv[1])
OUT = Path(sys.argv[2])

CLIPS = {
    # ゲームでの名前: 素材の clip 名
    'walk': 'Walk_East_R',
    'run': 'Run_East_R',
    'dash': 'Dash_East_R',
    'jump': 'Jump_Land_East_R',
    'jab': 'Guard_Jab',
    'combo': 'Combo',
    'kick': 'Kick',
    'counter': 'Evade_Counter',
    'skill': 'Skill',
    'hurt': 'Hit_Stun',
    'down': 'Knockdown',
    'rise': 'Recovery',
    'win': 'Victory',
    'pickup': 'Pickup',
    'turn': 'Turn_East_R',
}

# 素材の動作の中のこまを、別の順に並べて作る動作（こまの絵はそのまま。並べ方と長さだけを決める）。
# [素材の clip 名, その中の何こま目か, 表示する長さ（1/30 秒）, 合図]
CUSTOM = {
    # しゃがみ: 回避の、身をかがめて構えたこま
    'crouch': [['Evade_Counter', 3, 4, '']],
    # しゃがみ攻撃: アイテム取得の、しゃがんで手を前へ伸ばすこまを掌打に見立てる
    'low': [['Pickup', 2, 2, ''], ['Pickup', 3, 1, ''], ['Pickup', 4, 3, 'strike'], ['Pickup', 3, 3, ''], ['Evade_Counter', 3, 2, '']],
}

STAND_H = 722  # 素材の立ち姿の高さ（セルの点）。これを ART_H 点に縮める
ART_H = 240  # 画面で大きく描いても（2026-12-27 本人「もう少しキャラサイズを大きめに」）細かい所がぼやけない大きさ
K = ART_H / STAND_H
PIVOT = (384, 912)
SHEET_W = 2400
PAD = 2

action = json.loads((SRC / 'action.json').read_text())
pages = {}


def page(name, layer):
    key = (name, layer)
    if key not in pages:
        meta = action['pages'][name]
        if layer not in meta:
            pages[key] = None
        else:
            pages[key] = Image.open(SRC / meta[layer]).convert('RGBA')
    return pages[key]


frames = []  # (key, image, ax, ay)
index_of = {}
by_sig = {}  # 同じ絵のこまは 1 つにまとめる
clips_out = {}


def frame_index(f):
    has_ov = bool(f.get('overlay'))
    key = (f['page'], tuple(f['rect']), has_ov)
    if key not in index_of:
        x, y, w, h = f['rect']
        cell = page(f['page'], 'body').crop((x, y, x + w, y + h))
        if has_ov:
            ov = page(f['page'], 'overlay')
            if ov is not None:
                cell = Image.alpha_composite(cell, ov.crop((x, y, x + w, y + h)))
        bbox = cell.split()[3].point(lambda v: 255 if v > 6 else 0).getbbox()
        l, t, r, b = bbox
        crop = cell.crop(bbox)
        nw = max(1, round(crop.width * K))
        nh = max(1, round(crop.height * K))
        small = crop.resize((nw, nh), Image.LANCZOS)
        sig = (small.size, small.tobytes(), round((PIVOT[0] - l) * K, 1), round((PIVOT[1] - t) * K, 1))
        if sig in by_sig:
            index_of[key] = by_sig[sig]
        else:
            index_of[key] = by_sig[sig] = len(frames)
            frames.append((key, small, (PIVOT[0] - l) * K, (PIVOT[1] - t) * K))
    return index_of[key]


for game_name, clip_name in CLIPS.items():
    clip = action['clips'][clip_name]
    seq = []
    for f in clip['frames']:
        ev = [e['event'] for e in f.get('events', [])]
        seq.append([frame_index(f), f['hold'], ev[0] if ev else ''])
    out = {'seq': seq}
    if clip.get('loop'):
        out['loop'] = clip['loop']
    clips_out[game_name] = out

for game_name, parts in CUSTOM.items():
    clips_out[game_name] = {'seq': [[frame_index(action['clips'][c]['frames'][i]), hold, ev] for c, i, hold, ev in parts]}

# 棚詰め（高い順に並べ、左から詰める）
order = sorted(range(len(frames)), key=lambda i: -frames[i][1].height)
pos = [None] * len(frames)
x = y = row_h = 0
for i in order:
    im = frames[i][1]
    if x + im.width > SHEET_W:
        x = 0
        y += row_h + PAD
        row_h = 0
    pos[i] = (x, y)
    x += im.width + PAD
    row_h = max(row_h, im.height)
sheet_h = y + row_h
sheet = Image.new('RGBA', (SHEET_W, sheet_h), (0, 0, 0, 0))
for i, (key, im, ax, ay) in enumerate(frames):
    sheet.paste(im, pos[i])
(OUT / 'assets' / 'chars').mkdir(parents=True, exist_ok=True)
sheet.save(OUT / 'assets' / 'chars' / 'hero.webp', 'WEBP', quality=88, method=6)

rows = []
for i, (key, im, ax, ay) in enumerate(frames):
    rows.append(f'      [{pos[i][0]}, {pos[i][1]}, {im.width}, {im.height}, {ax:.1f}, {ay:.1f}],')
clip_rows = []
for name, c in clips_out.items():
    seq = ', '.join(f"[{a}, {b}, '{e}']" for a, b, e in c['seq'])
    loop = f", loop: [{c['loop'][0]}, {c['loop'][1]}]" if 'loop' in c else ''
    clip_rows.append(f'      {name}: {{ seq: [{seq}]{loop} }},')

js = f"""// こまの位置（作者のキャラ素材「2D アクション用主要ポーズ版」のアトラスから、使う動作のこまだけを切り出して縮め、1 枚に並べた chars/hero.webp の中の位置）。
// frames は [x, y, 幅, 高さ, 原点の x, 原点の y]。原点は素材の足もとの共通原点（セルの 384, 912）で、こまを替えても体が跳ねない。
// clips は動作ごとの [こまの番号, 表示する長さ（1/30 秒）, 合図（strike=打点・cast=発動・land=着地 など）] の並び。loop は繰り返す範囲（番号は seq の何番目か）。
// tools/build-sprites.py が書き出した物で、手では直さない（素材を足すときはスクリプトを直して書き出し直す）
(function () {{
  'use strict';
  const SPRITE = {{
    size: [{SHEET_W}, {sheet_h}],
    artH: {ART_H},
    frames: [
{chr(10).join(rows)}
    ],
    clips: {{
{chr(10).join(clip_rows)}
    }},
  }};
  if (typeof module !== 'undefined' && module.exports) module.exports = {{ SPRITE }};
  else (window.Kagari = window.Kagari || {{}}).SPRITE = SPRITE;
}})();
"""
(OUT / 'assets' / 'sprites.js').write_text(js)

# 立ち絵（タイトル・クリアの画面）: 縮めるだけ
st = Image.open(SRC / 'standing.png').convert('RGBA')
h = 560
w = round(st.width * h / st.height)
st.resize((w, h), Image.LANCZOS).save(OUT / 'assets' / 'chars' / 'stand.webp', 'WEBP', quality=88, method=6)
# 顔（体力のそばと会話）: 立ち絵の頭の辺りを正方形で切り出して縮める
fx, fy, fs = round(st.width * 0.36), round(st.height * 0.005), round(st.width * 0.44)
face = st.crop((fx, fy, fx + fs, fy + fs))
face.resize((160, 160), Image.LANCZOS).save(OUT / 'assets' / 'chars' / 'face.webp', 'WEBP', quality=90, method=6)
print(len(frames), 'frames', SHEET_W, 'x', sheet_h, 'stand', w, h, 'face', fx, fy, fs)

# アイコン: 立ち絵の顔のあたりを正方形で切り出して縮め、夜の藍の地に置く（ホーム画面用）
(OUT / 'icons').mkdir(exist_ok=True)
bg = (18, 14, 28, 255)
ic = st.crop((round(st.width * 0.26), 0, round(st.width * 0.26) + round(st.width * 0.62), round(st.width * 0.62)))
for name, size, inner in [('icon-192.png', 192, 1.0), ('icon-512.png', 512, 1.0), ('apple-touch-icon.png', 180, 1.0), ('maskable-512.png', 512, 0.72)]:
    canvas = Image.new('RGBA', (size, size), bg)
    s = round(size * inner)
    face_im = ic.resize((s, s), Image.LANCZOS)
    canvas.alpha_composite(face_im, ((size - s) // 2, (size - s) // 2))
    canvas.convert('RGB').save(OUT / 'icons' / name)
print('icons done')
