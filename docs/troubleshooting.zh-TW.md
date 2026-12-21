# 疑難排解

[English](troubleshooting.md) | 繁體中文

> 本文件譯自英文版 [troubleshooting.md](troubleshooting.md)，兩者不一致時以英文版為準。

先從這些地方查看：

- **`figloo-mcp doctor`**：在終端機執行（`node apps/mcp/dist/index.js doctor`，使用 release 檔案時是 `node figloo-mcp-<version>.mjs doctor`）。不需要任何 agent 工作階段，它會檢查 Node.js、設定檔與配對 token，以及連接埠由誰持有：沒有人、某個 Figloo 工作階段（附上版本，以及是否有擴充功能連著），無法交接的舊版 Figloo，或其他程式。它不啟動伺服器，也不搶任何人的連接埠。
- **`get_status`**：請 agent 呼叫它。它會回報 bridge、擴充功能的連線，以及每個 Figma 分頁的就緒狀態與原因，並附上說明下一步的 `hint`。每個分頁會列出 `limitations`：Figloo 在這個分頁不能做什麼、受影響的工具，以及使用者能怎麼處理，對照見下表。伺服器拒絕擴充功能的連線時，它會說明原因：該更新哪一邊，或配對 token 不符。
- **工具列圖示與 popup 視窗**：提示文字與 popup 視窗會顯示目前分頁的就緒狀態與 agent 連線，兩者內容相同。Popup 視窗中的「Diagnostics」提供可以貼到 bug report 的報告，不含檔案、頁面或圖層的名稱。
- **選項頁面**：顯示連線狀態、Figloo 正在服務的 agent 工作階段、最近一次在工作階段之間交接的時間，以及最後一次的連線錯誤。
- **Service worker 主控台**：在 `chrome://extensions`（或 `arc://extensions`）的 Figloo 卡片上點「service worker」。
- **伺服器日誌**：伺服器每次被呼叫時，會在 stderr 寫一行，包含數量、UI 操作次數與耗時，但不含圖層名稱；`list_comments` 也不記留言內文、作者與 page 名稱。要查看時，請在沒有 agent 工作階段執行伺服器的情況下，在終端機手動執行，例如 `node apps/mcp/dist/index.js`。

`get_status` 的分頁限制：

| 代碼 | 意思 | 處理方式 |
|---|---|---|
| `UI_MINIMIZED` | Figma 介面縮到最小，圖層面板沒有渲染，所有工具都受影響。 | 按 Cmd+\，或點檔名旁的展開按鈕。 |
| `GUEST` | 沒有登入 Figma，無法選取圖層：讀不到選取、屬性、匯出與快照，截圖只能截整個頁面。 | 在裝了擴充功能的瀏覽器中登入 Figma。 |
| `EDIT_ACCESS` | 編輯權限下 Figma 顯示 Design 面板，Figloo 不讀這個面板：沒有屬性、快照與匯出；圖層與截圖可用。 | Figloo 以檢視權限為目標，這個檔案中沒有辦法處理。 |
| `UI_CHANGED` | 已登入，卻找不到右側欄或屬性面板，可能是 Figma 改了介面。 | 重新載入 Figma 分頁；仍然不行時，附上 popup 的 Diagnostics 回報。 |
| `NO_KEYBOARD_TARGET` | 找不到 Figma 畫布的鍵盤目標，截圖與快照無法縮放。 | 重新載入 Figma 分頁。 |
| `NO_SCREEN_READER_MIRROR` | 沒有開啟「Adapt content for screen readers」：`get_visual_neighbors` 會失敗，截圖以推估裁切，快照量不到大部分圖層的位置，畫面也不會還原。 | 在 Main menu、Preferences、Accessibility settings 中開啟。 |
| `NOT_ENGLISH` | Figma 介面是其他語言，而 Figloo 依英文標籤讀取面板。 | 把 Figma 切換成英文。 |

工具錯誤附有 `retry`：`yes` 表示原樣再呼叫可能成功，或許要等一下；`after_user` 表示使用者照 hint 處理後再試；`no` 表示 agent 要先做別的事，例如重新取得 context。

常見問題：

- Figma 暫時不回應點擊、捲動與按鍵：Figloo 正在這個分頁裡操作，會鎖住頁面直到完成，半秒後會出現一張卡片說明。要取消，請按卡片上的 Stop 或 Esc；Figloo 會還原它改動的東西，工具則回報 `USER_INTERRUPTED`。
- `get_status` 顯示 `DISCONNECTED`：確認擴充功能已載入並完成配對，再查看選項頁面。它會顯示最後一次的連線錯誤，例如 token 被拒絕、連接埠無法連線，或 protocol 版本不符與兩邊的版本。`figloo-mcp doctor` 會說明是否有工作階段持有連接埠，以及是否有擴充功能連著。
- 選項頁面顯示 `unpaired`：token 欄位是空的。請再執行一次 `pair` 指令，貼上印出的值。
- 分頁顯示 `DEGRADED`，並提到「guest session」：這個瀏覽器設定檔沒有登入 Figma，所以無法選取圖層。
- 分頁顯示 `DEGRADED`，並提到「Figma UI is minimized」：介面隱藏時不會渲染圖層面板。請按 Cmd+\，或點檔名旁的展開按鈕。
- 剛安裝擴充功能後，分頁一直是 `LOADING` 或變成 `INCOMPATIBLE`：請重新載入 Figma 分頁，讓 content script 注入頁面。
- `export_asset` 回報 `EXPORT_BLOCKED`：Figma 沒有交出任何檔案，瀏覽器也沒有開始下載。如果瀏覽器擋下了 figma.com 的連續下載，請在網站設定中允許，再試一次。
- `export_asset` 回報 `LAYER_HIDDEN`：這個圖層或它所在的上層在 Figma 中是隱藏的，Figma 不會匯出它，在 Figma 裡直接按 Export 也一樣。
- `export_asset` 回報 `EXPORT_PENDING`：瀏覽器正在等待儲存備援的下載，通常是停在另存新檔的對話框。請確認儲存，或關閉「每次下載前詢問儲存位置」。
- `snapshot_layer` 回傳 `complete: false`：這個圖層超過一次呼叫在三分鐘內讀得完的量。請用同一個 root 再呼叫，直到 `complete` 為 true；在那之前，`query_snapshot` 會回報 `SNAPSHOT_INCOMPLETE`。
- `survey_frames` 回傳 `complete: false`：這一頁的 frame 超過一次呼叫在三分鐘內走訪得完的量。請用同樣的 contextId 與 refs 再呼叫，直到 `complete` 為 true；在那之前，`survey_thumbnails` 會回報 `SURVEY_INCOMPLETE`。
- `survey_thumbnails` 的 `remaining` 還有 frame：這次呼叫的時間用完了，或 `stoppedBy` 寫出了中止的原因，例如使用者按了 Stop。請把這些 frame 再傳一次。執行期間 Figma 的畫面會在 frame 之間移動；每次截圖時遮罩會變成透明，所以不會被截進圖裡。
- 更新到 0.8.0 後，`get_status` 回報 `PROTOCOL_MISMATCH`：bridge 協定改為 0.4.0，擴充功能與 MCP 伺服器都必須是 0.8.0。請重新載入擴充功能，並重新啟動更新前就開著的 agent 工作階段：它們的伺服器仍是 0.3.0，其中一個佔著連線埠時，擴充功能會被拒絕，一分鐘後才再試。
- `list_comments` 回報 `COMMENTS_DISABLED`：讀取留言預設關閉，因為留言是別人寫的文字與姓名，會交給你的 agent 與它的模型服務。要開啟時，在 `~/.figloo/config.json` 加上 `"comments": true`；下一次呼叫就會讀到這個設定，不必重新啟動。
- `list_comments` 回報 `UI_NOT_READY`：訪客沒有 Comments 面板，請登入 Figma；Figloo 也以英文標籤讀這個面板，其他 UI 語言請把 Figma 切成英文。訊息說 Figma 可能改了介面時，請重新整理分頁，仍然不行就附上 popup 的 Diagnostics 回報。
- `list_comments` 之後，在畫布上點一下就開始新增留言：Figma 還停在 Comment 模式，結果中「Figloo 無法還原」的項目會列出工具。按 V 或選 Move 工具即可。
- 更新到 0.9.0 後，`get_status` 回報 `PROTOCOL_MISMATCH`：bridge 協定升到 0.5.0，extension 與 MCP server 都要是 0.9；更新前已啟動的 agent 工作階段要重新啟動。
- `snapshot_layer` 回報 `SUBTREE_TOO_LARGE`：這個圖層中有超過 2,000 個圖層。請改為對訊息中列出的某個子層建立快照。
- 在 Codex 中，`snapshot_layer` 在 60 秒後失敗：請調高 `tool_timeout_sec`，見[在 agent 中註冊 MCP 伺服器](installation.zh-TW.md#2-在-agent-中註冊-mcp-伺服器)。
- 工具或 `get_status` 回報 `BUSY` 並寫出另一個工作階段：Figloo 正在服務那個工作階段，它正在工作，或在 10 秒內用過 Figloo。訊息會寫出大約多久後它會閒置；屆時 `get_status` 或工具就會接手 Figloo。到時再試，或先在那個工作階段完成工作。
- 剛從另一個工作階段接手 Figloo 後，工具回報 `NOT_CONNECTED` 且 `retry: "yes"`：擴充功能正在重新連到這個工作階段，通常幾秒內就會連上；0.9.0 以前的擴充功能可能要等到一分鐘，多半是因為先前佔著連接埠的工作階段跑的是擴充功能拒絕的舊版 Figloo。請再呼叫一次工具或 `get_status`。
- 工作階段不再盯著連接埠：持有 Figloo 的工作階段結束後，連接埠會空著，直到另一個工作階段的工具或 `get_status` 需要 Figma；在那之前，擴充功能會顯示沒有 agent 連線。跑 Figloo 0.9.0 或更早版本的工作階段仍會在幾秒內搶下空著的連接埠；其中跑的 Figloo 比擴充功能舊時，較新工作階段的下一次工具呼叫或 `get_status` 會在它閒置後把 Figloo 接回來。
- `get_status` 或工具說連接埠由執行舊版 Figloo 的工作階段持有：那個工作階段啟動的是 Figloo 0.1.0，無法交接。請重新啟動或關閉那個工作階段。
- 工具說持有 Figloo 的工作階段沒有回應：那個工作階段的伺服器卡住了。請關閉那個工作階段。
- 安裝 plugin 後看不到 Figloo 的工具：plugin 無法下載對應版本的伺服器 bundle。`/plugin` 會列出錯誤；請確認那個版本的 GitHub release 有 `.mcpb` 檔案，而且你的電腦可以存取。
- Agent 看到兩組 Figloo 工具：手動註冊的 Figloo 伺服器和 plugin 的同時在執行。請用 `claude mcp remove figloo -s user` 移除手動的註冊。
