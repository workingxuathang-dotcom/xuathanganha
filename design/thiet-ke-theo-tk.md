# Thiết kế database, back-end, front-end cho Cấu kiện (tham khảo dự án `tk`)

Ngày 16/12/2026. Trạng thái: **chờ chủ duyệt**, chưa sửa code theo tài liệu này.

## 1. Vì sao Cấu kiện chậm hơn `tk`

`tk` tính sẵn số liệu: trigger cập nhật bảng `inspection_daily_stats` mỗi khi lưu, báo cáo chỉ đọc bảng nhỏ đó
(`supabase/migrations/20261029000007_scale.sql`).

Cấu kiện tính lại từ đầu mỗi lần xem: mỗi hàm báo cáo đọc lại ~52.000 dòng Xuất kho và nối sang Lệnh SX,
và Tổng quan gọi 8 đến 10 hàm cùng lúc trên một máy chủ nhỏ.

Đo trên database Cấu kiện ngày 16/12/2026 (bộ đệm đã nóng, chạy với quyền người dùng app):

| Lệnh | Thời gian |
|---|---|
| Xuất theo ngày, tất cả (`bc_xuat_theo_ngay`) | ~180 ms |
| % đã xuất (`bc_tinh_hinh` 'tong') | ~540 ms |
| Danh sách phiếu (`bc_phieu`) | ~450 ms |
| Một trang Xuất kho / đếm dòng | ~50 ms / ~80 ms |
| Lần gọi đầu khi bộ đệm còn nguội (xuất theo ngày) | ~4.900 ms |

Danh sách không phải điểm chậm. Báo cáo mới là điểm chậm. Database của `tk` không truy cập được từ tài khoản
đang kết nối, nên chưa đo trực tiếp bên `tk`.

Bảng tổng hợp theo (sổ, ngày, Số PXK, Mã CT, loại hình) của Cấu kiện chỉ có **2.145 dòng**, so với 52.297 dòng Xuất kho.

## 2. Học gì từ `tk`

| Hạng mục | `tk` | Đề xuất cho Cấu kiện |
|---|---|---|
| Báo cáo | Đọc bảng tổng hợp | **Áp dụng** |
| Danh sách 2 bước, đếm có trần, tìm kiếm trigram trong hàm `security definer` | Có | **Áp dụng sau** (giai đoạn 3) |
| Tự báo có bản web mới | `AutoUpdate` | **Áp dụng** trước Thép cắt |
| Cache, gom thay đổi realtime, tab ẩn không tải | Có | Cấu kiện đã có, giữ |
| Cấp số phiếu không nhảy, vai trò ẩn, nhật ký, khôi phục từng thao tác | Kiểu khác | **Giữ của Cấu kiện** |
| React + Vite + TypeScript | Có | **Không chuyển**: chậm nằm ở database, viết lại ~4.100 dòng và phần lớn test là việc cỡ lớn |

## 3. Database

- **Giữ nguyên** `lenh_sx`, `ban_giao`, `xuat_kho`: không thêm cột tính sẵn (thêm cột sẽ làm tăng `version`, sinh nhật ký rác,
  và trùng tên trong `v_xuat_kho`).
- **Thêm 2 bảng tổng hợp** trong schema `private` (app không đọc thẳng được):
  - `private.bc_xk (line, loai, ngay_xk, so_pxk, ma_ct, ten_ct, lhx, so_dong, sl, kl)`
  - `private.bc_ct (line, loai, ma_ct, ten_ct, so_dong, sl_lenh, sl_bg, sl_xuat, kl_lenh, kl_xuat)`
- Trigger theo câu lệnh trên 3 bảng gốc: xóa và tính lại đúng nhóm bị đụng, có advisory lock.
  Kèm hàm `private.bc_tinh_lai()` và câu đối chiếu với dữ liệu gốc.
- **Rủi ro:** lưu chậm thêm một ít; phải thử 2 người lưu cùng lúc (deadlock); tắt trigger thì số lệch cho tới khi tính lại.
- **Thép cắt:** một bộ bảng, thêm cột `line` mặc định `'ck'` (bảng `tc_*` riêng chỉ khi trường và quy tắc khác nhiều).

## 4. Back-end

- Một RPC `bc_tong_quan(p_loai, p_nam, p_today)` trả `jsonb` cho cả Tổng quan, thay 8 đến 10 lần gọi.
- Các hàm `bc_*` giữ tên và cột trả về, đổi ruột sang đọc bảng tổng hợp.
- Hàm đọc bảng `private` phải `security definer`, `search_path=''`, kiểm `private.my_role()` ở dòng đầu, không cấp cho `anon`.
- Edge Function giữ `admin-users`. Mỗi migration có file `NNN_verify.sql` và lệnh hoàn tác.
- Test web dùng database giả nên **không kiểm được SQL**; phần SQL kiểm bằng file `verify`.

## 5. Front-end

Giữ JS thuần, giữ nguyên cấu trúc `web/`. Chỉ tách `admin.js` hoặc `collab.js` khi phải sửa lớn đúng chỗ đó.
Đổi file nào thì đổi `?v=` (file được cache 1 năm).

## 6. Lộ trình

| # | Việc | Cỡ | Rủi ro |
|---|---|---|---|
| 0 | Dọn nhật ký rác do dữ liệu thử (xem mục 7) | S | Thấp, cần chủ đồng ý |
| 1 | `bc_tong_quan` một lần gọi; hiện số cũ trong lúc tải | M | Thấp |
| 2 | Bảng tổng hợp + trigger, `bc_*` đọc từ đó | M | Trung bình: backup trước, chạy lúc không ai nhập |
| 3 | Index `so_pxk`, tìm kiếm trigram, đếm có trần | M | Trung bình |
| 4 | Báo có bản web mới | S | Thấp |
| 5 | Thép cắt | L | Cao: thử trên project test trước |

Làm lần lượt. Sau giai đoạn 1 thì đo lại.

## 7. Dữ liệu rác còn lại sau đợt thử tải

Dữ liệu giả trong 3 bảng gốc đã xóa hết (đã đếm: 0). Nhưng `audit_log` còn **360.000 dòng** ghi việc thêm dữ liệu giả
(`op='INSERT'`, `nguon='sql'`, Mã STT `ZT%`), chiếm phần lớn **221 MB** trong tổng **338 MB** database.
Nguyên nhân: ghi chú trong `017b` nói sai rằng thêm dòng không ghi nhật ký (đã sửa file).
Lệnh ghi của người dùng thật chỉ có 7 dòng, không bị đụng khi dọn.

## 8. Câu hỏi cần chủ quyết

1. Thép cắt: Số PXK chung dãy `AH` hay riêng? Trường và quy tắc có giống hẳn Cấu kiện về lâu dài không?
2. Sau 1 đến 2 năm dự kiến bao nhiêu dòng? Đang dùng gói Supabase nào?
3. Chấp nhận lưu chậm hơn một chút để báo cáo nhanh không?
