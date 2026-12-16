# Thiết kế để chạy được hàng triệu dòng

Ngày 16/12/2026. Trạng thái: **chờ chủ duyệt**, chưa làm gì theo tài liệu này.

## 1. Quy mô đang nói tới

Mốc thiết kế: **1.000.000 dòng mỗi bảng** (Lệnh SX, Bàn giao, Xuất kho), khoảng 19 lần hiện nay.

Số đo thật (16/12/2026):

- Hiện có ~52.000 dòng mỗi bảng, Ngày XK trải từ 02/01 đến 10/12/2026, tức **khoảng 50.000 dòng một năm**.
- Một Mã STT (1 dòng ở mỗi bảng, kèm chỉ mục) tốn **772 byte**. Mỗi dòng nhật ký tốn **~614 byte**.

| Số Mã STT | Dữ liệu + chỉ mục | Nhật ký (mỗi dòng ghi 1 lần) | Tổng | Gói Supabase |
|---|---|---|---|---|
| 52.000 (hiện nay) | 40 MB | ~100 MB nếu ghi đủ | ~150 MB | Miễn phí |
| 180.000 | 140 MB | 330 MB | ~480 MB | Sát trần 500 MB |
| 1.000.000 | 770 MB | 1,8 GB | ~2,7 GB | Cần gói trả phí |

Nhật ký chiếm chỗ nhiều hơn dữ liệu. Nhật ký hiện chỉ có vài dòng vì dữ liệu cũ nạp trước khi bật ghi.

**Theo tốc độ hiện nay:** gói miễn phí đủ dùng khoảng **2 đến 3 năm**. Một triệu dòng là chuyện của hơn 10 năm,
trừ khi Thép cắt hoặc kho khác nhập thêm rất nhiều.

### Khi thêm Thép cắt (chủ cho biết: ít hơn Cấu kiện khoảng 40%)

Thép cắt ~30.000 dòng một năm, cộng Cấu kiện ~50.000 là **~80.000 dòng mỗi bảng một năm**. Ước tính (mỗi dòng ghi nhật ký 1 lần):
~210 MB một năm, trong đó nhật ký ~150 MB. Gói miễn phí còn đủ **khoảng 2 năm**; ngưỡng 150.000 dòng đến sau **hơn 1 năm**;
1 triệu dòng sau khoảng 12 năm. Chưa tính dữ liệu cũ của Thép cắt nếu nạp vào.

## 2. Chỗ sẽ gãy khi lên 1 triệu dòng

| Chỗ | Bây giờ | Ở 1 triệu dòng (ước tính theo tỉ lệ) | Cách sửa |
|---|---|---|---|
| Tổng quan | 0,42 s | ~8 s, quá hạn 8 s | Bảng tổng hợp |
| Tình hình công trình, Danh sách phiếu, Theo tháng | 0,14 đến 0,7 s | vài giây đến quá hạn | Bảng tổng hợp |
| Đếm tổng số dòng ở bảng | ~80 ms | ~1,5 s | Đếm có trần (tối đa 10.000) hoặc đếm ước tính |
| Nhảy tới trang rất sâu | nhanh | chậm dần theo số trang | Phân trang theo mốc (keyset) |
| Ô Tìm (chữ chứa) | chấp nhận được | quét cả bảng, vài giây | `pg_trgm` + hàm tìm `security definer` |
| In phiếu, in bảng kê (tìm không phân biệt hoa thường) | nhanh | quét cả bảng | Chỉ mục trigram cho Số PXK, Tham chiếu |
| Gợi ý Mã STT | đúng tới T999999 mỗi sổ | sai khi quá 6 số | Nới quy tắc, lấy số lớn nhất bằng hàm trong database |
| Nhật ký | nhỏ | hàng GB, màn Nhật ký chậm | Chỉ lưu cột đã đổi; chuyển nhật ký cũ hơn 12 tháng ra kho lưu |
| Sao lưu, nạp Excel | vài phút | lâu và dễ đứt | Làm theo lô, chạy lại được |

Số Phiếu trong tháng không phải lo: hiện nhiều nhất 221 phiếu một tháng, và mã đã cho phép quá 999.

## 3. Thiết kế đích

**Database**

1. Ba bảng gốc giữ nguyên. **Chưa cần chia bảng (partition)**: vài triệu dòng với chỉ mục đúng là đủ.
2. Ba bảng tổng hợp trong schema `private`, cập nhật bằng trigger theo câu lệnh, xóa và tính lại đúng nhóm bị đụng:
   - `bc_xk` theo (sổ, ngày, Số PXK, Mã CT, loại hình): cho Tổng quan, theo ngày, theo tháng. Hiện chỉ ~2.100 nhóm so với 52.000 dòng.
   - `bc_phieu` theo (sổ, Số PXK): cho Danh sách phiếu.
   - `bc_ct` theo (sổ, Mã CT): cho Tình hình.
   - Kèm hàm tính lại toàn bộ và câu đối chiếu chạy hằng đêm.
3. Chỉ mục trigram cho các cột tìm kiếm.
4. Nhật ký: khi sửa chỉ lưu cột thay đổi; lưu trữ định kỳ.

**Back-end:** các hàm `bc_*` giữ tên và kết quả, chỉ đổi nguồn đọc. Thêm hàm danh sách và tìm kiếm trả tối đa một trang,
đếm có trần. Hàm `security definer` phải kiểm quyền ở dòng đầu.

**Front-end:** giữ JS thuần. Chỉ đổi cách phân trang và cách hiện "hơn 10.000 dòng".

**Hạ tầng:** gói Supabase Pro (khoảng 25 USD/tháng, chủ kiểm tra giá) khi database qua ~400 MB; nâng máy (compute) nếu đo thấy CPU là giới hạn.

## 4. Lộ trình theo ngưỡng

| Làm khi | Việc | Cỡ | Rủi ro |
|---|---|---|---|
| **Ngay** | Cảnh báo dung lượng và thời gian truy vấn; project test nạp 1 triệu dòng giả để đo | S | Không đụng dữ liệu thật |
| Trên 150.000 dòng | Bảng tổng hợp + trigger | M | Trung bình: lưu chậm thêm, phải thử 2 người lưu cùng lúc |
| Trên 150.000 dòng | Đếm có trần, phân trang theo mốc, tìm kiếm trigram | M | Thấp đến trung bình |
| Trên 300 MB | Rút gọn và lưu trữ nhật ký; lên gói Pro | M | Trung bình: đụng tới nhật ký và khôi phục |
| Trên 700.000 dòng một sổ | Nới quy tắc Mã STT | S | Thấp |

**Đích đo trên project test 1 triệu dòng:** một trang bảng dưới 0,3 s, Tổng quan dưới 0,5 s, tìm kiếm dưới 1 s, lưu dưới 0,3 s.

## 5. Không làm

Không chuyển React, không chia bảng, không thêm máy chủ riêng, không lưu đệm ở lớp khác. Chưa cái nào giải quyết chỗ gãy ở mục 2.

## 6. Cần chủ quyết

1. Dự kiến mỗi năm thêm bao nhiêu dòng khi có Thép cắt hoặc kho khác?
2. Có chấp nhận trả phí Supabase Pro khi gần đầy gói miễn phí không?
3. Làm bảng tổng hợp **bây giờ** (lưu chậm hơn một chút) hay chờ đến ngưỡng 150.000 dòng?
