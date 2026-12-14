#!/usr/bin/env bash
# Google Fonts のフォント (OFL) を fonts/<slug>/ に取り込み、自前で配信できるようにする。
# 日本語フォントは文字の範囲 (unicode-range) ごとに分かれたファイルのまま置くので、
# ブラウザはページで使う文字を含むファイルだけを読む (全部を読ませない)。
#
# 使い方: bash .claude/skills/design/fetch-font.sh "<ファミリー名>" <太さ;区切り> <slug> [<google/fonts でのフォルダ名>]
#   例:   bash .claude/skills/design/fetch-font.sh "Zen Maru Gothic" "700;900" zen-maru-gothic
# 出力:   fonts/<slug>/font.css (@font-face)、fonts/<slug>/*.woff2、fonts/<slug>/OFL.txt
# 必要な接続先: fonts.googleapis.com / fonts.gstatic.com / raw.githubusercontent.com
set -euo pipefail

family="$1"
weights="$2"
slug="$3"
license_dir="${4:-$(printf '%s' "$family" | tr '[:upper:]' '[:lower:]' | tr -d ' ')}"

root="$(cd "$(dirname "$0")/../../.." && pwd)"
out="$root/fonts/$slug"
mkdir -p "$out"
rm -f "$out"/*.woff2

# woff2 と unicode-range を返させるため、最近のブラウザの User-Agent で取得する
ua="Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36"
query="family=$(printf '%s' "$family" | tr ' ' '+'):wght@${weights}&display=swap"
css="$(curl -sSf -A "$ua" "https://fonts.googleapis.com/css2?${query}")"

{
  echo "/* $family ($weights) — SIL Open Font License 1.1 (OFL.txt)。"
  echo "   .claude/skills/design/fetch-font.sh で取得。手で編集しない */"
} > "$out/font.css"

i=0
# url(...) を 1 つずつ取り出して保存し、相対パスに書き換える
while IFS= read -r line; do
  if [[ "$line" =~ url\((https://fonts\.gstatic\.com/[^\)]+)\) ]]; then
    url="${BASH_REMATCH[1]}"
    i=$((i + 1))
    file="$(printf '%03d' "$i").woff2"
    curl -sSf -o "$out/$file" "$url"
    line="${line/$url/./$file}"
  fi
  printf '%s\n' "$line" >> "$out/font.css"
done <<< "$(printf '%s\n' "$css" | grep -v '^/\*')"

curl -sSf -o "$out/OFL.txt" "https://raw.githubusercontent.com/google/fonts/main/ofl/${license_dir}/OFL.txt"

size="$(du -sh "$out" | cut -f1)"
echo "fonts/$slug: ${i} ファイル、合計 ${size}"
