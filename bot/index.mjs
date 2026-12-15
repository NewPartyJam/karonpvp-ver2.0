// 鋼PvP 通知Bot（MWS で起動する）
// サイトの /api/bot/events を定期的に取りに行き、管理者に Discord DM で送る。
// 必要な環境変数: DISCORD_BOT_TOKEN, ADMIN_DISCORD_ID, SITE_URL, BOT_SECRET
import { Client, GatewayIntentBits } from 'discord.js'

const { DISCORD_BOT_TOKEN, ADMIN_DISCORD_ID, SITE_URL, BOT_SECRET } = process.env
for (const [k, v] of Object.entries({ DISCORD_BOT_TOKEN, ADMIN_DISCORD_ID, SITE_URL, BOT_SECRET })) {
  if (!v) throw new Error(`環境変数 ${k} が未設定です`)
}
const base = SITE_URL.replace(/\/$/, '')
const headers = { Authorization: `Bearer ${BOT_SECRET}`, 'Content-Type': 'application/json' }

const client = new Client({ intents: [GatewayIntentBits.Guilds] })
let busy = false

async function poll() {
  if (busy) return
  busy = true
  try {
    const res = await fetch(`${base}/api/bot/events`, { headers })
    if (!res.ok) throw new Error(`events: HTTP ${res.status}`)
    const { events } = await res.json()
    if (!events.length) return
    const admin = await client.users.fetch(ADMIN_DISCORD_ID)
    const done = []
    for (const ev of events) {
      try {
        await admin.send(ev.text.slice(0, 1900))
        done.push(ev.id) // 送れたものだけ確認済みにする（失敗分は次回再送）
      } catch (e) {
        console.error('DM送信に失敗:', e.message)
        break
      }
    }
    if (done.length) {
      await fetch(`${base}/api/bot/ack`, { method: 'POST', headers, body: JSON.stringify({ ids: done }) })
    }
  } catch (e) {
    console.error('poll error:', e.message)
  } finally {
    busy = false
  }
}

client.once('ready', () => {
  console.log(`ログイン: ${client.user.tag}`)
  void poll()
  setInterval(() => void poll(), 15_000)
})
client.login(DISCORD_BOT_TOKEN)
