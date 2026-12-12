# CLAUDE.md

@AGENTS.md

- ファイルの種類ごとの規約は `.claude/rules/` にある（対象のファイルに触れたときに自動で読み込まれる）
- 定型作業の手順は `.claude/skills/` にある（`/ship`・`/new-app`。必要なときに読み込まれる）
- `.claude/hooks/guard-git.mjs` が master への直接 push、force push、方針に合わないマージを実行前に止める
