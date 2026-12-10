# 截圖不拍進新版的留言標記

狀態：已實作，等使用者在真實 Figma 上確認；預定隨 0.8.2 發布
日期：2026-12-10
依據：[讀取 Figma 留言的計畫](../plans/2026-12-10-list-comments.md)的 M0 與 M1

## 發現

2026-12-10 在使用者既有、已有留言的檔案上探查（檢視權限，英文 UI，Dia 瀏覽器），只記結構：

- 畫布上的留言標記改畫在 `<clustered-pins data-fullscreen-intercept>` 的 open shadow root 裡：`div.overlay[data-testid="clustered-comments-wrapper"][aria-hidden="true"]` 之中，每個標記是一個 `<figma-pinnable-comment-pin>`，以 `style="transform: translate3d(x, y, 0)"` 定位，只渲染畫面附近的標記。
- 0.8.0 用來隱藏標記的 `[class*="comments_view--outerAnchorContainer"]` 容器還在，但已經是空的。
- document 層的 CSS 選不到 shadow root 裡的元素，所以 0.8.0 與 0.8.1 的規則隱藏不了新的標記。

## 改動

- 截圖期間的 CSS（`HIDE_OVERLAYS_CSS`）加上 `clustered-pins`，以 `visibility: hidden` 隱藏宿主。shadow root 裡的元素繼承宿主的 `visibility`，除非 Figma 在 shadow root 裡明確設成 `visible`。
- 保留舊的 `comments_view--outerAnchorContainer` 規則。
- 不用 `display: none`，避免 Figma 重新計算標記的版面、截完後位置跳動。
- `capture`、`snapshot_layer` 與 `survey_thumbnails` 都經過同一個 `hideOverlays`，一處修正涵蓋三個工具。協定不變，仍是 0.4.0。

## 結構傾印

新增 `tests/canary/comments-structure.js`：在 Figma 分頁的 DevTools Console 貼上執行，只讀不改，以白名單輸出 Comments 面板、`clustered-pins` 與它的 shadow root、舊的標記容器與工具列「Comment (N unread)」的結構與計數。文字只輸出長度或已知樣板的名稱，`aria-label` 只輸出符合的樣板與各段長度，`id`、網址與其他屬性值只輸出長度。`apps/extension/test/comments-structure.test.ts` 以放了哨兵字串的頁面執行它，斷言輸出中沒有任何哨兵字串、留言 ID 或網址。

它也輸出 shadow root 中設定 `visibility` 或 `opacity` 的樣式規則，以及標記目前的 computed `visibility`，用來判斷隱藏宿主是否足夠。

## 驗證

| 項目 | 結果 |
|---|---|
| 單元測試 | 結構傾印：哨兵字串不出現在輸出中，計數正確。截圖覆蓋物：宿主與 shadow root 中的標記在截圖期間為 `hidden`、之後恢復，畫布不受影響。全部單元測試與 typecheck 通過 |
| 0.8.1 的截圖是否拍進標記 | pending owner check |
| 結構傾印：舊容器是否為空、`clustered-pins` 是否是標記唯一的容器、標記數量、shadow root 是否把標記設成 `visible` | pending owner check |
| 修正後 `capture` 的截圖沒有標記 | pending owner check |
| 修正後 `snapshot_layer` 的截圖沒有標記 | pending owner check |
| 修正後 `survey_frames` 只選那個 frame、再 `survey_thumbnails` 的縮圖沒有標記 | pending owner check |
| 截圖之後 Figma 畫面上的標記恢復顯示 | pending owner check |
| 登入版 canary | pending owner check |

## 沒有驗證

- happy-dom 會把宿主的 `visibility` 繼承到 shadow root 中，但不套用 shadow root 裡的 `<style>`，所以單元測試無法模擬 Figma 在 shadow root 中把標記設成 `visible` 的情況。這要靠結構傾印與真實 Figma 上的截圖確認；若標記仍出現，改為對宿主加上 `opacity: 0`。
- 編輯權限、訪客與其他 UI 語言下的標記結構。
