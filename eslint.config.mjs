// JavaScript の lint 設定。見た目 (空白・引用符など) は扱わず、バグにつながる書き方だけを見る。
// アプリの assets/*.js はビルドせずに <script> で読む通常のスクリプトで、
// ロジックのファイルは Node.js のテストから require できるよう module.exports も持つ。
import js from '@eslint/js'
import globals from 'globals'

export default [
  { ignores: ['node_modules/', 'fonts/'] },
  js.configs.recommended,
  {
    rules: {
      // localStorage の読み出しなど、失敗したら既定値に戻す try/catch を多用する (frontend.md の方針)。
      // 「let v = null; try { v = ... } catch { v = null }」のような守りの初期化も同じ理由で許す
      'no-empty': ['error', { allowEmptyCatch: true }],
      'no-unused-vars': ['error', { caughtErrors: 'none' }],
      'no-useless-assignment': 'off',
    },
  },
  {
    files: ['**/*.js'],
    languageOptions: {
      ecmaVersion: 'latest',
      sourceType: 'script',
      globals: { ...globals.browser, module: 'readonly', require: 'readonly' },
    },
    rules: {
      // 画面の文言に全角スペースを入れている (文字列・テンプレートの中だけ許す)
      'no-irregular-whitespace': ['error', { skipStrings: true, skipTemplates: true, skipRegExps: true }],
      // CSV の検品や入力の正規化で、制御文字を見つけるために意図して正規表現に書いている
      'no-control-regex': 'off',
    },
  },
  {
    // AudioWorklet の中でも読まれるファイル (sampleRate などはその中の決まった変数)
    files: ['hashiri-motari/assets/onset.js'],
    languageOptions: { globals: { ...globals.audioWorklet } },
  },
  {
    files: ['**/*.mjs'],
    languageOptions: { ecmaVersion: 'latest', sourceType: 'module', globals: { ...globals.node } },
  },
  {
    // page.evaluate() に渡す関数はブラウザの中で動く
    files: ['.claude/skills/design-review/screenshot.mjs'],
    languageOptions: { globals: { ...globals.browser } },
  },
]
