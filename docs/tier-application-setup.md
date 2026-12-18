# ティア申請・サポート機能のセットアップ

## 1. Discord ログイン（OAuth2）
1. Discord Developer Portal → アプリ → OAuth2 → Redirects に `https://（サイトURL）/api/auth/callback` を追加
   （ローカルなら `http://localhost:8888/api/auth/callback` も）
2. Client ID / Client Secret を Netlify の環境変数に登録（`.env.example` 参照）

## 2. Netlify の環境変数
`.env.example` の6項目。`SESSION_SECRET` と `BOT_SECRET` は自分で生成した長いランダム文字列にする。
データは Netlify Blobs に保存される（追加設定不要）。

## 3. 運営へのDM通知（Bot の起動は不要）
- サイトが Discord の API で直接DMを送ります。Netlify の環境変数 `DISCORD_BOT_TOKEN` にBotトークンを登録するだけです（Secret指定にする）。
- Botと運営アカウントが同じサーバーにいて、そのサーバーのメンバーからのDMを許可している必要があります。
- DMを送れなかったときは、通知が `/api/bot/events` のキューに残ります（旧方式の `bot/` を別の環境で動かしていれば、そちらが拾います）。通知は常に運営パネルでも確認できます。

## 4. 仕様メモ
- 審査はプレイ動画（Java Editionでの戦闘も評価対象）と実績の記述で行う。動画・キルログのスクリーンショットは任意。動画が無い場合は実績の記述が必須
- 動画も実績も無い場合は申請を受け付けず、「こちら」から異議申し立てができる（Java EditionのMCIDは任意。Mojang APIで照合し、存在しなければ送信できない）
- 異議申し立てはモデレーターが審査する。新規ティア申請は「受理（ティアを登録）」か「棄却」、昇格試験は「昇格 / 変動なし / 降格 / 棄却」
- 通常の昇格試験は、運営が拒否できない（棄却できるのは異議申し立てのみ）
- MCID照合: 統合版は GeyserMC Global API。存在しなければ申請不可。照合サービス側の障害時は「未照合」印を付けて受け付ける
- 返信できるのはサポート経由の通知のみ（サーバー側でも検査）
