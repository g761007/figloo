# 讀取 Figma 留言：`list_comments`，以及側邊欄分頁的還原

狀態：已實作（計畫的 M2 與 M3），有單元測試與整條 MCP 鏈路的測試；2026-12-10 在真實 Figma 上做了 M4 的部分檢查，有不相符的項目（見「M4：在真實 Figma 上的檢查」），已依「M4 之後的修正」修改；修正後在真實 Figma 上重測，分頁、工具、底部文字與未讀數通過，Comment 模式下的畫面還原仍不相符（見「M4 修正後的重測」）；預定隨 0.9.0 發布
日期：2026-12-10
依據：[讀取 Figma 留言的計畫](../plans/2026-12-10-list-comments.md)；探查結果見計畫的「探查結果」與[截圖不拍進新版的留言標記](2026-12-10-comment-pins.md)

## 做法

### extension

- `list_comments` 是新的 bridge 操作，在 `apps/extension/src/adapter/comments-ops.ts`，以 `locked()` 執行，期間 Figma 被鎖住。
- 讀取前記下：右側邊欄選中的分頁、工具列中按下的工具（與 `Comment (N unread)` 按鈕在同一個工具列的 `button[aria-pressed]`）、工具列的未讀數 N、mirror 給的畫面位置，以及使用者的選取（有選取時才讀，沒有選取時不花 UI 操作）。
- 以一般化的 `showSidebarTab("Comments")` 切到 Comments 分頁，等分頁標為選中或 `[aria-label="Comments panel"]` 出現，再等面板（最多 3 秒）與列（最多 1.5 秒）。
- 每列以 `button[data-card-main-action]` 找到，往上找 class 含 `comments_row_presentation--cardRoot` 的卡片，從卡片的文字依序讀出：`#n · page`、作者、相對時間（也接受「Nov 12」這類日期）、內文。卡片底部的「N replies · N images」不算內文：先以 class（`--footer--`、`--replies--`、`--attachments--` 這類）認出底部的元素，認不出時才以英文字樣從卡片最後往前去掉，同一個區塊中最後幾行是這些字樣時也去掉（M4 之後的修正）。內文取 DOM 的全文，不是畫面上截斷的文字；段落與項目清單各自一行，清單項目前加「• 」。未讀看 `aria-label` 有沒有「Unread comment thread」，回覆數以 `aria-label` 結尾的 `N reply|replies` 為準。以 `#n` 去重。
- `aria-label` 不是「Select comment by …」開頭，或卡片中找不到 `#n · page` 與時間的列，計入 `unreadable`；全部列都讀不到時回 `UI_NOT_READY`，說明只支援英文 UI。面板出現但沒有列時回傳 0 個討論串。
- 面板中有可捲動、還有沒顯示的列的元素時，每次捲動畫面高度的 80%，等新列出現（最多 1 秒），直到捲到底、`scope` 內的討論串超過 `limit`，或用完 15 秒或 300 次 UI 操作；後兩種回傳已讀到的部分與 `complete: false`。結束後捲回原位。
- `authors: false` 在 extension 中就把姓名換成「Author 1」「Author 2」，所以姓名不經過 bridge。
- 還原：讀完、出錯或 Stop 之後，都在 `finally` 中先點回原本的工具，再看分頁：Figma 跟著換回原本的分頁就不點，否則點原本的分頁。`restored.tab` 與 `restored.tool` 以最後側邊欄選中的分頁與工具列按下的工具判斷，不以點了什麼判斷（M4 之後的修正）。畫面位置有改變且有 mirror 時才 `putViewBack`；選取數量改變時才 `restoreSelection`。
- 不點開討論串、不點標記、不在搜尋框輸入、不改 Sort/Filter 與 Settings、不按鍵盤快捷鍵。

### 側邊欄分頁與工具的還原

M4 之後改寫（`apps/extension/src/adapter/ui-state.ts`）：

- 一次工具呼叫是一個範圍，開始時記下側邊欄選中的分頁與工具列按下的工具，結束時（包括出錯與 Stop）先點回工具、再點回分頁，最後以畫面上的狀態判斷是否還原。範圍可以巢狀，只有最外層結束時還原。
- 由 service worker 分多步完成的工具（`capture`、`snapshot_layer`、`survey_thumbnails`、`export_asset`）以 service worker 的鎖為範圍：鎖開始時記下，鎖解除時還原，所以中間的步驟不會來回切換。單步的工具（`inspect_nodes`、`get_visual_neighbors`、`survey_frames`）以操作本身為範圍。鎖沒有解除、租期已過的範圍，下一次開始時捨棄。
- 會選取圖層或移動畫面的步驟（截圖的準備、快照的讀取、`inspect_nodes`、`get_visual_neighbors`、`survey_frames`、匯出的準備），在 Comment 模式下開始時先點 Move 離開 Comment 模式，結束時再點回 Comment 工具與 Comments 分頁。

### 協定與 MCP

- `PROTOCOL_VERSION` 從 0.4.0 升到 0.5.0；0.8 的 extension 連到 0.9 的 server 時，server 回 `PROTOCOL_MISMATCH`：「extension 0.8.2 speaks protocol 0.4.0, server 0.9.0 speaks 0.5.0; update the extension」。
- MCP 工具在 `apps/mcp/src/comment-tools.ts`：參數 `tabId`、`scope`（預設 page）、`limit`（預設 50，最多 200）、`authors`（預設 false，見下方「預設關閉與作者姓名」）。回傳的文字是精簡的清單，最後一行固定是「Not read: replies, resolved threads, and which frame or layer a comment is on.」；`structuredContent` 附上 `threads`、`complete`、`truncated`、`unreadable`、`resolvedIncluded`、`restored`。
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
| 真實 Figma | 部分通過，見下方「M4：在真實 Figma 上的檢查」；`restored.tab` 從 Properties 開始時一律回 false，`snapshot_layer` 不切回 Comments |

## M4：在真實 Figma 上的檢查

2026-12-10，擁有者既有的檔案（view 權限、英文 UI、已登入），Dia，extension 0.8.2 名稱下的 0.9 建置，`PROTOCOL_VERSION` 0.5.0。只記計數、時間、布林值與「相符／不相符」。工具列的 N 以無障礙樹的 `Comment (N unread)` 讀取，按下的工具以截圖中工具列按鈕的底色判斷。

| # | 檢查 | 結果 |
|---|---|---|
| 1 | `get_status` | 通過：protocolVersion 0.5.0、extension 已連線、分頁 READY、`limitations` 空。單獨呼叫 `get_status` 不會從閒置的 0.8 server 接手 bridge，要呼叫一個需要 Figma 的工具才接手；接手後 extension 約 60 秒才重新連上 |
| 2 | 從 Properties 與 Move 開始，`list_comments` | 部分通過：16 則、未讀 10、`complete: true`、`unreadable` 0、`uiOps` 3、`elapsedMs` 5614；`restored` 為 tab false、tool／view／selection true（預期 tab true，不相符）。結束時側邊欄在 Properties、工具是 Move，N 前後都是 13。與面板比對：編號順序、未讀與回覆數相符；有一則的內文多了卡片底部的回覆數與圖片數兩行（「N replies · N images」），不相符。Figma 自己回到 Move 還是 Figloo 點了 Move 看不出來：鎖定期間無障礙樹讀不到側邊欄與工具列 |
| 3 | `scope: "file"` | 部分通過：18 則（≥ 第 2 項的 16 則）、3 個 page 有留言、`complete: true`、`uiOps` 3、`elapsedMs` 5618。未讀 10，與工具列 N 13 不相符；面板的回覆合計 3 則，都在未讀的討論串上，N 很可能也算未讀的回覆，沒有確認。N 前後不變。page 過濾已確認：page 範圍少了其他 page 的 2 則 |
| 4 | `authors: false` | 通過（有限）：作者都是「Author 1」，結果中沒有姓名；這些討論串只有一位作者，所以多位作者的編號沒有驗證 |
| 5 | 自己開著 Comments 分頁（Comment 模式）時 `list_comments` | 通過：與第 2 項同樣 16 則、`restored` 全為 true、`uiOps` 3、`elapsedMs` 2035；之後仍在 Comments 分頁、Comment 工具按下，N 13 |
| 6 | 開著 Comments 時 `inspect_nodes` | 通過：之後回到 Comments 分頁（`uiOps` 2、`elapsedMs` 363）；工具仍是 Comment（發現：工具沒有被換掉） |
| 6 | 開著 Comments 時 `snapshot_layer` | 不相符：69 層、`elapsedMs` 10347，結束時在 Properties 分頁、工具是 Move，沒有切回 Comments；`viewRestored` false，縮放從 5% 變成 89%，沒有還原 |
| 7a | 讀取中按 Esc | 沒有執行成功：兩次以 `orca computer` 在背景送出 Esc，第一次在呼叫結束後才送到（該次 `limit: 1`：1 則、`complete: false`、`truncated: true`、`uiOps` 0、`elapsedMs` 3557、`restored.tab` false），第二次在約 2.5 秒時送出，5576 ms 的呼叫照常完成，背景的合成按鍵可能沒有送到頁面 |
| 7b | 登出的視窗 | 未執行（未經同意） |
| 8 | 結構傾印與 fixture 比對 | 未執行：需要在 DevTools 中分段輸入，背景操作無法乾淨地完成 |

所有呼叫後工具列的 N 都是 13，沒有討論串被標為已讀。

### M4 發現

- 從 Properties 開始的 4 次 `list_comments` 都回 `restored.tab: false`，但結束時都在 Properties。`showSidebarTab` 回傳的 `back()` 在 Comments 分頁已不是選中狀態時回 false，所以切回前 Comments 已經不是 `aria-selected="true"`，是 Figma 自己切走、還是 Comments 分頁的 `aria-selected` 不在 `role="tab"` 元素上，需要 DOM 才能判斷（第 8 項）。
- 內文讀取把卡片底部「N replies · N images」的文字也算進內文（有回覆且有圖片的那則）。
- 工具列的 N 不等於未讀討論串數，很可能也算未讀的回覆；計畫中「未讀數等於 N」的預期要改。
- `snapshot_layer` 在 Comment 模式下開始時，不切回 Comments，也沒有還原畫面位置與縮放；`inspect_nodes` 則會切回。
- 面板的無障礙樹一次顯示 17 列，file 範圍讀到 18 則，最後一則是最舊的；捲動是否確實發生、是否把討論串標為已讀（N 未變）沒有其他證據。

### M4 之後仍未驗證

- Figma 自己回到 Move，或 Figloo 點 Move 的哪一條路徑在真實 Figma 上發生。
- Stop 與 Esc 的中斷與還原、登出的視窗、結構傾印與 fixture 的差異。
- 已解決的討論串、空面板、較舊留言的日期格式、多位作者、編輯權限、其他 UI 語言。

## M4 之後的修正，2026-12-10

依擁有者的指示修正 M4 的 1、2、4 項，3 改為「工具列也算回覆」。以下都只有單元測試，還沒有在真實 Figma 上重新確認。

1. `restored.tab` 從 Properties 開始時一律回 false：原本的 `back()` 在 Comments 分頁不是選中狀態時就不切回、回 false。M4 的耗時（從 Properties 開始約 5.6 秒，從 Comments 開始約 2.0 秒）也符合切到 Comments 後等它標為選中、等滿 1.5 秒的情形，所以 Comments 分頁很可能在面板出現後仍沒有標為選中，沒有以 DOM 確認。改為：切到 Comments 時面板出現就算切好；還原時不看 Comments 是否選中，直接點回原本的工具與分頁，`restored` 以最後的狀態判斷。單元測試涵蓋 Comments 不標選中時仍回 true，以及點原本的分頁沒有反應時回 false。
2. 內文多了「N replies · N images」：原本只去掉最後一個符合 `N reply|replies` 的文字，圖片數在最後時兩行都留下。改為先以 class 認出底部，再以字樣從尾端去掉（見上方「做法」）。fixture 加上兩張卡片：底部有 class 的「2 replies · 2 images」，以及沒有 class、分成兩個區塊的「1 reply」「3 images」，後者是 M4 那則的形狀。真實的底部 class 不知道，`--footer--` 這類名稱是推測，真實 Figma 上可能走字樣的路徑。
3. 工具列的 N 也算未讀的回覆：`list_comments` 的未讀數是討論串數，可能小於 N。工具說明寫明這一點；計畫與登入版 canary 的預期改為「未讀討論串數不超過 N，讀取前後 N 不變」。
4. `snapshot_layer` 在 Comment 模式下開始時停在 Properties 與 Move，畫面沒有還原：
   - 分頁與工具：截圖準備時按的 Esc 會讓 Figma 離開 Comment 模式、換到 Move 與 Properties 分頁，之後 `showPropertiesTab` 看到已在 Properties，記下的「原本的分頁」就是 Properties，所以沒有切回。`inspect_nodes` 不按 Esc，所以切得回去。改為上面的範圍：記下的是工具呼叫開始時的 Comments 與 Comment，結束時點回。
   - 畫面：沒有確定原因。`viewRestored` 為 false 時，最可能的是截圖準備開始時讀不到使用者的畫面（`userView` 回 null：mirror 沒有放出圖層，或 1.5 秒內沒有跟上縮放），沒有畫面就無法還原；Comment 模式下 mirror 是否放出圖層沒有確認。改為在讀畫面之前先離開 Comment 模式，如果原因是 Comment 模式，這就修好了；如果不是，`viewRestored` 仍會是 false，照舊明白回報，不假裝已還原。要在真實 Figma 上重測才知道。

## M4 修正後的重測，2026-12-10

同一個檔案與環境（view 權限、英文 UI、已登入、Dia），分支 5d83d3a 的建置，`PROTOCOL_VERSION` 0.5.0。bridge 由另一個閒置的 Figloo server（0.8.1）持有，第一次呼叫需要 Figma 的工具時接手，extension 約 30 秒後重新連上。分頁、縮放與工具以 `orca computer` 讀無障礙樹與截圖判斷，起始狀態以點側邊欄分頁與 Figma 的縮放選單設定；縮放選單的數值欄沒有輸入。所有呼叫前後工具列的 N 都是 13。登入版 canary 未執行（由擁有者另行決定）。

| # | 檢查 | 結果 |
|---|---|---|
| 1 | 從 Properties 與 Move 開始，`list_comments` | 通過：16 則、未讀 10、`complete: true`、`unreadable` 0、`uiOps` 3、`restored` 全為 true；結束時在 Properties、工具是 Move、縮放不變。`elapsedMs` 4499，比 M4 的 5614 少，但沒有接近從 Comments 開始時的約 2 秒（預期不相符） |
| 1 | 同上，`scope: "file"` | 通過：18 則、未讀 10、`complete: true`、`restored` 全為 true、`elapsedMs` 4459；結束狀態同上 |
| 2 | 與面板比對 | 部分通過：M4 那則有回覆與圖片的討論串，內文不再含底部兩行，回覆數相符（面板的底部是「N replies」「·」「N images」三個文字節點）。面板的無障礙樹顯示 18 則中的 17 則；17 則的編號、順序、未讀與回覆數都相符。內文：14 則相符；1 則是編號清單，面板的項目符號是「1.」「2.」，結果是「• 」，不相符；2 則只差空白（一則在內文與連結之間少一個空格，一則在兩句之間少一個空格，面板的無障礙文字是否在換行處補空格沒有確認）。未顯示的 1 則沒有比對 |
| 3 | `scope: "file"` 的未讀數 | 通過：未讀討論串 10 ≤ N 13，讀取前後 N 都是 13 |
| 4 | 從 Comments 與 Comment 開始，`snapshot_layer`（`refresh: true`） | 分頁與工具通過：結束時在 Comments、Comment 工具按下。畫面不相符：起始以縮放選單設為 200%，`viewRestored` false，結束時 89%（第一次呼叫沒有加 `refresh`，回傳的是快取，沒有讀 Figma，不計） |
| 4 | 從 Comments 與 Comment 開始，`capture` | 分頁與工具通過；畫面不相符：起始 89%，`viewRestored` false，結束時 67%（擷取時的縮放）。這次起始畫面上有圖層，所以 200% 時畫面是空白區域不是唯一原因 |
| 4 | 從 Comments 與 Comment 開始，`inspect_nodes` | 通過：結束時在 Comments、Comment 工具按下，`uiOps` 4，縮放不變 |
| 4 | 從 Comments 與 Comment 開始，`export_asset`（SVG，不存檔） | 通過：結束時在 Comments、Comment 工具按下，縮放不變 |
| 4 | `survey_thumbnails` | 未執行（選擇性；需要先 survey 整頁） |
| 5 | 從 Properties 與 Move 開始，`snapshot_layer`、`capture`、`inspect_nodes` | 通過：起始 67%，三次都沒有多出分頁或工具的變化；`snapshot_layer` 與 `capture` 的 `viewRestored` 都是 true，縮放回到 67%，截圖中畫面位置相同 |

### 重測後仍未解決

- Comment 模式下開始時畫面不還原：分頁與工具已還原，但 `snapshot_layer` 與 `capture` 的 `viewRestored` 仍是 false，從 Properties 與 Move 開始時則是 true。所以和 Comment 模式有關，在讀畫面之前先點 Move 沒有解決；可能是點 Move 之後 mirror 還沒有跟上，或讀畫面的時間點在點 Move 之前，需要看 mirror 的狀態才知道。
- 編號清單的項目符號讀成「• 」。
- 從 Properties 開始時 `list_comments` 約 4.5 秒，比從 Comments 開始時慢約 2.5 秒，原因沒有確認。
- 面板中未顯示的那則、`survey_thumbnails`、Stop 與 Esc、登出的視窗、結構傾印，仍未驗證。

## 沒有驗證

- 以下是 M4 之前的清單；M4 確認了哪些，見「M4：在真實 Figma 上的檢查」。fixture 依 2026-12-10 的無障礙樹與 DOM 筆記手寫，完整的結構傾印沒有匯出，所以卡片與文字之間的包裝元素、class 的雜湊後綴、文字節點的切分方式都是推測。
- 以合成的 click 切換 Comments 分頁、點工具列的工具按鈕是否有效；Properties 分頁的切換一直是這樣做的，Comments 分頁與工具按鈕沒有試過。
- 切回原本的分頁時 Figma 是否自動回到 Move；兩種情況都有單元測試。
- 工具列的結構：以「與 `Comment (N unread)` 按鈕同一個 `role="toolbar"`（找不到時是同一個父元素）中的 `button[aria-pressed]`」找工具，真實的工具列沒有確認過；工具列中沒有未讀數時，按鈕的標籤可能只是「Comment」。
- 切到 Comments 分頁會不會清掉選取。
- 面板的捲動與虛擬化、捲動會不會把討論串標為已讀。
- 已解決的討論串是否出現在面板的預設清單，所以 `resolvedIncluded` 一律是 `"unknown"`，文字寫明無法確認。
- 空面板時 Figma 實際顯示什麼；目前以「面板出現但沒有列」判斷。
- 較舊的留言是否以日期（例如「Nov 12」）而非相對時間顯示。
- 編輯權限、訪客、其他 UI 語言下的 Comments 分頁。

## Comment 模式下畫面沒有還原：原因分析，2026-12-10

只由程式碼分析，沒有在真實 Figma 上確認。

### 畫面怎麼記下、怎麼還原

- 記下：`capture`、`snapshot_layer` 與 `survey_thumbnails` 的截圖準備（`prepareCapture`）先讀使用者的選取，接著 `userView` 讀畫面。`canvasView()` 只認 mirror（`#hidden-input-activedescendant[role="main"]`）中「第一個子元素帶 `data-nodeid`」的方框；沒有這種方框時是 null，`userView` 直接回 null。有方框時，等 mirror 的縮放與縮放標籤一致，最多 1.5 秒，等不到也回 null。之後才選取目標、按 Shift+2 縮放、按 Esc。
- T19-c 的順序：service worker 的鎖開始時記下分頁與工具，截圖準備一開始點 Move 離開 Comment 模式，然後才讀選取與畫面。所以畫面是在點 Move 之後立刻讀的。
- 還原：`capture` 在 `finishCapture` 先還原選取（使用者沒有選取時按 Esc 清掉選取），再 `putViewBack`；`snapshot_layer` 在讀完之後同樣先還原選取再還原畫面。`putViewBack` 在沒有記下畫面時直接回 false；`restoreView` 開始時讀不到現在的畫面（`canvasView()` 為 null）也回 false。這時工具是 Move，Comment 模式要等鎖解除時才點回。
- 和 0.8.2 比較：`view.ts`、`capture-ops.ts`、`snapshot-ops.ts`、`dom-source.ts`、`delivery.ts` 與 `putViewBack` 從 v0.8.2 到 5d83d3a 都沒有改。M4 那次（T19-a 的建置，畫面的路徑與 0.8.2 相同）從 Comment 模式開始的 `snapshot_layer` 已經沒有還原畫面（5% 變 89%）。所以 0.8.2 很可能有同樣的問題，只是沒有在 0.8.2 本身測過；0.8.2 另外還會留在 Move 與 Properties。

### 可能的原因，依可能性排列

1. **沒有選取時，mirror 不放任何圖層。** mirror 只放選取的圖層與它的鄰居（`get_visual_neighbors` 的實測），所以使用者沒有選取時，`canvasView()` 開始時就讀不到畫面；還原時，`restoreSelection` 清掉選取後，現在的畫面也讀不到。Comment 模式下使用者通常沒有選取（進入 Comment 模式可能會清掉選取，沒有確認）。以前的畫面還原驗證與登入版 canary 都有選取。如果是這個原因，問題和 Comment 模式本身無關，從 Move 開始、沒有選取時也會發生。
2. **Comment 模式讓 mirror 清空或停住，點 Move 之後沒有立刻恢復。** 點 Move 之後立刻讀畫面；mirror 平常在畫面停止變動約 0.5 秒後更新，換工具會不會讓它更新不知道。
3. **mirror 過時：在 Comment 模式下改的縮放沒有反映到 mirror。** 重測時 200% 是在 Comment 模式下用縮放選單設的，縮放標籤與 mirror 不一致會讓 `userView` 等 1.5 秒後回 null。但 `capture` 那次的起始 89% 是上一次呼叫在 Move 模式下留下的，所以這不會是唯一的原因。
4. **有記下畫面，但還原沒有到達。** 還原時已經是 Move，wheel 事件在 Comment 模式下被吃掉的可能性低；結果會是「停在某個縮放」而不是讀不到畫面。
5. **點 Move 後側邊欄從 Comments 換成 Properties，畫布寬度改變。** 這會讓記下的畫面略有偏差，但結果應該是 `viewRestored` true 而位置稍偏，不是 false，可能性最低。

### 診斷：`viewNote`

`capture` 與 `snapshot_layer` 在 `viewRestored` 為 false 時多回一個 `viewNote`，說明當時頁面的狀態，不含名稱：

- `at the start, the screen reader mirror places no layer: N boxes, M layers (zoom label …, tool …, K selected)`：開始時讀不到畫面，mirror 沒有放圖層。原因 1 或 2。
- `at the start, the screen reader mirror shows zoom …, origin … (zoom label …, …)`：mirror 有畫面，但與縮放標籤對不上。原因 3。
- `when putting it back, the screen reader mirror places no layer: …`：開始時有畫面，還原時讀不到。原因 1 在還原這一側。
- `the view stayed at zoom …, origin …, short of zoom …, origin …`：還原沒有到達。原因 4。
- `there is no screen reader mirror`：設定沒有開。

### 要在真實 Figma 上確認的事

1. 從 Comments 與 Comment 開始呼叫 `capture`，看 `viewNote`。
2. 從 Properties 與 Move 開始、先在畫布空白處點一下清掉選取，再呼叫 `capture`。`viewRestored` false 且 `viewNote` 是「places no layer … 0 selected」就是原因 1；true 就排除原因 1。
3. 從 Properties 與 Move 開始、選取一個圖層，再切到 Comment 模式（點工具列的 Comment），確認仍有選取後呼叫 `capture`。true 就表示有選取時 Comment 模式不影響；false 而 note 是「places no layer」就是原因 2。
4. 以 `orca computer` 讀無障礙樹中 role 為 main 的 mirror：分別在「Move 有選取」「Move 沒有選取」「Comment 模式」三種狀態下，記下它有沒有子項目、有幾個。這不需要呼叫 Figloo。

原因 1 確認時的修正方向：在選取目標之後、縮放之前讀畫面（選取不移動畫面），並在還原空的選取之前、目標還被選取時先還原畫面。整頁截圖沒有目標，需要另外處理。

## 預設關閉與作者姓名，2026-12-10

擁有者在 Figma 條款風險的審閱之後（Figma 的 AUP 2026-12-07 生效；不是法律意見）改變了兩個決定，取代計畫的決定 1：

- `list_comments` 預設關閉。使用者在 `~/.figloo/config.json` 加上 `"comments": true` 才會開啟；server 每次呼叫都重新讀這個設定，不必重新啟動。關閉時回 `COMMENTS_DISABLED`，訊息與提示說明為什麼預設關閉（留言是別人寫的文字與姓名）與怎麼開啟，不會送出任何請求到 Figma。選 server 的設定檔而不是 extension 的選項頁，是因為 `snapshotTtlHours` 已經在那裡，不需要新的介面，而且只有使用者自己能改。
- `authors` 預設為 false，回傳「Author 1」「Author 2」；只有呼叫時明確傳 `authors: true` 才回傳姓名。
- 登入版 canary 在自己的臨時設定中開啟這個設定。
- 讀取時的遮罩標題改為「Figloo automation is reading this page for your coding agent」，並說明是使用者要 agent 做的。

這些都只有單元測試，尚未在真實 Figma 上確認遮罩的文字。

## 真實 Figma 上的探查：畫面還原、遮罩標題與預設關閉，2026-12-11

同一個檔案與環境（view 權限、英文 UI、已登入、Dia），分支 f100bac 的建置（含 `viewNote`、`list_comments` 預設關閉與新的遮罩標題），`PROTOCOL_VERSION` 0.5.0。bridge 原由另一個閒置的 0.8.1 server 持有，第一次呼叫需要 Figma 的工具時接手，extension 約 14 秒後重新連上。起始狀態以 `orca computer` 點側邊欄分頁、工具列的 Move 與 Comment、Figma 的縮放選單（選單只有 50%、100%、200%，沒有輸入數值）設定；選取只在 Move 模式下點圖層列或空白畫布。所有步驟前後工具列的 N 都是 13。只記計數、布林值、縮放與 `viewNote`。

### A. Comment 模式下畫面不還原的探查

| # | 起始狀態 | 結果 |
|---|---|---|
| P4 | Move、有 1 個選取、5% | mirror（`role="main"`）存在：1 個子項目、25 個後代、3 個 frame 方框 |
| P4 | 接著點 Comment 工具（分頁跟著換到 Comments） | 選取保留（焦點標籤仍是「1 item selected」、截圖中仍框著該 frame）；mirror 元素整個不在無障礙樹中，不是「有 mirror 但沒有方框」 |
| P3 | Comments、Comment、有 1 個選取、5%，`capture` | `viewRestored` false；`viewNote`：「at the start, there is no screen reader mirror (zoom label 5%, tool Comment, 1 selected)」；縮放 5% → 89%；選取保留（`userSelectionRestored` true，之後仍是 1 個選取）；之後在 Comments、Comment |
| P4 | 點 Move（分頁跟著換到 Properties），有 1 個選取、89% | mirror 立刻回來：1 個子項目、7 個後代、1 個 frame 方框 |
| P4 | Move、點空白畫布清掉選取、89% | mirror 存在：1 個子項目、10 個後代、1 個 frame 方框（焦點標籤「Figma Design」，沒有選取） |
| P2 | Properties、Move、沒有選取、200%，`capture` | `viewRestored` true，沒有 `viewNote`；之後 200%、沒有選取、Properties |
| P4 | 接著點 Comment 工具，沒有選取、200% | mirror 元素不在無障礙樹中 |
| P1 | Comments、Comment、沒有選取、200%，`capture` | `viewRestored` false；`viewNote`：「at the start, there is no screen reader mirror (zoom label 200%, tool Comment, 0 selected)」；縮放 200% → 89%；之後仍沒有選取、在 Comments |
| P5 | Comments、Comment、沒有選取、200%（在 Comment 模式下以縮放選單設定），`snapshot_layer` `refresh: true` | 205 層、`complete: true`、`elapsedMs` 28439；`viewRestored` false；`viewNote` 與 P1 相同：「at the start, there is no screen reader mirror (zoom label 200%, tool Comment, 0 selected)」；縮放 200% → 89% |
| P4 | P5 之後點 Move | mirror 回來（1 個子項目、5 個後代）；這次分頁沒有跟著換，仍是 Comments |

結論：

- **原因 1（沒有選取時 mirror 不放圖層）排除**：P2 沒有選取仍 `viewRestored` true，Move 模式下沒有選取時 mirror 也有 frame 方框。
- **原因 2 成立，形式比原本的描述更強**：Comment 模式下 Figma 把 mirror 元素本身拿掉（note 是「there is no screen reader mirror」，不是「places no layer」），有沒有選取都一樣；手動點 Move 後 mirror 在下一次讀樹（約 1 秒內）就回來。
- 三次的 note 都寫著讀畫面時工具仍是 Comment。依 `capture-ops.ts` 的順序，`keepingUi(…, true)` 先呼叫 `leaveCommentMode` 點 Move，等 `aria-pressed` 最多 1.5 秒，才 `userView`；所以 Figloo 合成的 Move 點擊在真實 Figma 上很可能沒有生效（或 1.5 秒內沒有標為按下），讀畫面時仍在 Comment 模式、沒有 mirror。這是由 note 與程式碼推得，沒有以 DOM 直接確認點擊是否送到。
- 原因 3（縮放標籤與 mirror 不一致）、原因 4（還原沒有到達）沒有證據：note 都是開始時就沒有 mirror。原因 5 不適用（結果是 false，不是位置稍偏）。
- 依擁有者的指示，這次只記錄原因，沒有修改程式碼；修正（例如讓離開 Comment 模式的點擊確實生效、等 mirror 出現後再讀畫面）另行決定。

### B. 遮罩標題

`list_comments` 讀取期間，以無障礙樹讀到 `<figloo-reading-overlay>` 的容器與標題都是「Figloo automation is reading this page for your coding agent」：相符。焦點在遮罩的 Stop 按鈕上。

### C. `list_comments` 預設關閉

| 步驟 | 結果 |
|---|---|
| 1. 關閉（設定檔沒有 `comments` 鍵） | 通過：回 `COMMENTS_DISABLED`，訊息與 hint 說明如何開啟；分頁（Comments）、工具（Move）、N 13 都沒有變化 |
| 2. 開啟（逐位元組備份後加上 `"comments": true`，其他鍵保留） | 通過：不重新啟動就讀到 16 則、未讀 10、`complete: true`、`unreadable` 0、`uiOps` 3、`elapsedMs` 2040、`restored` 全為 true；作者全是「Author 1」，結果中沒有真實姓名；N 前後都是 13 |
| 3. 再關閉（還原備份，`cmp` 與原檔相同） | 通過：不重新啟動就回 `COMMENTS_DISABLED` |

結束時 `~/.figloo/config.json` 與原檔逐位元組相同（`cmp`）。

### 結束狀態

Figma 留在 Properties 分頁、Move 工具，縮放以縮放選單設為 50%，沒有選取，N 13。

### 這次仍未驗證

- Figloo 合成的 Move 點擊在真實 Figma 上是否送到、為何工具沒有換：需要 DOM 或 extension 的 log 才能確認。
- 編號清單的項目符號、Stop 與 Esc、`survey_thumbnails`、登出的視窗、結構傾印，同前。

## Move 的點擊為何沒有生效，2026-12-11

在真實 Figma 上（同一個檔案與環境，Dia 的 DevTools console 只讀 DOM，並對 Move 與 Comment 按鈕派發事件）確認：

- 工具列只有一個 `[role="toolbar"][aria-label="Editor"]`，但裡面有三排 Move、Hand tool、Comment 按鈕：中間一排在畫面上，前後兩排是隱藏的複本（按鈕與所在的列都是 `aria-hidden="true"`，`visibility: hidden`），應該是 Figma 用來量版面的。隱藏的複本與畫面上的按鈕顯示相同的 `aria-pressed`。
- 隱藏的第一排在文件順序中排在畫面上那排之前，所以 `querySelector` 與 Figloo 的 `tools()` 找到的第一個 Move 與 Comment 都是隱藏的複本。
- 在 Comment 模式下，對隱藏的 Move 派發與 `synthesizeClick` 相同的事件（pointerdown、mousedown、pointerup、mouseup、click），1.5 秒後仍是 Comment 模式、沒有 mirror、分頁仍是 Comments。對畫面上的 Move 派發同樣的事件，100 ms 內就換到 Move、mirror 回來、分頁換到 Properties。對畫面上的 Comment 派發，300 ms 內回到 Comment 模式與 Comments 分頁，mirror 消失。
- 所以原因是點到隱藏的複本，不是事件種類、`isTrusted` 或時間。工具列的狀態讀得到（複本的 `aria-pressed` 相同），所以 viewNote 寫的是「tool Comment」。T19-c 之後結束時回到 Comment 模式，是靠點 Comments 分頁，不是靠點 Comment 工具。
- 另外：側邊欄分頁的 `textContent` 是標籤重複兩次（例如「CommentsComments」），比對時兩邊用同一種讀法，不影響還原。

修正（c3d5abb）：

- 只用畫面上的工具按鈕：略過自己或祖先是 `aria-hidden="true"` 的按鈕，找 Comment 工具、按下的工具與要點的工具都一樣。
- 離開 Comment 模式後，等 mirror 出現，最多 2 秒（真實 Figma 約 0.1 秒），再讀畫面。
- viewNote：Move 點了仍在 Comment 模式時寫「as Figloo's click on Move did not leave Comment mode」；mirror 2 秒內沒有回來時寫「not even 2 s after leaving Comment mode」。
- 單元測試以相同的結構（前後有隱藏複本、點複本沒有作用、Comment 模式移除 mirror、Move 0.1 秒後放回）涵蓋：點畫面上的 Move、等 mirror、mirror 不回來與點了沒作用的說明、結束時以畫面上的 Comment 回到 Comment 模式與 Comments 分頁。舊的程式在其中 4 項失敗。

探查結束時，Figma 回到 Properties 分頁、Move、50%、沒有選取；DevTools 已關閉。探查中途誤點選了一個 frame，已清除選取。修正尚未在真實 Figma 上重測。

## 修正後在真實 Figma 上的重測，2026-12-11

同一個檔案與環境（view 權限、英文 UI、已登入、Dia），分支 71c7fe2 的建置（含 c3d5abb：只點畫面上的工具按鈕、離開 Comment 模式後等 mirror 最多 2 秒），`PROTOCOL_VERSION` 0.5.0。bridge 原由另一個閒置的 0.8.1 server 持有，第一次呼叫需要 Figma 的工具時接手，extension 約 40 秒內重新連上，`get_status` 為 READY。起始狀態以 `orca computer` 對畫面上的工具按鈕與側邊欄分頁做元素點擊設定；縮放只在 Move 模式下以縮放選單設定（200%、50%，5% 用「Zoom to fit」）；選取只在 Move 模式下點圖層列、清除選取只在 Move 模式下點空白畫布。工具狀態以截圖確認（無障礙樹不顯示按下狀態），mirror（`role="main"`）是否存在以無障礙樹確認。所有呼叫前後工具列的 N 都是 13。

| # | 起始狀態 | 呼叫 | 結果 | 之後 |
|---|---|---|---|---|
| 2. P3 | Comments、Comment、1 個選取、200% | `capture` | `viewRestored` true，沒有 `viewNote`，`userSelectionRestored` true | 200%、Comment、Comments、仍 1 個選取、沒有 mirror |
| 3. P5 | 同上 | `snapshot_layer` `refresh: true` | 76 層、`complete: true`、`elapsedMs` 12016、`viewRestored` true，沒有 `viewNote` | 200%、Comment、Comments、仍 1 個選取、沒有 mirror |
| 7a | 同上 | `inspect_nodes`（1 層、layout） | `userSelectionRestored` true、`uiOps` 10、`elapsedMs` 835 | 200%、Comment、Comments、仍 1 個選取、沒有 mirror |
| 7b | 同上，設定檔暫時加上 `"comments": true` | `list_comments`（預設參數） | 16 則、未讀 10、`complete: true`、`unreadable` 0、`restored` 的 tab、tool、view、selection 全為 true、`uiOps` 3、`elapsedMs` 2034；作者全是「Author 1」 | 200%、Comment、Comments、仍 1 個選取、沒有 mirror |
| 1. P1 | Comments、Comment、沒有選取、200% | `capture` | `viewRestored` true，沒有 `viewNote` | 200%、Comment、Comments、沒有選取、沒有 mirror |
| 5. P2 | Properties、Move、沒有選取、200% | `capture` | `viewRestored` true，沒有 `viewNote` | 200%、Move、Properties、沒有選取、mirror 存在；沒有多餘的切換 |
| 4. P1 5% | Comments、Comment、沒有選取、5% | `capture` | `viewRestored` true，沒有 `viewNote` | 5%、Comment、Comments、沒有選取、沒有 mirror |

6. 還原檢查：每次 Comment 模式下的呼叫之後，在呼叫剛結束與約 5 秒後各讀一次無障礙樹與截圖：Comment 按鈕按下、Comments 分頁被選取、mirror 不在樹中，兩次相同。通過。

結論：c3d5abb 的修正在真實 Figma 上生效。原本 P1、P3、P5 都是 `viewRestored` false（「there is no screen reader mirror」），這次全部 true，縮放回到 200% 或 5%，工具與分頁回到 Comment 與 Comments。

`list_comments` 的開啟：先逐位元組備份 `~/.figloo/config.json`，加上 `"comments": true`（原有的鍵保留），呼叫後立刻還原備份；結束時以 `cmp` 確認與原檔相同。

其他觀察：

- 手動（以 `orca computer`）點畫面上的 Move 離開 Comment 模式時，有兩次側邊欄分頁沒有跟著換到 Properties，仍是 Comments（T19-f 也見過一次）；需要時另外點 Properties 分頁。這是 Figma 本身的行為，不影響 Figloo 的還原（Figloo 會把分頁一併還原）。
- `capture` 回傳的 `zoom` 都是 89%，是截圖時的縮放，不是還原後的縮放。

### 意外：誤點畫布開啟了空白留言

設定檢查 1 時，在 Comment 模式下以座標點縮放標籤，傳入的是截圖像素而不是視窗座標（截圖比例 0.8466），點擊落在畫布右上角，Figma 開出一則新留言的草稿（「Add a comment」輸入框與草稿圖釘）。沒有輸入任何文字、沒有送出。經協調者同意，確認輸入框是空的之後按一次 Escape 捨棄；之後確認輸入框與圖釘都不見、N 仍是 13、留言串數量不變。之後只在 Move 模式下以座標點擊（先換算成視窗座標），Comment 模式下只做工具按鈕與分頁的元素點擊。

### 結束狀態

Figma 留在 Properties 分頁、Move 工具，縮放以縮放選單設為 50%，沒有選取，N 13。`~/.figloo/config.json` 與原檔逐位元組相同（`cmp`）。

### 這次仍未驗證

- `viewNote` 的兩種新說明（Move 點了沒有作用、mirror 2 秒內沒有回來）在真實 Figma 上沒有出現，只有單元測試涵蓋。
- 編號清單的項目符號、Stop 與 Esc、`survey_thumbnails`、登出的視窗、結構傾印，同前。
