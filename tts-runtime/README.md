# SQL Server cho bản xem trước English Learning

Bản học miễn phí ở `/` hoạt động độc lập. Khu vực `/tts` dùng phiên đăng nhập hiện có. Web gọi `GET /tts/api/pte/<dạng>` hoặc `part-1`, `part-2`, `part-3`, `speaking` khi mở bài. `GET /tts/api/catalog` kiểm tra số mục và số bản thu PTE. Nếu API chưa trả dữ liệu sau 1,8 giây, web dùng bản học liệu đi kèm để người học tiếp tục.

SQL Server Express 2025 có volume riêng và chỉ hiện diện trên mạng Docker nội bộ. API dùng tài khoản chỉ đọc view `catalog.tts_preview_pte`. View chỉ đưa các bài luyện PTE của bản xem trước cho người đã đăng nhập owner. Bài tự soạn và giọng tổng hợp vẫn cần duyệt trước khi dùng cho học viên công khai.

## Khởi tạo hoặc cập nhật

1. Tạo hai mật khẩu riêng cho SQL Server và tài khoản đọc. Giữ mật khẩu đọc trong `data/tts-sql/reader-password` và nạp mật khẩu quản trị vào biến `TTS_SQL_ADMIN_PASSWORD` từ kho mật khẩu của host.
2. Chạy `docker compose -f docker-compose.yml -f docker-compose.tts.yml up -d --build tts-sql tts-sql-api`. SQL cần hoàn thành khởi động trước khi nạp.
3. Ở lần đầu, dùng tài khoản quản trị chạy `create-db.sql`, rồi các tệp `01-tables.sql` đến `06-site.sql` và `sources.sql` từ repo English Learning TTS vào `english_learning_tts`. Tạo SQL login và database user `tts_catalog_reader` với mật khẩu đọc. Sau đó chạy `preview-view.sql`. Các lần cập nhật học liệu chỉ cần nạp dữ liệu lại.
4. Ở repo TTS chạy `node database/load.mjs . .verification/content.sql`. Dùng `sqlcmd -b -I -f 65001` để nạp vào database. Script nhập có giao dịch và có thể chạy lại. Với kho đã nạp phiên bản trước, chạy thêm `database/resolve-audio-issues.sql` sau khi nạp mới. Dùng bản học liệu, manifest và MP3 từ cùng một commit.
5. Build repo TTS với `ELT_BASE_PATH=/tts/` và `PUBLIC_ELT_SQL_API=1`. Triển khai thư mục build vào mount `data/tts-preview/current` của nginx. Cập nhật nginx từ cấu hình đã commit, rồi xác nhận `/tts/api/catalog` trả `source: sqlserver` sau đăng nhập và HTTP 401 khi mở bằng phiên khách.

Để chạy kiểm thử SQL, dùng database tạm trong môi trường tách biệt. Bản sao lưu SQL chỉ lưu nội dung và metadata bản thu. MP3 thuộc bản release tĩnh. Giữ bản sao của cả hai trước khi thay dữ liệu.
