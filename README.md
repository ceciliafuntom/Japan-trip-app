# Nhật Bản ơi

App lịch trình du lịch Nhật: lịch trình, địa điểm, mua sắm, tham khảo, thời tiết 7 ngày. Web tĩnh, không cần build.

## Đưa lên mạng (một lần)
Repo → Settings → Pages → Source: "Deploy from a branch" → `main` / `(root)`. Link: `https://<user>.github.io/<repo>/`

## Cài lên iPhone
Mở link bằng Safari → Chia sẻ → Thêm vào MH chính.

## Để mọi người thấy lịch trình của bạn
1. GitHub → Settings → Developer settings → Fine-grained tokens → Generate.
   Repository access: chỉ repo này. Permissions: Contents = Read and write.
2. Mở app (bản đã cài trên iPhone) → ⚙︎ → dán token → OK.

Từ đó mỗi lần sửa, app tự ghi vào `data.json`; người có link mở lại app là thấy bản mới.
Lưu ý: repo công khai nên lịch trình cũng công khai. Đừng đưa token cho ai.

## Ảnh
Mặc định lấy từ Wikimedia Commons (miễn phí): điểm nổi tiếng có nhiều ảnh, quán nhỏ thường chỉ có ảnh minh hoạ món.
Muốn ảnh từ Google Maps: tạo project ở Google Cloud, bật thanh toán và "Places API (New)", tạo API key,
giới hạn key theo website `https://<user>.github.io/*` và đặt hạn mức ngày, rồi dán vào ⚙︎. Google tính phí theo lượt khi vượt mức miễn phí.

## Sửa gợi ý quán / chỗ mua sắm
Sửa `data.js`. Kiểm tra logic: `node test.js`.
