# 截圖不拍進新版的留言標記

狀態：已實作，並已在真實 Figma 上確認；預定隨 0.8.2 發布；`test:release` 通過，登入版 canary 尚未執行
日期：2026-12-10
依據：[讀取 Figma 留言的計畫](../plans/2026-12-10-list-comments.md)的 M0 與 M1

## 發現

2026-12-10 在使用者既有、已有留言的檔案上探查（檢視權限，英文 UI，Dia 瀏覽器），只記結構：

- 畫布上的留言標記改畫在 `<clustered-pins data-fullscreen-intercept>` 的 open shadow root 裡：`div.overlay[data-testid="clustered-comments-wrapper"][aria-hidden="true"]` 之中，每個標記是一個 `<figma-pinnable-comment-pin>`，以 `style="transform: translate3d(x, y, 0)"` 定位，只渲染畫面附近的標記。
- 0.8.0 用來隱藏標記的 `[class*="comments_view--outerAnchorContainer"]` 容器還在，但已經是空的。
- document 層的 CSS 選不到 shadow root 裡的元素，所以 0.8.0 與 0.8.1 的規則隱藏不了新的標記。

2026-12-10 經使用者同意，在同一個檔案上以 0.8.1 確認（檢視權限，Dia）：

- 0.8.1 對一個畫面上有標記的 frame 執行 `capture`，截圖中有標記。
- 結構傾印執行成功，回報 17 列、2 個標記。完整 JSON 約 157 kB，DevTools 的 Copy 沒有把內容放進剪貼簿，所以沒有匯出，也沒有保存。
- 改以唯讀查詢只讀結構：1 個 `clustered-pins` 宿主，有 open shadow root，裡面 2 個 `figma-pinnable-comment-pin`；宿主與標記的 computed `visibility` 都是 `visible`；shadow root 有 1 個 `<style>`、0 個 adopted stylesheet；舊的 `comments_view--outerAnchorContainer` 容器存在，子元素 0 個。
- shadow root 的 CSS 明確把標記的頭像設成可見：`.comment_cluster_elements--avatarContainer--<hash> { display: flex; min-width: 26px; visibility: visible }`。另外在 hoverDisabled 的選擇器下把 `avatarPinPreview` 設成 `visible`，`selectionBox:not(.selectionBoxHidden)` 也是 `visible`；`avatarPinPreview` 與 `selectionBox` 預設是 `hidden`。
- 子元素明確設定的 `visibility: visible` 會蓋過從宿主繼承的 `hidden`，所以只對宿主設 `visibility: hidden` 隱藏不了頭像。

## 改動

- 截圖期間的 CSS（`HIDE_OVERLAYS_CSS`）加上 `clustered-pins { opacity: 0 !important; }`。`opacity` 作用在宿主畫出的整個子樹上，shadow root 裡的規則無法讓子元素重新顯示。最初的實作用 `visibility: hidden`，但上面的確認顯示 Figma 會把頭像設回 `visible`，所以改用 `opacity`。
- 保留舊的 `comments_view--outerAnchorContainer` 規則。
- 不用 `display: none`，避免 Figma 重新計算標記的版面、截完後位置跳動。
- `capture`、`snapshot_layer` 與 `survey_thumbnails` 都經過同一個 `hideOverlays`，一處修正涵蓋三個工具。協定不變，仍是 0.4.0。

## 結構傾印

新增 `tests/canary/comments-structure.js`：在 Figma 分頁的 DevTools Console 貼上執行，只讀不改，以白名單輸出 Comments 面板、`clustered-pins` 與它的 shadow root、舊的標記容器與工具列「Comment (N unread)」的結構與計數。文字只輸出長度或已知樣板的名稱，`aria-label` 只輸出符合的樣板與各段長度，`id`、網址與其他屬性值只輸出長度。`apps/extension/test/comments-structure.test.ts` 以放了哨兵字串的頁面執行它，斷言輸出中沒有任何哨兵字串、留言 ID 或網址。

它也輸出 shadow root 中設定 `visibility` 或 `opacity` 的樣式規則，以及標記目前的 computed `visibility`，用來判斷隱藏宿主是否足夠。

## 驗證

| 項目 | 結果 |
|---|---|
| 單元測試 | 結構傾印：哨兵字串不出現在輸出中，計數正確。截圖覆蓋物：宿主的 computed `opacity` 在截圖期間為 0、之後恢復，畫布不受影響。全部單元測試與 typecheck 通過 |
| 0.8.1 的截圖是否拍進標記 | 確認：有標記 |
| 結構：舊容器是否為空、標記的容器與數量、shadow root 是否把標記設成 `visible` | 確認：舊容器是空的；1 個 `clustered-pins`，2 個標記；頭像明確設成 `visible`。完整的結構傾印沒有匯出 |
| 修正後 `capture` 的截圖沒有標記 | 確認：沒有標記（修正前同一個 frame 有） |
| 修正後 `snapshot_layer` 的截圖沒有標記 | 確認：沒有標記；重新讀取 99 個圖層，完整，0 個無法讀取，畫面已還原 |
| 修正後 `survey_frames` 只選那個 frame、再 `survey_thumbnails` 的縮圖沒有標記 | 確認：縮圖頁中沒有標記 |
| 截圖之後 Figma 畫面上的標記恢復顯示 | 確認：每一步之後標記都恢復顯示，畫面、縮放與選取都還原 |
| `pnpm test:release` | 通過：2026-12-10 以 0.8.2 的發布檔（extension zip 與單一檔案的 server）跑訪客整合測試，Playwright 的 Chromium、臨時的設定資料夾與系統配給的埠 |
| 登入版 canary | 尚未執行，等使用者 |

修正後的確認於 2026-12-10 由 coordinator agent 經使用者同意執行：與修正前同一個 frame，檢視權限，Dia；extension 0.8.2（78d4700），MCP server 0.8.1，協定 0.4.0。

## 沒有驗證

- happy-dom 不套用 shadow root 裡的 `<style>`，所以單元測試無法重現 Figma 把頭像設成 `visible` 的情況；測試的 fixture 放了同樣的規則作為說明，但只檢查宿主的 `opacity`。修正後截圖中沒有標記，只能在真實 Figma 上人工確認。
- 完整的結構傾印輸出（面板的列結構等）沒有匯出，`list_comments` 需要時要再執行一次。
- 編輯權限、訪客與其他 UI 語言下的標記結構。
