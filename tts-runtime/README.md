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

## Kho học liệu SQL từ gói ngày 28/12/2026

Kho /tts/library dùng database english_learning_20261228. Khôi phục bản sao lưu vào database mới trên SQL Server 2025 và chạy tệp kiểm tra của gói trước khi nối. learner-library.sql cấp đúng năm quyền đọc cho login tts_catalog_reader đã có. Kho chỉ đọc nội dung đã phát hành. API luyện PTE hiện có tiếp tục lấy từ english_learning_tts để giữ liên kết bản thu.

Đặt hai thư mục âm thanh theo đúng storage_key dưới data/tts-import-20261229/media/. So SHA-256 với catalog.media_assets trước khi đưa vào mount chỉ đọc. Nginx phát âm thanh qua API có phiên đăng nhập và chỉ mở các bản đã phát hành. Tệp sao lưu, ZIP, bản ghi nguồn hạn chế và mật khẩu nằm ngoài Git. Sau khi cập nhật, kiểm tra /tts/api/library trả 401 cho khách và đủ ba danh mục khi đăng nhập.

### Kho miễn phí trên trang chính

Chạy public-library.sql trên kho đã khôi phục để chốt đúng các ID trong đợt phát hành. Script kiểm cả quyền hiện hành của dữ liệu phụ thuộc và chặn nguồn BOOK-01, DATA-01. API công khai chỉ đọc những ID đã chọn và vẫn áp dụng các view live. Nội dung mới chưa duyệt nằm ngoài danh sách. Đường dẫn /hoc-lieu hiển thị kho cho khách và gọi API /learner/library theo từng trang. Nginx chỉ phát tệp mà API tìm được bằng ID bản thu đã phát hành.

### Làm bài ở phiên khách

Chạy 'public-practice.sql' sau 'public-library.sql'. Hai thủ tục chỉ mở bộ thuộc danh sách phát hành và kiểm lại trạng thái quyền. API GET cung cấp câu hỏi, đoạn đọc và bản thu. POST nhận bài làm và trả kết quả chấm theo quy tắc SQL. Câu mở trả về bài mẫu và tiêu chí tự đối chiếu, thẻ từ trả về kết quả tự đánh dấu. Phiên khách không tạo tài khoản, và bài nộp không lưu dài hạn. Đáp án chỉ được trả khi nộp. Role API chỉ có quyền thực thi thủ tục, không có quyền SELECT bảng đáp án hoặc INSERT bảng tiến độ.
