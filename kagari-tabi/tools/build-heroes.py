# 主人公を足すときに使う。モミジとリンのほかの主人公の絵（assets/chars/<id>-hero.webp・-stand.webp・-face.webp）と assets/heroes.js を、作者のキャラ素材から書き出すスクリプト。
# 使い方: python3 -I kagari-tabi/tools/build-heroes.py kagari-tabi <id>=<素材フォルダ> [<id>=<素材フォルダ> ...]  （Pillow と node が要る）
#   素材フォルダ: Drive の各主人公の素材のうち、Atlas の再生用 JSON（action.json という名で置く）と、それが指すページの PNG（body と overlay）
# やること: assets/sprites.js（モミジ）のこまの番号ごとに、同じ動作の同じこま目を各主人公の素材から切り出す。
# こまの番号・動作の並び・打点はモミジと共通なので、ゲームの動きと当たりは変えずに絵だけを替えられる。
# 切り出し・重ね・縮小のほかの加工（色・形の補正）はしない。素材の元のページはリポジトリに入れない。
# 立ち絵と顔は、素材の向き替えの、こちらを向いたこまから切り出す。
import json
import subprocess
import sys
from pathlib import Path

from PIL import Image

OUT = Path(sys.argv[1])
HEROES = [a.split('=', 1) for a in sys.argv[2:]]

ART_H = 240  # 立ち姿の高さ（sprites.js の artH と同じ）。主人公ごとに素材の立ち姿の高さをこの高さに縮める
SHEET_W = 2400
PAD = 2

# モミジの build-sprites.py と同じ。ゲームの動作の名前 → 素材の clip 名と、並べ替えて作った動作
CLIPS = {
    'walk': 'Walk_East_R', 'run': 'Run_East_R', 'dash': 'Dash_East_R', 'jump': 'Jump_Land_East_R',
    'jab': 'Guard_Jab', 'combo': 'Combo', 'kick': 'Kick', 'counter': 'Evade_Counter', 'skill': 'Skill',
    'hurt': 'Hit_Stun', 'down': 'Knockdown', 'rise': 'Recovery', 'win': 'Victory', 'pickup': 'Pickup',
    'turn': 'Turn_East_R',
}
CUSTOM = {
    'crouch': [['Evade_Counter', 3]],
    'low': [['Pickup', 2], ['Pickup', 3], ['Pickup', 4], ['Pickup', 3], ['Evade_Counter', 3]],
}
# 止まっているときにこちらを向くこま（向き替えの何こま目か）。主人公ごとに、正面に近く両足のついたこまを選んだ
FRONT = {'azami': 4, 'sumire': 4, 'tsubaki': 5, 'anzu': 5}

sprite = json.loads(subprocess.run(
    ['node', '-e', "process.stdout.write(JSON.stringify(require(process.argv[1]).SPRITE))", str((OUT / 'assets' / 'sprites.js').resolve())],
    check=True, capture_output=True, text=True).stdout)
count = len(sprite['frames'])


def source_frames(action):
    """モミジのこまの番号 → この主人公の素材のこま（最初に出てきた所）"""
    want = {}
    for name, clip in sprite['clips'].items():
        if name in CLIPS:
            src = action['clips'][CLIPS[name]]['frames']
            parts = [src[j] for j in range(len(clip['seq']))]
        else:
            parts = [action['clips'][c]['frames'][i] for c, i in CUSTOM[name]]
        for (fi, _, _), f in zip(clip['seq'], parts):
            want.setdefault(fi, f)
    assert sorted(want) == list(range(count)), 'こまの番号が足りない'
    return want


def cell_of(src, action, pages, f):
    meta = action['pages'][f['page']]
    if f['page'] not in pages:
        body = Image.open(src / meta['body']).convert('RGBA')
        ov = meta.get('overlay')
        pages[f['page']] = (body, Image.open(src / ov).convert('RGBA') if ov else None)
    body, ov = pages[f['page']]
    x, y, w, h = f['rect']
    cell = body.crop((x, y, x + w, y + h))
    if f.get('overlay') and ov is not None:
        cell = Image.alpha_composite(cell, ov.crop((x, y, x + w, y + h)))
    return cell


def opaque_box(im):
    return im.split()[3].point(lambda v: 255 if v > 6 else 0).getbbox()


out_js = {}
for hid, src in HEROES:
    src = Path(src)
    action = json.loads((src / 'action.json').read_text())
    px, py = action['pivot']
    pages = {}
    stand = cell_of(src, action, pages, action['clips']['Walk_East_R']['frames'][0])
    l, t, r, b = opaque_box(stand)
    k = ART_H / (b - t)
    frames = []
    for fi, f in sorted(source_frames(action).items()):
        cell = cell_of(src, action, pages, f)
        l, t, r, b = opaque_box(cell)
        crop = cell.crop((l, t, r, b))
        small = crop.resize((max(1, round(crop.width * k)), max(1, round(crop.height * k))), Image.LANCZOS)
        frames.append((small, (px - l) * k, (py - t) * k))
    # 棚詰め（高い順）
    order = sorted(range(len(frames)), key=lambda i: -frames[i][0].height)
    pos = [None] * len(frames)
    x = y = row_h = 0
    for i in order:
        im = frames[i][0]
        if x + im.width > SHEET_W:
            x, y, row_h = 0, y + row_h + PAD, 0
        pos[i] = (x, y)
        x += im.width + PAD
        row_h = max(row_h, im.height)
    sheet = Image.new('RGBA', (SHEET_W, y + row_h), (0, 0, 0, 0))
    for i, (im, _, _) in enumerate(frames):
        sheet.paste(im, pos[i])
    chars = OUT / 'assets' / 'chars'
    sheet.save(chars / f'{hid}-hero.webp', 'WEBP', quality=88, method=6)

    # 立ち絵（選ぶ画面・タイトル・エンディング）と顔（状態表示・会話）: 向き替えの正面のこまを縮める・頭の辺りを切り出す
    front = cell_of(src, action, pages, action['clips']['Turn_East_R']['frames'][FRONT[hid]])
    l, t, r, b = opaque_box(front)
    body = front.crop((l, t, r, b))
    h = 560
    body.resize((round(body.width * h / body.height), h), Image.LANCZOS).save(chars / f'{hid}-stand.webp', 'WEBP', quality=88, method=6)
    # 顔の中心: 頭の高さにある肌の色の点の真ん中（髪が横に広がっていても、顔を真ん中に置く）
    head = front.crop((0, t, front.width, t + round((b - t) * 0.16)))
    px_ = head.load()
    xs = [x for x in range(head.width) for y in range(head.height)
          if (lambda cr, cg, cb, ca: ca > 200 and cr > 170 and cg > 120 and cb > 90 and cr > cg > cb and cr - cb > 40)(*px_[x, y])]
    xs.sort()
    cx = xs[len(xs) // 2]
    size = round((b - t) * 0.2)
    fx, fy = round(cx - size / 2), max(0, t - round(size * 0.04))
    front.crop((fx, fy, fx + size, fy + size)).resize((160, 160), Image.LANCZOS).save(chars / f'{hid}-face.webp', 'WEBP', quality=90, method=6)

    out_js[hid] = {
        'size': [SHEET_W, sheet.height],
        'front': FRONT[hid],
        'frames': [[pos[i][0], pos[i][1], im.width, im.height, round(ax, 1), round(ay, 1)] for i, (im, ax, ay) in enumerate(frames)],
    }
    print(hid, 'frames', len(frames), 'sheet', sheet.size, 'k', round(k, 4))

rows = []
for hid, d in out_js.items():
    fr = ',\n'.join(f'        [{", ".join(str(v) for v in f)}]' for f in d['frames'])
    rows.append(f"    {hid}: {{\n      size: [{d['size'][0]}, {d['size'][1]}],\n      front: {d['front']},\n      frames: [\n{fr},\n      ],\n    }},")
js = f"""// モミジとリンのほかの主人公の絵。sprites.js と同じこま番号で [左, 上, 幅, 高さ, 足もとの横, 足もとの縦] を引く。
// front は止まっているときにこちらを向く、向き替えの何こま目か。
// tools/build-heroes.py が書き出した物で、手では直さない
(function () {{
  'use strict';
  const HERO_FRAMES = {{
{chr(10).join(rows)}
  }};
  if (typeof module !== 'undefined' && module.exports) module.exports = {{ HERO_FRAMES }};
  else (window.Kagari = window.Kagari || {{}}).HERO_FRAMES = HERO_FRAMES;
}})();
"""
(OUT / 'assets' / 'heroes.js').write_text(js)
