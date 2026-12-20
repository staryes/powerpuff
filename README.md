# Powerpuff

以 **Pi coding agent 為主線**的多角色開發流程：GPT 素子負責方向與計畫審查，Mistral 美里與三人組負責規劃及執行。另保留獨立的 **Claude Code 版設定佔位**，該版所有角色限用 Claude 產品，詳細設定待在 Claude Code 完成。

## 角色與流程

```text
你 ↔ 素子：目標、取捨、邊界（grill：一輪一輪問完只有你能決定的事，寫進 brief）
       ↓
     美里：粗切任務、依賴、lane
       ↓
     花花：I/O 契約、檔案/命令邊界、可執行驗證；可退回不合理切分
       ↓
     美里：整合計畫
       ↓
     金魚：沒看過對話的獨立素子，只讀 brief／計畫／契約，列出沒寫出來的假設
       ↓
     素子：審查整體計畫與所有契約，逐條回應金魚的發現
       ↓
     美里：泡泡實作 → 毛毛獨立驗證 → 普通實作退件循環
       ↓
     素子：接收結果／處理升級問題
```

| 角色 | Pi 預設後端 | 權責 |
|---|---|---|
| 素子 Motoko | `openai-codex/gpt-6-astra` / high | 主要對話入口、方向、計畫審查；不親自實作 |
| 美里 Misato | `mistral/mistral-medium-3.5` / high | 跨任務拆分、排程、執行與退件編排 |
| 花花 Blossom | 同上 | 單一任務的精確契約與驗證標準；能挑戰切分 |
| 泡泡 Bubbles | 同上 | 契約內實作與自測 |
| 毛毛 Buttercup | 同上 | 獨立驗證、typed findings，不修補產品 |
| 莉莉 Lily | 同上 | 使用者選擇的低風險小任務，一人規劃／實作／自測，不能派工 |
| 赫蘿 Holo | `openai-codex/gpt-6-astra` / high | 素子按需叫用的商業顧問，無核准權 |

這是模型設定，不是能力保證。修改 `.pi/powerpuff.json` 可調整各角色 profile 與預算；模型不存在或未設定認證會明確失敗，不 fallback。Thinking 仍受模型/provider 能力限制。

## Pi Quick Start

需求：Git、Bash、Python 3、Node >=22.18、目前支援 project trust / extensions 的 Pi。離線 guard 測試另外需要 jq。安裝不需要 `npm install`。

```bash
cd /path/to/project
git clone <this-repo> powerpuff
./powerpuff/ppg attach --harness pi --mode clean --yes
./powerpuff/ppg doctor
pi --list-models astra
pi --list-models mistral-medium-3.5
pi --approve
```

在 Pi：

```text
/ppg-run 討論並實作這個任務（也可以附 OpenSpec change id）
```

`/ppg-run` 切換主 session 至素子；她派出 Mistral 美里，後者可再派花花／泡泡／毛毛。每個 child 是獨立 Pi process。工具層只允許固定派遣樹，不能靠自填 requester 冒充角色。

派工前素子會先 grill 你（[templates/common/grill.md](templates/common/grill.md)）：每輪把當下問得出來、且會改變計畫的決定一次問完，每題附她的建議答案；查得到的事實她自己查，不問你。沒有待決定的事就不問。你隨時可以說「夠了」，剩下沒決定的會以 Assumptions 寫進 `brief.md`，而不是留在她腦中。

### 美里直達入口

需求已清楚時可省去素子的前期討論：

```text
/ppg-misato 依這份已確認的需求規劃並執行
```

美里整合花花契約後，仍須經 `powerpuff_submit_plan` 叫出獨立 GPT 素子審查；美里不能自行放行。

#### Headless（給 supervisor 用）

```bash
pi -p --approve --ppg-misato --ppg-status .agent/status "依 tasks/foo.md 完成任務"
```

prompt 本身就是任務（`pi -p "/ppg-misato …"` 不行：print mode 在指令 handler 返回後就結束，排進去的 turn 不會跑）。審查與執行的關卡跟互動版相同，差別只有：

- 沒有人能回答問題。缺少只有使用者能決定的事時，美里以 `powerpuff_finish(status="blocked")` 加 requirement finding 結束，不猜。
- 根美里多一個 `powerpuff_finish`，用 receipt 收尾；`--ppg-status` 指定的檔案第一行是 `working|blocked|done`，第二行是目前步驟或卡住的原因。
- 入口失敗（模型不存在、owner lock 被占）時 fail closed：prompt 不會被當成一般 Pi turn 執行。
- 不 commit、不勾 checklist；成果留在工作目錄等人看。

要平行跑多個批次，就各開一個 git worktree 並在裡面 `ppg attach`（clone 要複製，不能 symlink）。Emacs 的 `yuri-agent-spawn` 用 `ppg-misato` profile 就是這樣做的。

### 日常入口：一人做、另一人驗

```text
/ppg-daily 修正一個具體、可局部驗證的問題
/ppg-daily-execute
```

從乾淨 Git worktree 啟動。沿用莉莉與毛毛的既有模型設定：莉莉寫短 scope，列明檔案、驗收標準和確切命令；你看完按同意才開始實作。毛毛在獨立程序驗收，只能讀產品檔、跑你同意的驗收命令，不能用編輯工具改產品或測試。範圍不明、跨專案、改權限或資料遷移，改走正式流程；缺測試或驗收時 diff 變動，不會標完成。

`kotodute/plans/<batch>/daily-review.json` 記錄通過驗收的 Git base、工作樹摘要、變更檔案、scope 摘要與驗收結果。改動留在工作樹給你看；不 commit、不勾 checklist、不合併。重開不會恢復權限。這個入口先限互動式 Pi，既有 Yurimacs 背景 profile 不變。命令限制不是 OS 沙盒，請只核准可信任的測試。

### 莉莉輕量入口

```text
/ppg-lily 修正這個局部低風險問題
```

莉莉只能先讀檔、寫 `kotodute/lily/task.md` 和共享紀錄。規劃完成後由你執行：

```text
/lily-execute
```

Pi 會顯示整份 task 請你確認，再捕捉不可自行擴張的檔案／命令白名單。莉莉不必經素子審查，但只能自測，不能宣稱獨立驗收。超出輕量範圍時停止、保留證據，由你回到素子與正式管線。

### 切換 owner

先 Escape 停止並等待 child tree 結束，再：

```text
/ppg-stop
/ppg-run 根據莉莉留下的問題與證據重新規劃
```

一個專案同時只有一個 Powerpuff entry owner。Root session 持有 `.pi/powerpuff-owner.lock`，防止另一個 Powerpuff session 同時接管。正常 shutdown/reload 會釋放；強制終止留下的 stale lock 必須先檢查 `owner.json` 的 PID 再人工移除。

Skill 是角色說明，**單獨 `/skill:ppg-*` 不會啟用權限防護**。必須使用上述入口命令。`/ppg-stop` 會恢復普通 Pi 工具；它是退出工作流，不是受限 agent 可用的逃生工具。

## 計畫審查與執行

- `kotodute/plans/<batch>/plan.json`：美里擁有，task id、goal、lane、dependsOn，拓樸排序。
- `tasks/<id>/scope.md`：花花擁有，明確 I/O、驗證、allowed/denied paths、executor/reviewer commands。
- 素子 `powerpuff_inspect_plan` → 閱讀每份契約 → `powerpuff_decide`。
- 大象與金魚：素子聽過整段對話（大象），看不出文件漏寫了什麼。`powerpuff_inspect_plan` 會先派出一個沒看過對話的獨立素子（金魚），只讀 brief／plan／scope 並回報下游得用猜的地方。金魚的結論是證據不是核准：素子仍須自己裁決，但只能用文件回應；答案只存在於對話裡，就代表該補進 `brief.md` 後重審。每次 inspect 多一次 GPT child 呼叫，金魚失敗則無法核准。
- Runtime 綁定 brief／plan／scope 的 SHA-256；變更後必須重審。`review.json` 是稽核紀錄，不是可重播的權限 token。
- `powerpuff_finish` 產生角色 Koto 與結構化結果。只有毛毛的 approved receipt 能完成正式任務；美里不能自報取代它。
- `implementation` 在契約內重試；`contract`、`requirement`、`architecture-security`、`human-only` 必須停止並回到正確 owner。
- 預設同一工作目錄**序列執行**，最大深度 2；尚未提供 worktree 平行模式。獨立 context 不等於檔案隔離。
- 設定包含派遣次數、review cycle、時間、turn、reported-cost 上限。費用是回報後的軟上限，可能超過一個 request；不包含主 session 的互動費用。

Reload/restart/owner switch 後只恢復 planning 身份，**不恢復執行核准**。歷史 Markdown 或舊 Lily state 不能授權。

## 安裝、更新與工作區

```text
project/
├── powerpuff/                  # 框架 checkout
├── kotodute/                   # 狀態，不被更新覆寫
│   ├── issues.md / handoff.md / human-todo.md / run-log.md
│   ├── journals/YYYY-MM.md
│   ├── plans/<batch>/          # brief、plan、review、tasks/*/scope 與 Koto
│   └── lily/                  # task、state、handoff.koto
└── .pi/
    ├── extensions/powerpuff.ts # 薄 re-export 指標
    ├── powerpuff.json          # models / limits
    └── skills/ppg-*/SKILL.md
```

- **clean**（預設）：kotodute 是巢狀 Git repo，工作區與指標寫入外層 `.git/info/exclude`。
- **tracked**：工作區／指標由團隊自行版控；`powerpuff/` clone 仍建議自行 exclude。
- 重複 attach 保留 state 與所有既有 ownership，更新 clean excludes；不覆蓋使用者自有檔案。
- 同一安裝的 clean/tracked 切換需人工遷移，安裝器不會偷偷改模式。

```bash
git -C powerpuff pull
# 第一次從 v0.5 升級，或需要重設受管理的 config / skills：
./powerpuff/ppg attach --harness pi --mode clean --update --yes
```

`--update` 將**受管理**的指標、模型設定、skills 換成新版預設；舊版先備份到 `kotodute/archive/ppg-upgrade-*/`，自訂模型/預算需人工合併回來。舊 manifest 未記錄的檔案不會被擅自接管，doctor 會提示 stale/custom runtime。新版薄指標讓後續 runtime 修補隨 framework pull 生效，Pi 需 `/reload`。

`detach` 會刪除整個 kotodute（含歷史與升級備份）和受管理指標，執行前自行保存需要的紀錄；框架 clone 與非受管理檔案保留。

## Claude Code 版：暫時標記

```bash
./powerpuff/ppg attach --harness claude --mode clean --yes
```

只安裝 `.claude/powerpuff.pending.json` 與 `/ppg` 設定入口。所有角色限用 **Claude Code / Claude 產品**，沒有 GPT/Mistral 或 Pi fallback。

**尚未提供角色模型對應、原生 dispatch、核准與 enforcement。**待你在 Claude Code 裡完成。詳見 [templates/claude/README.md](templates/claude/README.md)。舊 Claude/Vibe/OpenCode 範例保留供參考，不是新版可用後端。

`ppg doctor` exit code：`0` 離線檢查通過、`1` 有問題、`2` 含 Claude 待設定／legacy edition；不把 pending 宣稱為 ready。

## 安全與測試

權限攔截不是 OS sandbox。允許執行的測試或 build script 仍能使用執行者的 OS 權限；高風險或無人看管工作請用秘密隔離、獨立容器／user 和唯讀掛載。詳見 [docs/trust-model.md](docs/trust-model.md)。

```bash
npm test
# 離線測試；不呼叫模型 API，也不需要安裝 npm dependencies。
```

測試涵蓋角色派遣、審查摘要/契約變動、Lily 人類核准、秘密與 symlink、取消／程序樹、安裝重入／更新／detach。真實模型端到端測試仍需各 provider 認證、費用與人工驗證；見 [docs/pi-smoke-test.md](docs/pi-smoke-test.md)。

架構：[docs/architecture.md](docs/architecture.md)。原始設計文件保留在 `legacy/`。
