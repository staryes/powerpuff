# Powerpuff

以 **Pi coding agent 為主線**的多角色開發流程。框架在每台電腦只裝一份，新專案跑一次 `ppg init`，只建立需要的檔案。角色不綁定模型：用你目前在 Pi 選的，或自己指定。

## 快速開始

每台電腦做一次：

```bash
git clone https://github.com/staryes/powerpuff ~/.local/share/powerpuff
npm install -g ~/.local/share/powerpuff      # ppg 指令
pi install ~/.local/share/powerpuff          # Pi 裡的 /ppg-* 指令
```

每個新專案，在 git repo 根目錄：

```bash
ppg init          # 只要紀錄檔
ppg init light    # 加上莉莉
ppg init full     # 整套角色
```

| 等級 | 會建立什麼 | 適合 |
|---|---|---|
| `records`（預設） | `AGENTS.md`、`CLAUDE.md`、`kotodute/handoff.md`、`kotodute/issues.md` | 任何 AI 都能交接，不需要 Pi |
| `light` | 再加 `.pi/powerpuff.json`、journal、human-todo、莉莉的任務檔 | 小而低風險的工作，一人規劃、實作、自測 |
| `full` | 再加 run-log；執行時才建立 `kotodute/plans/` | 要計畫審查與獨立驗證的工作 |

- 之後想升級，用更高的等級再跑一次。已存在的檔案一律不覆寫，也不會自動降級。
- `AGENTS.md`、`CLAUDE.md` 和 `kotodute/` 要 commit，其他電腦和雲端 AI 才接得下去。`.pi/powerpuff.json` 是這台電腦的設定，會自動排除在版控外。
- 重新 clone 或新開 git worktree 後，再跑一次 `ppg init`：它記得原本的等級，補回本機檔案。Worktree 會沿用主工作目錄的模型設定。
- 專案根目錄若已有 handoff 或 issues 檔，會提醒你併進 `kotodute/`，避免 AI 看錯份。
- 已經有 `AGENTS.md` 或 `CLAUDE.md` 時不會動它，只提醒你補上交接段落。
- OpenSpec 是選用的，另外用 `openspec init` 安裝。有 `openspec/` 時，需求以它為準。
- 更新框架：`git -C ~/.local/share/powerpuff pull`，所有專案一起生效；執行中的 Pi 要 `/reload`。

## 模型

不設定也能用：所有角色沿用你啟動角色時 Pi 選的模型。要分開指定時，角色分成兩級：

| 級別 | 角色 |
|---|---|
| `strong` | 素子、美里、花花、毛毛、赫蘿 |
| `worker` | 泡泡、莉莉 |

```bash
ppg models --strong PROVIDER/MODEL:high --worker PROVIDER/MODEL   # 這台電腦的所有專案
ppg models --project --worker PROVIDER/MODEL                      # 只有這個專案
ppg models --project --role buttercup=PROVIDER/MODEL              # 只有這個專案的毛毛
ppg models --project --unset worker                               # 取消
```

- 優先順序：專案的角色 → 專案的級別 → 電腦的角色 → 電腦的級別 → Pi 目前的模型。
- 電腦設定在 `~/.config/powerpuff/models.json`（和框架分開，重裝框架不會動到它），專案設定在 `.pi/powerpuff.json`（次數、時間、費用上限也在這裡）。
- 啟動角色時會列出每個角色實際用的模型。泡泡和毛毛相同時會提醒，因為同一個模型容易漏掉同樣的盲點。
- 指定的模型不存在或沒登入會直接報錯，不會偷偷換成別的。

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

| 角色 | 權責 |
|---|---|
| 素子 Motoko | 主要對話入口、方向、計畫審查；不親自實作 |
| 美里 Misato | 跨任務拆分、排程、執行與退件編排 |
| 花花 Blossom | 單一任務的精確契約與驗證標準；能挑戰切分 |
| 泡泡 Bubbles | 契約內實作與自測 |
| 毛毛 Buttercup | 獨立驗證、typed findings，不修補產品 |
| 莉莉 Lily | 使用者選擇的低風險小任務，一人規劃／實作／自測，不能派工 |
| 赫蘿 Holo | 素子按需叫用的商業顧問，無核准權 |

## 在 Pi 使用

需求：Git、Bash、Node >=22.18、Python 3、支援 project trust / extensions 的 Pi。用 `ppg doctor` 檢查，用 `pi --approve` 啟動。

素子入口（`full`）：

```text
/ppg-advisor 討論並實作這個任務（也可以附 OpenSpec change id）
```

`/ppg-advisor` 切換主 session 至素子；她派出美里，後者可再派花花／泡泡／毛毛。每個 child 是獨立 Pi process。工具層只允許固定派遣樹，不能靠自填 requester 冒充角色。

派工前素子會先 grill 你（[templates/common/grill.md](templates/common/grill.md)）：每輪把當下問得出來、且會改變計畫的決定一次問完，每題附她的建議答案；查得到的事實她自己查，不問你。沒有待決定的事就不問。你隨時可以說「夠了」，剩下沒決定的會以 Assumptions 寫進 `brief.md`，而不是留在她腦中。

### 美里直達入口

需求已清楚時可省去素子的前期討論：

```text
/ppg-misato 依這份已確認的需求規劃並執行
```

美里整合花花契約後，仍須經 `powerpuff_submit_plan` 叫出獨立的素子審查；美里不能自行放行。

#### Headless（給 supervisor 用）

```bash
pi -p --approve --ppg-misato --ppg-status .agent/status "依 tasks/foo.md 完成任務"
```

prompt 本身就是任務（`pi -p "/ppg-misato …"` 不行：print mode 在指令 handler 返回後就結束，排進去的 turn 不會跑）。審查與執行的關卡跟互動版相同，差別只有：

- 沒有人能回答問題。缺少只有使用者能決定的事時，美里以 `powerpuff_finish(status="blocked")` 加 requirement finding 結束，不猜。
- 根美里多一個 `powerpuff_finish`，用 receipt 收尾；`--ppg-status` 指定的檔案第一行是 `working|blocked|done`，第二行是目前步驟或卡住的原因。
- 入口失敗（模型不存在、owner lock 被占）時 fail closed：prompt 不會被當成一般 Pi turn 執行。
- 不 commit、不勾 checklist；成果留在工作目錄等人看。

要平行跑多個批次，就各開一個 git worktree，並在裡面跑一次 `ppg init`。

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
/ppg-advisor 根據莉莉留下的問題與證據重新規劃
```

一個專案同時只有一個 Powerpuff entry owner。Root session 持有 `.pi/powerpuff-owner.lock`，防止另一個 Powerpuff session 同時接管。正常 shutdown/reload 會釋放；強制終止留下的 stale lock 必須先檢查 `owner.json` 的 PID 再人工移除。

權限防護只在上述入口命令啟動後生效。`/ppg-stop` 會恢復普通 Pi 工具和你原本的模型；它是退出工作流，不是受限 agent 可用的逃生工具。

## 計畫審查與執行

- `kotodute/plans/<batch>/plan.json`：美里擁有，task id、goal、lane、dependsOn，拓樸排序。
- `tasks/<id>/scope.md`：花花擁有，明確 I/O、驗證、allowed/denied paths、executor/reviewer commands。
- 素子 `powerpuff_inspect_plan` → 閱讀每份契約 → `powerpuff_decide`。
- 大象與金魚：素子聽過整段對話（大象），看不出文件漏寫了什麼。`powerpuff_inspect_plan` 會先派出一個沒看過對話的獨立素子（金魚），只讀 brief／plan／scope 並回報下游得用猜的地方。金魚的結論是證據不是核准：素子仍須自己裁決，但只能用文件回應；答案只存在於對話裡，就代表該補進 `brief.md` 後重審。每次 inspect 多一次 child 呼叫，金魚失敗則無法核准。
- Runtime 綁定 brief／plan／scope 的 SHA-256；變更後必須重審。`review.json` 是稽核紀錄，不是可重播的權限 token。
- `powerpuff_finish` 產生角色 Koto 與結構化結果。只有毛毛的 approved receipt 能完成正式任務；美里不能自報取代它。
- `implementation` 在契約內重試；`contract`、`requirement`、`architecture-security`、`human-only` 必須停止並回到正確 owner。
- 預設同一工作目錄**序列執行**，最大深度 2；尚未提供 worktree 平行模式。獨立 context 不等於檔案隔離。
- 設定包含派遣次數、review cycle、時間、turn、reported-cost 上限。費用是回報後的軟上限，可能超過一個 request；不包含主 session 的互動費用。

Reload/restart/owner switch 後只恢復 planning 身份，**不恢復執行核准**。歷史 Markdown 或舊 Lily state 不能授權。

## 專案裡的檔案

```text
project/
├── AGENTS.md / CLAUDE.md       # 交接規則；建立後就是你的
├── kotodute/                   # 交接與紀錄，commit
│   ├── .gitignore                                # 排除 lily/、archive/、*.koto
│   ├── issues.md / handoff.md                    # records 起
│   ├── human-todo.md / journals/YYYY-MM.md       # light 起
│   ├── lily/                                     # light 起：暫存的 task、state（不進版控）
│   ├── run-log.md                                # full
│   └── plans/<batch>/                            # full：brief、plan、review、tasks/*/scope 與 Koto
└── .pi/powerpuff.json          # light 起：模型與上限，只留在這台電腦
```

`ppg doctor` exit code：`0` 檢查通過、`1` 有問題、`2` 專案檔案正常但 Pi 還沒設定好。

`ppg detach` 會刪除整個 `kotodute/`（含歷史）和 `.pi/powerpuff.json`，執行前自行保存需要的紀錄；`AGENTS.md`、`CLAUDE.md` 保留。

### 從 v0.6 升級

以前每個專案都放一份 `powerpuff/`。電腦裝好新版後，在舊專案跑 `ppg init`：舊的 `.pi` 指標和 skills 會移到 `kotodute/archive/`，紀錄和你改過的模型保留，沒改過的預設模型設定會換成新版。以前用 clean 模式的專案，`kotodute/` 會變成 git 看得到，舊的私有歷史移到 `kotodute/archive/`；commit 前先看過內容，公開 repo 尤其要注意。之後就可以刪掉專案裡的 `powerpuff/`。`ppg attach` 已移除。

## Claude Code 版：尚未完成

角色流程目前只能在 Pi 執行。Claude Code 可以用 `records` 等級的紀錄檔交接，但沒有角色派工、核准與權限防護。設計草稿在 [templates/claude/README.md](templates/claude/README.md)，`ppg init` 不會安裝它。

## 安全與測試

權限攔截不是 OS sandbox。允許執行的測試或 build script 仍能使用執行者的 OS 權限；高風險或無人看管工作請用秘密隔離、獨立容器／user 和唯讀掛載。詳見 [docs/trust-model.md](docs/trust-model.md)。

```bash
npm test
# 離線測試；不呼叫模型 API，也不需要安裝 npm dependencies。
```

測試涵蓋角色派遣、審查摘要/契約變動、Lily 人類核准、秘密與 symlink、取消／程序樹、安裝重入／更新／detach。真實模型端到端測試仍需各 provider 認證、費用與人工驗證；見 [docs/pi-smoke-test.md](docs/pi-smoke-test.md)。

架構：[docs/architecture.md](docs/architecture.md)。原始設計文件保留在 `legacy/`。
