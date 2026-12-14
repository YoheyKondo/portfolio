# Yohei Kondo

Webアプリケーションとクラウドインフラの両方を担当するフルスタックエンジニアです。
PHP / Node.js によるリアルタイムシステムの開発から、AWS 上での構築・運用・障害対応まで、一貫して手がけています。

公開ページ：https://yoheykondo.github.io/portfolio/ （プロフィールと、個人で作っている小さな Web アプリの一覧）

## 得意分野

- **リアルタイムWeb**：WebSocket（PHP / Node.js）を使った入札・通知システム。再接続、ハートビート、iOS Safari のバックグラウンド時の切断対策
- **WebRTC 配信基盤**：mediasoup による SFU サーバーの構築・運用（EC2、PM2、Socket.IO）
- **AWS インフラ**：EC2 / ECS / ALB / CloudFront / Lambda@Edge の設計・運用と障害調査
- **信頼性とセキュリティ**：競合状態（レースコンディション）の調査と修正、コードレビュー、脆弱性対応
- **開発の自動化**：GitHub Actions と生成AIを組み合わせたコードレビューや業務の自動化

## 技術スタック

| 分野 | 技術 |
|---|---|
| 言語 | PHP, JavaScript (Node.js), SQL |
| リアルタイム | WebSocket (Ratchet), Socket.IO, WebRTC (mediasoup) |
| インフラ | AWS (EC2, ECS, ALB, CloudFront, Lambda, Lambda@Edge, RDS), Apache, Amazon Linux, Ubuntu |
| データベース | MySQL |
| ツール | Git, GitHub Actions, PM2, AWS SAM, New Relic |

## 取り組んできたこと

- リアルタイム入札システムで、同時入札時に起きる競合状態を特定し、DB側で一度に判定・登録する形に改修
- WebSocket サーバーのセキュリティ・品質レビューを行い、認証情報の扱いや SQL インジェクションなどの課題を洗い出して改善
- 高負荷時の ECS タスクの CPU 不足とヘルスチェック失敗を調査し、処理の分割による改善策を提示
- Lambda@Edge の画像リサイズ処理を AWS SDK v3 と新しい Node.js ランタイムへ移行
- WebRTC SFU サーバーの依存ライブラリ更新と脆弱性（CVE）対応

## About (English)

Full-stack engineer working across web applications and AWS infrastructure.
I build real-time systems with PHP and Node.js (WebSocket, WebRTC / mediasoup) and run them in production on EC2 and ECS, from design through incident response.

Site: https://yoheykondo.github.io/portfolio/
