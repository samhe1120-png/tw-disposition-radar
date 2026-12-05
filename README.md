# 處置股雷達－台股上市櫃處置股與注意股自動追蹤網站

每天盤後自動抓取 **臺灣證券交易所（TWSE）** 與 **證券櫃檯買賣中心（TPEx）** 的最新「處置股」與「注意股」公告，更新免費公開網站並透過 **Discord Webhook** 推播明日新進處置／即將出關名單。

## 主要功能

- **明日處置焦點總覽**：一眼看清「明日開始處置（新入關）」、「明日處置中」、「明日最後一天（即將出關）」。
- **深色月曆與清單檢視**：支援依「公布日」或「開始處置日」切換月曆、即時搜尋代號／名稱、依分盤（2 / 5 / 20 分盤）與上市／上櫃篩選，並可一鍵隱藏可轉債與權證。
- **處置明細彈窗**：點擊任何股票即可查看完整處置期間、處置條件、撮合間隔與官方公告原文。
- **注意股分頁**：同步抓取近 14 日上市櫃注意股，累計達 3 次以上以橘紅標示，輔助提早掌握可能進處置的標的。
- **Discord 每日盤後推播**：透過 GitHub Actions 每個交易日盤後自動執行並發送精美卡片通知。

---

## 免費上線教學（GitHub Pages + GitHub Actions，全程免開電腦）

### 步驟 1：建立 GitHub Repository 並上傳檔案
1. 登入 [GitHub](https://github.com/)，點選右上角 **+** → **New repository**。
2. 輸入名稱（例如 `tw-disposition-radar`），權限選 **Public**（免費帳號使用 GitHub Pages 需為 Public），點 **Create repository**。
3. 將本資料夾 `tw-disposition-radar` 內的所有檔案（包含 `.github`、`scripts`、`docs`、`README.md`）上傳到該 Repository。

### 步驟 2：開啟 GitHub Pages（產生公開網址）
1. 進入你的 Repository → 上方 **Settings** → 左側選單 **Pages**。
2. 在 **Build and deployment** → **Source** 選擇 **Deploy from a branch**。
3. **Branch** 選擇 `main`，資料夾選擇 `/docs`，按下 **Save**。
4. 等待 1～2 分鐘後重新整理，畫面上方就會出現你的專屬網址，例如：
   `https://<你的帳號>.github.io/tw-disposition-radar/`

### 步驟 3：設定 Discord Webhook 自動推播
1. 在你的 Discord 伺服器頻道旁點選 **編輯頻道（齒輪）** → **整合** → **Webhook** → **新 Webhook** → **複製 Webhook 網址**。
2. 回到 GitHub Repository → **Settings** → 左側 **Secrets and variables** → **Actions**。
3. 在 **Secrets** 分頁點 **New repository secret**：
   - Name：`DISCORD_WEBHOOK_URL`
   - Secret：貼上剛才複製的 Discord Webhook 網址
4. （選填）在 **Variables** 分頁點 **New repository variable**：
   - Name：`SITE_URL`
   - Value：貼上步驟 2 產生的 GitHub Pages 網址（推播卡片會附上網站捷徑按鈕）。

### 步驟 4：測試立即抓取與推播
1. 到 GitHub Repository 上方點 **Actions**。
2. 點選左側 **每日更新台股處置股與注意股** → 右側 **Run workflow** → 點綠色 **Run workflow**。
3. 執行完成後（約 15 秒），Discord 就會立刻收到今日的明日處置股推播，網站也會同步更新！

之後每個交易日（週一至週五）台灣時間 **18:45** 與 **19:30** 都會自動更新，完全不用開電腦。
