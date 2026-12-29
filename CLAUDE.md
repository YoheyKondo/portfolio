# CLAUDE.md

@AGENTS.md

- ファイルの種類ごとの規約は `.claude/rules/` にある（対象のファイルに触れたときに自動で読み込まれる）
- 定型作業の手順は `.claude/skills/` にある（`/ship`・`/new-app`。必要なときに読み込まれる）
- `.claude/hooks/guard-git.mjs` が master への直接 push、force push、方針に合わないマージを実行前に止める

## カガリウチ

カガリウチの作業では [専用の作業指示](kagari-uchi/CLAUDE.md) を先に読む。「カガリウチにこのキャラを追加して」などの短い依頼と参考画像を受けたら、[追加テンプレート](kagari-uchi/ADD_CHARACTER.md) を適用する。依頼者に長い指示文の再入力を求めない。
