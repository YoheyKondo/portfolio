// ヨルカケ: 遊びの決まり（数値と判定）。画面や入力に触れない部分だけをここに置き、テストから読む。
(function (root) {
  'use strict';

  // 主人公 2 人。技はキャラ設定シートの「スキル例」の 3 つずつ（シートの絵のこまをそのまま使う）
  const HEROES = {
    tsubaki: {
      name: 'ツバキ',
      style: '近い間合いで畳みかける',
      // キャラ紹介の画面に出す得物と、ほかのキャラと違う動き
      weapon: '鎖',
      traits: ['2 段ジャンプができる', '技の鎖は楕円を描いて振り下ろし、弧の内側にも当たる', '必殺のあと、しばらく攻撃が 2 倍の強さになる'],
      hp: 5,
      jumps: 2, // 2026-12-21 ユーザー決定「つばきは２段ジャンプ可能に、ゆきはジャンプ１段まで」
      kinds: { skill: 'chain', move: 'burst', special: 'overdrive' },
      skills: {
        skill: { name: 'チェーンスラッシュ', note: '前方を鎖でなぎ払う（中距離・範囲）', frame: 'sk1', cd: 54 },
        move: { name: 'バーストステップ', note: '一瞬で前へ抜け、通った敵を打つ（高速移動）', frame: 'sk2', cd: 48 },
        special: { name: 'オーバードライブ', note: 'まわりを吹き飛ばし、しばらく攻撃が倍の強さに（強化・必殺）', frame: 'sk3' },
      },
    },
    yuki: {
      name: 'ユキ',
      style: '離れて撃ち、守って立て直す',
      weapon: 'ハート',
      traits: ['ジャンプは 1 段', '離れて撃つ弾と、体力を戻す輪で立て直す'],
      hp: 5,
      jumps: 1,
      kinds: { skill: 'shot', move: 'hop', special: 'field' },
      shot: 'heart',
      skills: {
        skill: { name: 'ハートショット', note: 'ハートを飛ばす（遠距離）', frame: 'sk1', cd: 26 },
        move: { name: 'ハートジャンプ', note: '前へ高く跳び、蹴りで当たる（移動・攻撃）', frame: 'sk3', cd: 50 },
        special: { name: 'ハートフィールド', note: '足もとに輪を広げ、中の敵を削り、自分の体力を戻す（範囲・補助）', frame: 'sk2' },
      },
    },
    // ここから下の 4 人は、ライバル戦で勝つと使えるようになる（2026-12-21 ユーザー決定）。
    // 技はシートの「スキル例」の 3 つ: 1 つ目（遠距離）を「技」、3 つ目（移動・攻撃）を「駆」、2 つ目を「必」にする
    kirara: {
      name: 'キララ',
      style: '星を撃ち、星の輪で守る',
      weapon: '星',
      traits: ['星の輪（必殺）がキララについて動く'],
      hp: 5,
      jumps: 1,
      kinds: { skill: 'shot', move: 'hop', special: 'field' },
      shot: 'star',
      skills: {
        skill: { name: 'スターショット', note: '星を飛ばす（遠距離）', frame: 'sk1', cd: 26 },
        move: { name: 'スタージャンプ', note: '前へ高く跳び、蹴りで当たる（移動・攻撃）', frame: 'sk3', cd: 50 },
        // 2026-12-21 ユーザー決定「２つ目のスキルは、自身の周りに追随するように」: 輪がキララについて動く
        special: { name: 'スターフィールド', note: '自分のまわりに星の輪をまとい、中の敵を削り、体力を戻す（範囲・補助）', frame: 'sk2', follow: true },
      },
    },
    shizuku: {
      name: 'シズク',
      style: '水を撃ち、大きな鎖でなぎ払う',
      weapon: '水と鎖',
      traits: ['跳ぶ高さはそのままで、宙にいる時間が 1.4 倍', '必殺の鎖はツバキの技の 1.35 倍の大きさで、敵を浮かせる'],
      hp: 5,
      jumps: 1,
      // 2026-12-21 ユーザー決定「ジャンプの滞空時間を伸ばして」: 高さは同じまま、宙にいる時間を 1.4 倍に
      body: { hang: 1.4 },
      kinds: { skill: 'shot', move: 'hop', special: 'bigchain' },
      shot: 'aqua',
      skills: {
        skill: { name: 'アクアショット', note: '水の弾を飛ばす（遠距離）', frame: 'sk1', cd: 26 },
        move: { name: 'アクアジャンプ', note: '前へ高く跳び、蹴りで当たる（移動・攻撃）', frame: 'sk3', cd: 50 },
        // 2026-12-21 ユーザー決定: 2 枚あったシートのうち、2 つ目の技はチェーンスラッシュの方にする
        special: { name: 'チェーンスラッシュ', note: '大きな鎖で前を広くなぎ払う（中距離・範囲）', frame: 'sk2' },
      },
    },
    mao: {
      name: 'マオ',
      style: 'コウモリを飛ばし、高く跳ぶ',
      weapon: 'コウモリ',
      traits: ['ジャンプの高さが 1.5 倍', '技を出すと、コウモリが 2 匹羽ばたいて飛んでいく'],
      hp: 5,
      jumps: 1,
      // 2026-12-21 ユーザー決定「ジャンプの高さを他キャラの1.5倍」「スキル時にコウモリが飛んで攻撃するように」
      body: { jumpHeight: 1.5 },
      kinds: { skill: 'shot', move: 'hop', special: 'batwave' },
      shot: 'batShot',
      skills: {
        skill: { name: 'モンスターショット', note: 'コウモリを飛ばして打つ（遠距離）', frame: 'sk1', cd: 26 },
        move: { name: 'モンスタージャンプ', note: '前へ高く跳び、蹴りで当たる（移動・攻撃）', frame: 'sk3', cd: 50 },
        special: { name: 'バットウェーブ', note: 'コウモリの群れを前へ飛ばし、通った敵を打つ（前方）', frame: 'sk2' },
      },
    },
    suzu: {
      name: 'スズ',
      style: '素早く駆け、大きな爪で引き裂く',
      weapon: '鈴と爪',
      traits: ['駆のダッシュを 2 回続けて出せる', '2 段ジャンプができる'],
      hp: 5,
      // 2026-12-21 ユーザー決定「ダッシュが２連でできる（二段ジャンプも）」
      jumps: 2,
      kinds: { skill: 'shot', move: 'dash', special: 'claw' },
      shot: 'bell',
      skills: {
        skill: { name: 'ベルショット', note: '鈴を飛ばす（遠距離）', frame: 'sk1', cd: 26 },
        // シートの 3 つ目の技は「キャットジャンプ」だが、本人の指示でダッシュにした（跳ぶのは 2 段ジャンプで足りる）
        move: { name: 'キャットダッシュ', note: '前へ素早く駆け抜け、通った敵を打つ。2 回続けて出せる（高速移動）', frame: 'dash', cd: 50, chain: 2 },
        special: { name: 'ギガキャットクロー', note: '大きな爪で前を 3 回引き裂く（大技）', frame: 'sk2' },
      },
    },
    // ここから下の 3 人も、ライバル戦で勝つと使えるようになる（2026-12-22 ユーザー決定「以下キャラを追加して。
    // スキル以外の固有モーション（２段ジャンプや攻撃範囲など）もキャラスタイルに合うものを適用して」）。
    // body の reach は通常攻撃 4 段の届く距離の倍率、atkH は当たりの高さの倍率、run は走る速さの倍率、
    // glide は跳ぶボタンを押したまま落ちるときの速さの上限、kb は攻撃を受けて飛ばされる強さの倍率
    rin: {
      name: 'リン',
      style: '剣の長い間合いで、素早く斬り込む',
      weapon: '剣',
      traits: ['通常攻撃が 1.3 倍遠くまで届く', '走る速さが 1.15 倍', '2 段ジャンプができる'],
      hp: 5,
      jumps: 2, // 身軽な剣士なので 2 段ジャンプ
      body: { reach: 1.3, run: 1.15 },
      kinds: { skill: 'shot', move: 'dash', special: 'shadow' },
      shot: 'crystal',
      skills: {
        skill: { name: 'クリスタルピアース', note: '氷の刃を速く飛ばす（遠距離）', frame: 'sk1', cd: 26 },
        move: { name: 'ファントムスラスト', note: '前へ突進して突き、通った敵を打つ（突進）', frame: 'sk3', cd: 46, chain: 1, dmg: 2 },
        special: { name: 'シャドウストライク', note: '前のいちばん近い敵の背後へ回り込み、大きく斬る（急襲）', frame: 'sk2' },
      },
    },
    sumire: {
      name: 'スミレ',
      style: '大筆で上下に広く払い、踏みとどまる',
      weapon: '大筆',
      traits: ['通常攻撃の当たりが上下に 1.4 倍広い', '攻撃を受けても飛ばされにくい（走るのは少し遅い）', '墨の輪の中の敵は動きが遅くなる'],
      hp: 5,
      jumps: 1,
      body: { reach: 1.15, atkH: 1.4, run: 0.9, kb: 0.5 },
      kinds: { skill: 'shot', move: 'hop', special: 'field' },
      shot: 'ink',
      skills: {
        skill: { name: '墨ショット', note: '墨の玉を飛ばす（遠距離）', frame: 'sk1', cd: 26 },
        move: { name: '墨ジャンプ', note: '前へ高く跳び、蹴りで当たる（移動・攻撃）', frame: 'sk3', cd: 50 },
        special: { name: '墨フィールド', note: '足もとに墨の輪を広げ、中の敵を削って動きを遅くし、体力を戻す（範囲・補助）', frame: 'sk2', slow: true },
      },
    },
    honoka: {
      name: 'ホノカ',
      style: '炎を遠くまで伸ばし、炎の羽でふわりと降りる',
      weapon: '炎',
      traits: ['3 段目とフィニッシュの炎が 1.5 倍遠くまで届く', '跳ぶボタンを押したまま落ちると、炎の羽でゆっくり降りる'],
      hp: 5,
      jumps: 1,
      body: { reach: [1, 1, 1.5, 1.5], glide: 1.8 },
      kinds: { skill: 'shot', move: 'hop', special: 'flame' },
      shot: 'fire',
      skills: {
        skill: { name: 'ファイアショット', note: '火の玉を飛ばす（遠距離）', frame: 'sk1', cd: 26 },
        move: { name: 'フレイムジャンプ', note: '炎をまとって前へ高く跳び、蹴りで当たる（移動・攻撃）', frame: 'sk3', cd: 50 },
        special: { name: 'ファイアウェーブ', note: '前へ長い炎を吹き、通った敵を焼く（前方）', frame: 'sk2' },
      },
    },
    // 2026-12-22 ユーザー決定「キャラクターの修正と追加を対応して」（シート 2 枚。黒髪ボブはツバキの描き直し、薙刀の子が新しいライバル）。
    // 名前は仮。長い戟なので、通常攻撃は遠くまで届くが上下は狭い。技の穂先は敵を貫き、駆と必殺はどちらも前への突進
    touka: {
      name: 'トウカ',
      style: '長い戟で遠くを突き、紅い炎で突き進む',
      weapon: '戟',
      traits: ['通常攻撃が戟の長さで 1.4〜1.7 倍遠くまで届く（上下は少し狭い）', '技の房の穂先は敵を貫いて、並んだ敵にまとめて当たる', '必殺は紅い炎をまとって前へ突進し、通った敵を焼く'],
      hp: 5,
      jumps: 1,
      body: { reach: [1.4, 1.4, 1.5, 1.7], atkH: 0.8, run: 0.95 },
      kinds: { skill: 'shot', move: 'dash', special: 'charge' },
      shot: 'tassel',
      skills: {
        skill: { name: 'タッセルピアース', note: '房の付いた穂先を飛ばし、敵を貫く（遠距離）', frame: 'sk1', cd: 30, pierce: true },
        move: { name: 'ランタンラッシュ', note: '灯籠の光をまとって前へ突進し、戟の先まで当たる（突進）', frame: 'sk3', cd: 46, chain: 1, dmg: 2, tip: 40 },
        special: { name: '紅蓮戟撃', note: '紅い炎をまとって前へ長く突進し、通った敵を焼く（突進・大技）', frame: 'sk2' },
      },
    },
    // 2026-12-23 ユーザー決定「ヨルカケにキャラ追加・更新して」（シート 8 人分。細剣の子はリンの描き直しで、残りの 7 人を新しいライバルにした）。
    // 名前はどれも仮。固有の動きは得物の見た目から決めた。power は通常攻撃の強さの倍率、push は通常攻撃で敵を押し返す強さの倍率
    kanon: {
      name: 'カノン',
      style: '真珠の杖と音符で、遠くまで歌うように打つ',
      weapon: '真珠の杖',
      traits: ['杖が長く、通常攻撃が 1.25 倍遠くまで届く', '宙にいる時間が 1.2 倍長い', '必殺は前へまっすぐ伸びる光の帯'],
      hp: 5,
      jumps: 1,
      body: { reach: 1.25, hang: 1.2 },
      kinds: { skill: 'shot', move: 'burst', special: 'flame' },
      shot: 'pearl',
      skills: {
        skill: { name: 'アリア・パール', note: '真珠と音符の弾を飛ばす（遠距離）', frame: 'sk1', cd: 26 },
        move: { name: 'アンサンブルステップ', note: '音の輪をまとい、弧を描いて前へ抜ける（移動・攻撃）', frame: 'sk2', cd: 40 },
        special: { name: 'コーラルハーモニー', note: '前へ長い光の帯を放ち、通った敵を打つ（前方）', frame: 'sk3' },
      },
    },
    mai: {
      name: 'マイ',
      style: '扇を投げて舞い、上下に広く払う',
      weapon: '扇',
      traits: ['扇の当たりが上下に 1.3 倍広い', '走る速さが 1.1 倍で、2 段ジャンプができる', '技の扇は敵を貫いて飛ぶ'],
      hp: 5,
      jumps: 2,
      body: { atkH: 1.3, run: 1.1 },
      kinds: { skill: 'shot', move: 'burst', special: 'claw' },
      shot: 'fan',
      skills: {
        skill: { name: 'スターライトファン', note: '扇を投げ、敵を貫いて飛ばす（遠距離）', frame: 'sk1', cd: 28, pierce: true },
        move: { name: 'プリズムダンス', note: 'くるりと舞いながら前へ抜ける（移動・攻撃）', frame: 'sk2', cd: 40 },
        special: { name: 'クリスタルシャワー', note: '前へ結晶を 3 回浴びせる（前方・広範囲）', frame: 'sk3' },
      },
    },
    hibiki: {
      name: 'ヒビキ',
      style: 'タンバリンの音で、敵を大きく押し返す',
      weapon: 'タンバリン',
      traits: ['通常攻撃で敵を 1.6 倍遠くへ押し返す', '通常攻撃が 1.1 倍遠くまで届く', '必殺は大きな音の波で、並んだ敵をまとめて貫く'],
      hp: 5,
      jumps: 1,
      body: { reach: 1.1, push: 1.6 },
      kinds: { skill: 'shot', move: 'hop', special: 'blast' },
      shot: 'beat',
      skills: {
        skill: { name: 'シャイニング・ビート', note: '音の輪を飛ばす（遠距離）', frame: 'sk1', cd: 26 },
        move: { name: 'フローラルステップ', note: '花びらをまとって高く跳び、蹴りで当たる（移動・攻撃）', frame: 'sk2', cd: 50 },
        special: { name: 'アンジュ・クレッシェンド', note: '大きな音の波を前へ放ち、通った敵をまとめて打つ（前方・一掃）', frame: 'sk3', shot: 'ring' },
      },
    },
    kei: {
      name: 'ケイ',
      style: '光る 2 本のスティックで刻み、身軽に跳ぶ',
      weapon: '光るドラムスティック',
      traits: ['走る速さが 1.15 倍', '2 段ジャンプができる', 'フィニッシュのクロス・バーストが 1.3 倍遠くまで届く'],
      hp: 5,
      jumps: 2,
      body: { reach: [1, 1, 1, 1.3], run: 1.15 },
      kinds: { skill: 'shot', move: 'burst', special: 'blast' },
      shot: 'spark',
      skills: {
        skill: { name: 'スターバースト・ビート', note: '光る音の弾を飛ばす（遠距離）', frame: 'sk1', cd: 24 },
        move: { name: 'ストリートスピン', note: 'スティックを回しながら前へ抜ける（移動・攻撃）', frame: 'sk2', cd: 40 },
        special: { name: 'コスモ・クレッシェンド', note: '大きな衝撃波を前へ放ち、通った敵をまとめて打つ（前方・一掃）', frame: 'sk3', shot: 'ring' },
      },
    },
    akira: {
      name: 'アキラ',
      style: '拳を短く重く打ち込み、一撃で決める',
      weapon: 'ボクシンググローブ',
      traits: ['通常攻撃の届く距離は 0.85 倍だが、強さが 2 倍', '攻撃を受けても飛ばされにくい', '技の拳圧は近くまでしか届かないが速い'],
      hp: 5,
      jumps: 1,
      body: { reach: 0.85, power: 2, kb: 0.6 },
      kinds: { skill: 'shot', move: 'dash', special: 'blast' },
      shot: 'punch',
      skills: {
        skill: { name: 'ソニック・ラッシュ', note: '拳圧を速く打ち出す（近距離）', frame: 'sk1', cd: 18, short: true },
        move: { name: 'カウンター・ブラスト', note: '身をかわして前へ踏み込み、打ち返す（回避・迎撃）', frame: 'sk2', cd: 40, chain: 1, dmg: 2 },
        special: { name: 'メテオ・ストレート', note: '渾身の一撃の衝撃波を前へ放つ（前方・一撃）', frame: 'sk3', shot: 'impact', dmg: 6 },
      },
    },
    rena: {
      name: 'レナ',
      style: 'ハイキックで上まで蹴り上げ、高く跳ぶ',
      weapon: '蹴り',
      traits: ['蹴りが上下に 1.3 倍広く、1.15 倍遠くまで届く', 'ジャンプが 1.3 倍高い', '必殺は星をまとって前へ飛び蹴り'],
      hp: 5,
      jumps: 1,
      body: { reach: 1.15, atkH: 1.3, jumpHeight: 1.3 },
      kinds: { skill: 'shot', move: 'burst', special: 'charge' },
      shot: 'heart',
      skills: {
        skill: { name: 'ハート・キック', note: '蹴りでハートを飛ばす（遠距離）', frame: 'sk1', cd: 26 },
        move: { name: 'サイクロン・キック', note: '回し蹴りで風をまとい、前へ抜ける（移動・攻撃）', frame: 'sk2', cd: 40 },
        special: { name: 'スター・キック', note: '星をまとって前へ長く飛び蹴りし、通った敵を打つ（突進・大技）', frame: 'sk3' },
      },
    },
    hana: {
      name: 'ハナ',
      style: '花びらを散らす連打と、2 回続くステップ',
      weapon: '花柄のグローブ',
      traits: ['通常攻撃は 0.9 倍と少し短いが、強さが 1.5 倍', '駆を 2 回続けて出せ、2 段ジャンプができる', '必殺を出すと体力が 1 戻る'],
      hp: 5,
      jumps: 2,
      body: { reach: 0.9, power: 1.5, run: 1.05 },
      kinds: { skill: 'shot', move: 'dash', special: 'blast' },
      shot: 'rose',
      skills: {
        skill: { name: 'ローズ・ブルーム', note: '花びらの拳圧を飛ばす（遠距離）', frame: 'sk1', cd: 24 },
        move: { name: 'フローラル・ホイップ', note: '花のつるをまとって前へ抜ける。2 回まで続けて出せる（回避・迎撃）', frame: 'sk2', cd: 46, chain: 2 },
        special: { name: 'チャーム・ハート', note: '大きなハートを前へ放ち、体力を 1 戻す（前方・一撃）', frame: 'sk3', shot: 'bigHeart', heal: 1 },
      },
    },
  };
  // はじめから使える 2 人と、ライバル戦で勝つと使えるようになる 15 人
  const STARTERS = ['tsubaki', 'yuki'];
  const RIVALS = ['kirara', 'shizuku', 'mao', 'suzu', 'rin', 'sumire', 'honoka', 'touka', 'kanon', 'mai', 'hibiki', 'kei', 'akira', 'rena', 'hana'];
  const ROSTER = STARTERS.concat(RIVALS);
  const RIVAL_HP = 40;
  // 使えるキャラ（はじめの 2 人と、勝ったライバル）
  function usable(unlocked) {
    return ROSTER.filter((id) => STARTERS.includes(id) || (unlocked || []).includes(id));
  }
  // チームの 2 人を選ぶ。選んだキャラが先に出る。もう 1 人は、それまで先に出ていたキャラ（同じなら入れ替え）
  function pickTeam(team, id, unlocked) {
    const ok = usable(unlocked);
    const cur = validTeam(team, unlocked);
    if (!ok.includes(id)) return cur;
    if (id === cur[0]) return cur;
    if (id === cur[1]) return [cur[1], cur[0]];
    return [id, cur[0]];
  }
  // 保存されたチームが使えないキャラを含むときは、はじめの 2 人に戻す
  function validTeam(team, unlocked) {
    const ok = usable(unlocked);
    if (Array.isArray(team) && team.length === 2 && team[0] !== team[1] && team.every((id) => ok.includes(id))) return team.slice();
    return STARTERS.slice();
  }
  // 相棒（チームのもう 1 人）
  function mateOf(team, id) {
    return team[0] === id ? team[1] : team[0];
  }

  // 通常攻撃の 4 段（シートの「通常攻撃 1〜3」と「コンボフィニッシュ」）。
  // dur は動きの長さ、act は当たりが出ている間（刻み）、next はこの刻みから次の段を受け付ける。
  // reach と h は当たりの幅と高さ（px）。シートの攻撃の絵の、拳や足の先から伸びる弧のエフェクトが届く所まで取る
  // （体の前 40〜60px。2026-12-21 ユーザー決定「元のデザイン画くらいの範囲に」）。
  // launch はフィニッシュで敵を浮かせる強さ
  const COMBO = [
    { frame: 'atk1', dur: 14, act: [3, 9], next: 5, dmg: 1, reach: 40, h: 36, kb: 1.6, launch: 0 },
    { frame: 'atk2', dur: 15, act: [4, 10], next: 6, dmg: 1, reach: 46, h: 40, kb: 1.8, launch: 0 },
    { frame: 'atk3', dur: 17, act: [5, 12], next: 7, dmg: 1, reach: 50, h: 44, kb: 2.2, launch: 0 },
    { frame: 'fin', dur: 28, act: [7, 16], next: 99, dmg: 3, reach: 60, h: 52, kb: 5.6, launch: 4.2 },
  ];
  // 段の受付が切れるまでの刻み。これを過ぎて押すと 1 段目からやり直す
  const COMBO_GRACE = 12;

  // 押した刻みで次にどの段を出すか。step は今出している段（-1 = 出していない）、t はその段の経過刻み
  function nextCombo(step, t) {
    if (step < 0) return 0;
    const cur = COMBO[step];
    if (step >= COMBO.length - 1) return t >= cur.dur ? 0 : -1;
    if (t < cur.next) return -1; // まだ早い（先行入力として持っておく）
    if (t > cur.dur + COMBO_GRACE) return 0;
    return step + 1;
  }

  const GAUGE_MAX = 100;
  // ゲージ（必殺技）: 攻撃が当たると増え、被弾でも少し増える。星のかけらでも増える
  const GAUGE = { hit: 6, kill: 6, hurt: 8, shard: 2 };
  function addGauge(v, kind) {
    const n = (Number.isFinite(v) ? v : 0) + (GAUGE[kind] || 0);
    return Math.max(0, Math.min(GAUGE_MAX, n));
  }

  // 立ち絵（会話用）の表情を、今の状態から選ぶ。上にあるほど優先する
  // s: { hp, maxHp, down, hurtT, skillT, joyT, joyKind, idleT }（〜T は残りの刻み、idleT は操作のない刻み）
  function pickFace(s) {
    if (s.down) return 'cry';
    if (s.hurtT > 0) return 'surprise';
    if (s.skillT > 0) return 'fired';
    if (s.joyT > 0) return s.joyKind === 'wink' ? 'wink' : 'smile';
    if (s.hp <= Math.max(1, Math.floor(s.maxHp * 0.4))) return 'trouble';
    if (s.idleT >= 300) return 'think';
    return 'normal';
  }

  // 歩きのこま。シートは動きごとに 1 こまなので、待機 2 こまと歩き・走りを順に回して足を運ぶ
  const WALK_CYCLE = ['idleB', 'walk', 'run', 'walk'];
  function walkFrame(dist) {
    const i = Math.floor(Math.max(0, dist) / 10) % WALK_CYCLE.length;
    return WALK_CYCLE[i];
  }
  function jumpFrame(vy) {
    if (vy < -2) return 'jumpUp';
    if (vy < 2) return 'jumpTop';
    return 'jumpDown';
  }

  // 保存。形が想定と違えば既定値に戻す
  const STORE = 'yoru-kake-v1';
  // ポイント（2026-12-23 ユーザー決定「ポイントは加算で、衣装チェンジやキャラ解放で使う」）。遊んだ分の得点をためて、仲間の解放に使う。
  // 値段は後から加わった子ほど高い（同じ日に加わった子は同じ値段）。衣装チェンジはデザインができるまで保留
  const POINTS_MAX = 99999999;
  const PRICE_TIERS = [
    { ids: ['kirara', 'shizuku', 'mao', 'suzu'], price: 3000 },
    { ids: ['rin', 'sumire', 'honoka'], price: 5000 },
    { ids: ['touka'], price: 7000 },
    { ids: ['kanon', 'mai', 'hibiki', 'kei', 'akira', 'rena', 'hana'], price: 9000 },
  ];
  function priceOf(id) {
    const t = PRICE_TIERS.find((q) => q.ids.includes(id));
    return t ? t.price : 0;
  }
  // ポイントで仲間を解放する。足りなければ、またはもういるなら、そのまま返す（ok が false）
  function buy(save, id) {
    const price = priceOf(id);
    if (!price || save.unlocked.includes(id) || save.points < price) return { ok: false, save };
    return { ok: true, save: { ...save, points: save.points - price, unlocked: save.unlocked.concat(id) } };
  }
  function parseSave(text, stageCount) {
    const def = { best: 0, points: 0, reached: 0, cleared: false, muted: false, team: STARTERS.slice(), unlocked: [] };
    let v;
    try {
      v = JSON.parse(text || 'null');
    } catch (e) {
      return def;
    }
    if (!v || typeof v !== 'object' || Array.isArray(v)) return def;
    const out = {
      best: Number.isFinite(v.best) && v.best >= 0 ? Math.min(Math.floor(v.best), 99999999) : 0,
      points: Number.isFinite(v.points) && v.points >= 0 ? Math.min(Math.floor(v.points), POINTS_MAX) : 0,
      reached: Number.isInteger(v.reached) && v.reached >= 0 && v.reached < stageCount ? v.reached : 0,
      cleared: v.cleared === true,
      muted: v.muted === true,
      team: STARTERS.slice(),
      unlocked: Array.isArray(v.unlocked) ? RIVALS.filter((id) => v.unlocked.includes(id)) : [],
    };
    // 前の版は先に出るキャラ（hero）だけを持っていた
    const team = Array.isArray(v.team) ? v.team : v.hero === 'yuki' ? ['yuki', 'tsubaki'] : null;
    out.team = validTeam(team, out.unlocked);
    return out;
  }

  // 当たり判定（矩形どうし）
  function overlap(a, b) {
    return a.x < b.x + b.w && a.x + a.w > b.x && a.y < b.y + b.h && a.y + a.h > b.y;
  }

  // 攻撃の当たりの矩形。facing は 1（右）か -1（左）。体の前に reach だけ伸ばす
  // 背中側の 8px も含める（重なるほど近い敵に当たらないことがないように）。h が体より高いときは上に伸ばす
  function hitBox(p, reach, h = 30, dy = 6) {
    const x = p.facing > 0 ? p.x + p.w - 8 : p.x - reach + 8;
    const y = h > p.h - dy ? p.y + p.h - h : p.y + dy;
    return { x, y, w: reach, h };
  }

  // ツバキの技の楕円の軌道。中心から、前向きを 0、下向きを正とした角度 a の点
  function ellipsePoint(cx, cy, rx, ry, a, facing) {
    return { x: cx + Math.cos(a) * rx * facing, y: cy + Math.sin(a) * ry };
  }
  // 点 (x, y) が、中心 (cx, cy)・半径 rx, ry の楕円の、角度 a0 から a1 まで掃いた扇の中にあるか（inner より内側は除く）
  function inSweep(x, y, cx, cy, rx, ry, a0, a1, facing, inner = 0) {
    const u = ((x - cx) * facing) / rx;
    const v = (y - cy) / ry;
    const r = Math.hypot(u, v);
    if (r > 1 || r < inner) return false;
    const a = Math.atan2(v, u);
    return a >= Math.min(a0, a1) && a <= Math.max(a0, a1);
  }
  // チェーンスラッシュの当たる角度の終わり。鎖の先が前へ来たら（a が 0 以上）、
  // 弧と体のあいだ（前の足もとまで）も当たりにする（2026-12-21 ユーザー決定「弧の内側も当たり判定に」）。
  // 線の上だけにすると、弧の終わりより下にいる足もとの近い敵に当たらないため
  function chainAngle(a) {
    return a >= 0 ? Math.PI / 2 : a;
  }
  // 空中でもう一度跳べるか。used は地面を離れてから空中で跳んだ回数
  function canAirJump(hero, onGround, coyote, used) {
    if (onGround || coyote > 0) return false;
    return used < (HEROES[hero] ? HEROES[hero].jumps : 1) - 1;
  }

  // キャラごとの跳び方。jumpHeight は跳ぶ高さの倍率、hang は宙にいる時間の倍率（高さは変えない）。
  // 重さを 1/hang² に、跳ぶ速さを √jumpHeight / hang にすると、高さは jumpHeight 倍・宙にいる時間は hang 倍になる
  function physics(hero) {
    const b = (HEROES[hero] && HEROES[hero].body) || {};
    const jh = b.jumpHeight || 1;
    const hang = b.hang || 1;
    return { grav: 1 / (hang * hang), jump: Math.sqrt(jh) / hang, fall: 1 / hang, run: b.run || 1, glide: b.glide || 0, kb: b.kb || 1, push: b.push || 1 };
  }
  // キャラごとの通常攻撃 4 段（届く距離・高さ・強さを body の倍率で変える）
  const comboCache = {};
  function comboFor(hero) {
    if (comboCache[hero]) return comboCache[hero];
    const b = (HEROES[hero] && HEROES[hero].body) || {};
    const mul = (i) => (Array.isArray(b.reach) ? b.reach[i] : b.reach) || 1;
    comboCache[hero] = COMBO.map((c, i) => ({ ...c, reach: Math.round(c.reach * mul(i)), h: Math.round(c.h * (b.atkH || 1)), dmg: Math.max(1, Math.round(c.dmg * (b.power || 1))) }));
    return comboCache[hero];
  }

  // キャラ紹介の大きな絵のファイル。n は 1（上半身）か 2（全身）。JPEG 以外の絵は HEROES.*.artExt に [1 枚目, 2 枚目] の拡張子を書く
  function artFile(hero, n) {
    const ext = (HEROES[hero] && HEROES[hero].artExt && HEROES[hero].artExt[n - 1]) || 'jpg';
    return 'assets/heroes/' + hero + '-art' + n + '.' + ext;
  }

  // バーストステップの弧: 経過の割合 t（0〜1）で、地面から浮く高さ（上が負）
  function hopOffset(t, height) {
    const k = Math.max(0, Math.min(1, t));
    return -Math.sin(k * Math.PI) * height;
  }

  // クリアしたときのひとこと（シート左の大きな立ち絵と一緒に出す。絵は 2 枚のどちらか）
  const CLEAR_LINES = {
    tsubaki: ['よし、次。夜はまだ長いよ', 'ふふ、ちょろいね', 'ユキ、ちゃんとついてきてる？', 'この調子で塔まで行こう'],
    yuki: ['やったー！ハートで大勝利！', 'ツバキちゃん、見てた見てた？', 'えへへ、次もいっくよー！', 'もこもこパワー、全開だよ！'],
    kirara: ['キラッと決まったね！', '星が味方してくれたみたい', 'まだまだ輝けるよ！', 'ふふ、今夜は星がきれい'],
    shizuku: ['水の流れのままに、ね', 'きれいに決まったかな？', '鎖さばきも上手でしょ？', 'さ、次の舞台へ行こう'],
    mao: ['夜はわたしの時間だよ', 'コウモリたち、よくやった！', 'もっと強いのはいないの？', 'ふふん、楽勝だね'],
    suzu: ['にゃっ、勝ったよ！', '鈴の音、聞こえた？', 'ごろごろ…ちょっと休憩', '次もがんばるにゃ！'],
    rin: ['…終わり。次へ行こう', '刃に迷いはない', '悪くない手ごたえだね', '夜の風が気持ちいい'],
    sumire: ['一筆、書き上げました', '墨の跡も美しく、ね', 'ふう、良い運筆でした', 'さあ、次の頁へ参りましょう'],
    honoka: ['燃えちゃった、えへへ', 'あったかい勝利だね！', 'まだまだ燃えられるよ', 'きらきらの炎、見てくれた？'],
    touka: ['この戟の届く先が、わたしの間合い', '灯りが道を照らしてくれたね', 'ふふ、紅い炎はきれいでしょう？', 'さあ、次の夜へ参りましょう'],
    kanon: ['きれいな和音で終われたね', '真珠みたいに輝いてた？', 'アンコールはまた今度ね', '次の楽章へ行きましょう'],
    mai: ['舞い終わり、です', '扇の風、気持ちよかった？', 'きらきらの結晶、見えた？', 'さあ、次の舞台へ'],
    hibiki: ['いいリズムだったね！', 'タンバリン、鳴らしすぎた？', 'みんなの心に響いたかな', 'まだまだ叩けるよ！'],
    kei: ['ビート、キマったね', '最後のクロス、見てた？', 'ちょっと休憩してから次ね', 'ノってきた、もう一曲！'],
    akira: ['よし、一本！', '拳は正直だからね', '息が上がってきたかな', 'まだまだ打てるよ'],
    rena: ['蹴りの角度、完璧だったでしょ', 'スカートでも高く跳べるの', 'ふふ、星が見えた？', '次も蹴っ飛ばしていこう'],
    hana: ['花まるの勝利だね', 'バラの香り、残ったかな', 'ちょっとくたびれちゃった', 'まだ咲き続けるよ！'],
  };
  // ライバルに勝って、仲間になったときのひとこと
  const JOIN_LINES = {
    kirara: '負けちゃった。わたしも一緒に連れてって！',
    shizuku: 'あなたたちの踊り、気に入ったよ。仲間に入れて',
    mao: 'くっ…強いね。いいよ、手を貸してあげる',
    suzu: 'まいったにゃ。これからよろしくね！',
    rin: '見事だ。その腕、隣で見せてもらう',
    sumire: '参りました。わたくしの筆、お貸しいたします',
    honoka: '負けちゃった！一緒に夜を明るくしようね',
    touka: 'お見事です。この戟、あなたのために振るいましょう',
    kanon: 'あなたたちの音、好きになっちゃった。一緒に奏でさせて',
    mai: '負けました。わたしの扇、あなたたちと舞わせて',
    hibiki: 'やられた〜！ねえ、わたしも一緒に鳴らしていい？',
    kei: 'いいグルーヴだった。仲間に入れてよ',
    akira: '参った！次は隣で一緒に打たせて',
    rena: '強いね。わたしの蹴り、貸してあげる',
    hana: '負けちゃった。これからはあなたたちのために咲くね',
  };
  const CLEAR_ARTS = 2;
  // rnd は 0 以上 1 未満の数（Math.random）。絵の番号（1 か 2）とひとことを選ぶ
  function pickClear(hero, rnd) {
    const lines = CLEAR_LINES[hero] || CLEAR_LINES.tsubaki;
    const r = Number.isFinite(rnd) ? Math.max(0, Math.min(0.999999, rnd)) : 0;
    return { art: 1 + Math.floor(r * CLEAR_ARTS), line: lines[Math.floor(((r * CLEAR_ARTS) % 1) * lines.length)] };
  }

  const api = {
    HEROES, STARTERS, RIVALS, ROSTER, RIVAL_HP, POINTS_MAX, PRICE_TIERS, priceOf, buy, usable, pickTeam, validTeam, mateOf, JOIN_LINES, COMBO, COMBO_GRACE, nextCombo, GAUGE_MAX, GAUGE, addGauge, pickFace, WALK_CYCLE, walkFrame, jumpFrame, STORE, parseSave,
    overlap, hitBox, ellipsePoint, inSweep, chainAngle, canAirJump, physics, comboFor, artFile, hopOffset, CLEAR_LINES, CLEAR_ARTS, pickClear,
  };
  root.Yoru = root.Yoru || {};
  root.Yoru.Rules = api;
  if (typeof module === 'object' && module.exports) module.exports = api;
})(typeof window !== 'undefined' ? window : globalThis);
