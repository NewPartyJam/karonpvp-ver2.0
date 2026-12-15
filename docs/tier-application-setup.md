# ティア申請・サポート機能のセットアップ

## 1. Discord ログイン（OAuth2）
1. Discord Developer Portal → アプリ → OAuth2 → Redirects に `https://（サイトURL）/api/auth/callback` を追加
   （ローカルなら `http://localhost:8888/api/auth/callback` も）
2. Client ID / Client Secret を Netlify の環境変数に登録（`.env.example` 参照）

## 2. Netlify の環境変数
`.env.example` の6項目。`SESSION_SECRET` と `BOT_SECRET` は自分で生成した長いランダム文字列にする。
データは Netlify Blobs に保存される（追加設定不要）。

## 3. MWS 上の通知Bot（`bot/` フォルダ）
- `bot/` をMWSにアップロードし、`npm install` → `npm start`
- 環境変数: `DISCORD_BOT_TOKEN`（Botのトークン。**コードやGitに書かない**）、`ADMIN_DISCORD_ID`、`SITE_URL`、`BOT_SECRET`（Netlifyと同じ値）
- BotはNetlifyに接続せず、15秒ごとにサイトの `/api/bot/events` を取得して運営にDMを送る
- DMを受け取るには、Botと運営アカウントが同じサーバーに入っており、そのサーバーのメンバーからのDMを許可している必要がある
- Botが落ちていても通知は溜まり、復帰後にまとめて届く。サイトの「運営」メニューでも常に確認できる

## 4. 仕様メモ
- MCID照合: 統合版。GeyserMC Global API（`/v2/xbox/xuid/{gamertag}`）。存在しなければ申請不可。照合サービス側の障害時は「未照合」印を付けて申請を受け付け、運営が履歴で確認する
- ティアの振り分けは従来どおりコード側（`src/data/rankings.ts`）で行う。飛び級は通知のみ
- 異議申し立て: 拒否されても1回は再申し立て可、2回目も拒否されると不可。受理すると申請は「受付中」に戻る
- 返信できるのはサポート経由の通知のみ（サーバー側でも検査）
