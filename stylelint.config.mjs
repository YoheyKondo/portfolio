// CSS の lint 設定。stylelint-config-recommended はバグにつながる書き方だけを見る (書式は扱わない)
export default {
  extends: ['stylelint-config-recommended'],
  ignoreFiles: ['node_modules/**'],
  rules: {
    // 各アプリの style.css は、共通の指定のあとに画面ごとの指定を足していく並びで書いている。
    // 詳細度の順や同じセレクタの再登場を直すと、上書きの順が変わって見た目が崩れるおそれがあるため見ない
    'no-descending-specificity': null,
    'no-duplicate-selectors': null,
  },
}
