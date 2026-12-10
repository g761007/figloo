# 讀取 Figma 留言：`list_comments`，以及側邊欄分頁的還原

狀態：已實作（計畫的 M2 與 M3），只有單元測試與整條 MCP 鏈路的測試；尚未在真實 Figma 上確認（M4），預定隨 0.9.0 發布
日期：2026-12-10
依據：[讀取 Figma 留言的計畫](../plans/2026-12-10-list-comments.md)；探查結果見計畫的「探查結果」與[截圖不拍進新版的留言標記](2026-12-10-comment-pins.md)

## 做法

### extension

- `list_comments` 是新的 bridge 操作，在 `apps/extension/src/adapter/comments-ops.ts`，以 `locked()` 執行，期間 Figma 被鎖住。
- 讀取前記下：右側邊欄選中的分頁、工具列中按下的工具（與 `Comment (N unread)` 按鈕在同一個工具列的 `button[aria-pressed]`）、工具列的未讀數 N、mirror 給的畫面位置，以及使用者的選取（有選取時才讀，沒有選取時不花 UI 操作）。
- 以一般化的 `showSidebarTab("Comments")` 切到 Comments 分頁，等 `[aria-label="Comments panel"]` 出現（最多 3 秒），再等列出現（最多 1.5 秒）。
- 每列以 `button[data-card-main-action]` 找到，往上找 class 含 `comments_row_presentation--cardRoot` 的卡片，從卡片的文字依序讀出：`#n · page`、作者、相對時間（也接受「Nov 12」這類日期）、內文、最後一個符合 `N reply|replies` 的文字。內文取 DOM 的全文，不是畫面上截斷的文字；段落與項目清單各自一行，清單項目前加「• 」。未讀看 `aria-label` 有沒有「Unread comment thread」，回覆數以 `aria-label` 結尾的 `N reply|replies` 為準。以 `#n` 去重。
- `aria-label` 不是「Select comment by …」開頭，或卡片中找不到 `#n · page` 與時間的列，計入 `unreadable`；全部列都讀不到時回 `UI_NOT_READY`，說明只支援英文 UI。面板出現但沒有列時回傳 0 個討論串。
- 面板中有可捲動、還有沒顯示的列的元素時，每次捲動畫面高度的 80%，等新列出現（最多 1 秒），直到捲到底、`scope` 內的討論串超過 `limit`，或用完 15 秒或 300 次 UI 操作；後兩種回傳已讀到的部分與 `complete: false`。結束後捲回原位。
- `authors: false` 在 extension 中就把姓名換成「Author 1」「Author 2」，所以姓名不經過 bridge。
- 還原：讀完、出錯或 Stop 之後，都在 `finally` 中先切回原本的分頁，再處理工具：Figma 已自己離開 Comment 模式、原本就是 Comment 模式、或工具列認不出來時不動；否則點原本按下的工具按鈕。使用者在讀取中自己離開了 Comments 分頁時不切回，`restored.tab` 為 false。畫面位置有改變且有 mirror 時才 `putViewBack`；選取數量改變時才 `restoreSelection`。
- 不點開討論串、不點標記、不在搜尋框輸入、不改 Sort/Filter 與 Settings、不按鍵盤快捷鍵。

### 側邊欄分頁的還原

- `showPropertiesTab` 改由 `showSidebarTab("Properties")` 實作，第一次切換時記下使用者原本的分頁。
- `inspect_nodes`、`get_visual_neighbors`、`snapshot_layer` 的讀取、`survey_frames` 包在 `restoringSidebarTab` 中，操作結束時（包括出錯與 Stop）切回一次；同一個操作內多次要求 Properties 只切換一次。
- 匯出分兩步，切回放在 `finishExport` 的結尾（含 30 秒後自動結束的情況），`prepareExport` 失敗時也切回。前一次沒結束的匯出改為在切到 Properties 之前先結束，免得它把剛切好的分頁切回去。

### 協定與 MCP

- `PROTOCOL_VERSION` 從 0.4.0 升到 0.5.0；0.8 的 extension 連到 0.9 的 server 時，server 回 `PROTOCOL_MISMATCH`：「extension 0.8.2 speaks protocol 0.4.0, server 0.9.0 speaks 0.5.0; update the extension」。
- MCP 工具在 `apps/mcp/src/comment-tools.ts`：參數 `tabId`、`scope`（預設 page）、`limit`（預設 50，最多 200）、`authors`（預設 true）。回傳的文字是精簡的清單，最後一行固定是「Not read: replies, resolved threads, and which frame or layer a comment is on.」；`structuredContent` 附上 `threads`、`complete`、`truncated`、`unreadable`、`resolvedIncluded`、`restored`。
- 單一討論串超過 4,000 字時截斷並註明；文字與 `structuredContent` 都不超過 32 KB，放不下的討論串從尾端拿掉，並寫明拿掉幾則。
- server log 只有一行計數：`list_comments tab=… scope=… threads=… unread=… complete=… unreadable=… uiOps=… ms=…`。不存檔、不快取。
- `get_status` 的 `GUEST` 與 `NOT_ENGLISH` 限制列出 `list_comments`。

### 結構傾印

- `tests/canary/comments-structure.js` 預設不再輸出整個面板的樹（2026-12-10 時 17 列約 157 kB，DevTools 複製不了），改為輸出前兩張卡片的完整結構，以及面板到第一張卡片之間的元素；要整棵樹時先執行 `figlooDumpPanel = true`。

## 驗證

| 項目 | 結果 |
|---|---|
| 單元測試，手寫的 fixture（`tests/fixtures/figma-comments-panel.html`） | 通過：編號、page、作者、時間、全文（段落、項目清單、畫面上被截斷的長內文）、回覆數 0／1 reply／N replies、未讀與已讀；`scope: "page"` 的過濾；`limit`；`authors: false`；一列認不得；全部認不得時 `UI_NOT_READY`；空面板；沒有 Comments 分頁時訪客與非訪客的訊息不同 |
| fixture 的詞彙表檢查 | 通過：每個文字節點與 `aria-label`、`placeholder` 都只由佔位詞彙與 Figma 的固定英文組成，沒有網址與 10 位數的 ID |
| 還原 | 通過：切回原本的分頁、點回原本的工具；Figma 自己回到 Move 時不點；原本就在 Comments 時不切換；Stop 之後也還原並回 `USER_INTERRUPTED`；使用者離開 Comments 分頁時不切回 |
| 虛擬化（假的捲動容器） | 通過：捲到底、去重、捲回原位；超過 `limit` 或用完 300 次 UI 操作時 `complete: false` |
| Properties 分頁的還原 | 通過：`inspect_nodes` 失敗與 Stop 之後回到 Comments；多次要求只切換一次；原本就在 Properties 時不切換 |
| MCP 整條鏈路（`startBridge` 與假的 extension） | 通過：正常、空面板、部分認不得、`complete: false`、`UI_NOT_READY`、`USER_INTERRUPTED`、`limit` 超過 200 時不送出；200 則長留言不超過 32 KB 並寫明截掉幾則；log 不含作者、內文與 page 名稱；`FIGLOO_CONFIG_DIR` 中沒有寫入任何檔案 |
| 協定 | 通過：0.4.0 的 extension 遇到 0.5.0 的 server 時回 `PROTOCOL_MISMATCH` 並說要更新 extension |
| 真實 Figma | 尚未執行，見 M4 |

## 沒有驗證

- 全部行為都還沒有在真實 Figma 上執行過。fixture 依 2026-12-10 的無障礙樹與 DOM 筆記手寫，完整的結構傾印沒有匯出，所以卡片與文字之間的包裝元素、class 的雜湊後綴、文字節點的切分方式都是推測。
- 以合成的 click 切換 Comments 分頁、點工具列的工具按鈕是否有效；Properties 分頁的切換一直是這樣做的，Comments 分頁與工具按鈕沒有試過。
- 切回原本的分頁時 Figma 是否自動回到 Move；兩種情況都有單元測試。
- 工具列的結構：以「與 `Comment (N unread)` 按鈕同一個 `role="toolbar"`（找不到時是同一個父元素）中的 `button[aria-pressed]`」找工具，真實的工具列沒有確認過；工具列中沒有未讀數時，按鈕的標籤可能只是「Comment」。
- 切到 Comments 分頁會不會清掉選取。
- 面板的捲動與虛擬化、捲動會不會把討論串標為已讀。
- 已解決的討論串是否出現在面板的預設清單，所以 `resolvedIncluded` 一律是 `"unknown"`，文字寫明無法確認。
- 空面板時 Figma 實際顯示什麼；目前以「面板出現但沒有列」判斷。
- 較舊的留言是否以日期（例如「Nov 12」）而非相對時間顯示。
- 編輯權限、訪客、其他 UI 語言下的 Comments 分頁。
