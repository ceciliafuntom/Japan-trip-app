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

## Ảnh (YouTube API key, miễn phí, không cần thẻ)
1. https://console.cloud.google.com → tạo hoặc chọn project (không cần bật thanh toán).
2. APIs & Services → Library → **YouTube Data API v3** → Enable.
3. Credentials → Create credentials → API key.
4. Sửa key: Application restrictions = Websites, thêm `https://<user>.github.io/*`; API restrictions = YouTube Data API v3.
5. Mở app → ⚙︎ → dán key.

Mỗi nơi hiện 3 thumbnail video. Mặc định khoảng 100 lượt tìm mỗi ngày cho cả nhóm; mỗi máy nhớ kết quả 7 ngày.
Key được lưu trong lịch chung, ai có link đều dùng (và xem được).

## Sửa gợi ý quán / chỗ mua sắm
Sửa `data.js`. Kiểm tra logic: `node test.js`.
