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

## Ảnh
Mặc định lấy từ Wikimedia Commons (miễn phí): điểm nổi tiếng có nhiều ảnh, quán nhỏ thường chỉ có ảnh minh hoạ món.
Muốn ảnh từ Google Maps: tạo project ở Google Cloud, bật thanh toán và "Places API (New)", tạo API key,
giới hạn key theo website `https://<user>.github.io/*` và đặt hạn mức ngày, rồi dán vào ⚙︎. Google tính phí theo lượt khi vượt mức miễn phí.

## Sửa gợi ý quán / chỗ mua sắm
Sửa `data.js`. Kiểm tra logic: `node test.js`.
