# Nhật Bản ơi

App lịch trình du lịch Nhật: lịch trình, checklist, địa điểm, mua sắm, tham khảo, thời tiết 7 ngày. Web tĩnh, không cần build.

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
Mỗi nơi hiện tối đa 3 ảnh Flickr (giấy phép CC, ghi tên tác giả), tìm qua Openverse: miễn phí, không cần key.
Đã đăng ký thì ảnh tự hiện khi cuộn tới; chưa đăng ký thì bấm "Xem 3 ảnh". Không đăng ký thì chỉ được 10 lượt tìm mỗi ngày cho mỗi mạng; ảnh đã tìm được máy nhớ lại.
Muốn nhiều lượt hơn: ⚙︎ → nhập email → OK → bấm link xác nhận trong email Openverse gửi. Làm một lần;
mã đăng ký được lưu trong lịch chung nên cả nhóm dùng chung.
Quán nhỏ có thể không có ảnh.

## Sửa gợi ý quán / chỗ mua sắm
Sửa `data.js`. Kiểm tra logic: `node test.js`.
