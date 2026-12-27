# Nhật Bản ơi

App lịch trình du lịch Nhật: lịch trình, địa điểm, mua sắm, tham khảo, thời tiết 7 ngày. Web tĩnh, không cần build.

## Đưa lên mạng (một lần)
Repo → Settings → Pages → Source: "Deploy from a branch" → `main` / `(root)`. Link: `https://<user>.github.io/<repo>/`

## Cài lên iPhone
Mở link bằng Safari → Chia sẻ → Thêm vào MH chính.

## Lịch chung: ai có link đều sửa được, lưu ngay
1. https://console.firebase.google.com → Create project (gói Spark miễn phí).
2. Build → Realtime Database → Create Database → chọn Singapore → Start in locked mode.
3. Tab Rules: dán nội dung file `database.rules.json` → Publish.
4. Copy Database URL (tab Data) vào `config.js`, commit.
5. Mở app → ⚙︎ → Tạo link chung → Chia sẻ link lịch chung.

Người nhận mở link là sửa được, không cần tài khoản. Muốn cài lên iPhone thì "Thêm vào MH chính" từ chính link đó.
Ai có link đều xoá được và không có lịch sử để khôi phục, nên chỉ gửi cho người đi cùng.

## Ảnh và video (cần Google API key)
1. https://console.cloud.google.com → chọn project → bật thanh toán (cần thẻ).
2. APIs & Services → Library → bật **Places API (New)** và **YouTube Data API v3**.
3. Credentials → Create credentials → API key.
4. Sửa key: Application restrictions = Websites, thêm `https://<user>.github.io/*`; API restrictions = hai API trên.
5. Đặt quota ngày cho Places API và cảnh báo ngân sách (Billing → Budgets).
6. Mở app → ⚙︎ → dán key.

Key được lưu trong lịch chung, ai có link đều dùng (và xem được). Google tính phí Places khi vượt mức miễn phí.
Instagram, Facebook và TikTok không có API tìm kiếm, nên app chỉ mở link tìm kiếm.

## Sửa gợi ý quán / chỗ mua sắm
Sửa `data.js`. Kiểm tra logic: `node test.js`.
