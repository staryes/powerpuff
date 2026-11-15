# Claude Code edition — 待設定

這是獨立於 Pi/GPT/Mistral 的版本。**目前只有設計與設定佔位，不是可執行的多代理系統。**

- Harness 與執行後端：Claude Code。
- 所有角色只能使用 Claude 產品；不指定尚未選定的 model ID／effort。
- 共享角色責任與流程：見 `powerpuff/docs/architecture.md`。
- 素子：方向與計畫審查；美里：粗切與執行編排；花花：可驗證契約；泡泡：實作；毛毛：獨立驗證。
- 莉莉：使用者明確選擇的小任務通道，不能派工或自擴權。

## 在 Claude Code 裡完成

1. 決定各角色的 Claude 模型與 effort。
2. 定義原生 agents、主控入口、兩層派遣與回報。
3. 實作「美里粗切 → 花花契約 → 素子審查 → 美里执行」關卡，核准綁定契約版本。素子派工前的 grill（`templates/common/grill.md`）與審查前的金魚（沒看過對話的獨立 reviewer，見 `docs/architecture.md`）也要在此落實。
4. 實作角色工具／路徑限制、秘密隔離、human-only 操作、莉莉核准。
5. 處理唯一 owner、取消整棵程序樹、重試與成本預算。
6. 在 Claude Code 實測之後才把 status 改成可用。

`powerpuff.pending.json` 是設計紀錄，**不是 Claude Code 原生 settings schema**。
安裝器只放入該紀錄與 `/ppg` 設定入口，不安裝或聲稱新的 enforcement 已生效。
`templates/enforcement/` 與 `templates/commands/claude/` 保留 v0.5 歷史範例，供人工參考；不要直接當作新版角色權限。

若 Pi 與 Claude Code 共存於同一專案，不可同時操作同一工作區；Claude 版 owner lock 尚待實作。
