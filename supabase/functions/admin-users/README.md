# admin-users (Edge Function)

Phục vụ nút "Thêm người dùng", "Đặt lại mật khẩu", "Khóa" của trang quản lý. Giữ khóa service-role ở phía máy chủ.
Mọi luật phân quyền nằm trong SQL (`010_nguoi_dung.sql`); function này gọi các hàm SQL đó bằng token của người đang đăng nhập,
rồi mới tạo / đổi mật khẩu / khóa tài khoản đăng nhập.

## Before you run 010 (trước khi chạy 010)
1. Tài khoản root phải có sẵn trong Auth, tạo bằng tay: Dashboard > Authentication > Users > Add user > Create new user,
   email `thaibao06061997@gmail.com`, tick **Auto Confirm User**. Tài khoản chung `workingxuathang@gmail.com` cũng phải có.
   (010 từ chối chạy nếu thiếu, để người lạ không đăng ký trước email của root.)
2. Dashboard > Authentication, đặt: sign-up TẮT ("Allow new users to sign up"), "Confirm email" BẬT,
   "Secure email change" BẬT, anonymous sign-ins TẮT. Hiện sign-up đang tắt và confirm đang bật.
   Sau này nếu bật OAuth / SSO / phone thì nhà cung cấp đó phải trả về email đã xác minh (quyền dựa trên email).
3. Mọi tài khoản khác đã đăng nhập trong 90 ngày qua phải được thêm vào khối SEED đầu file 010 (kèm vai trò), nếu không 010 sẽ liệt kê họ và dừng.
4. Chạy `010_nguoi_dung.sql`, rồi chạy CẢ FILE `010_verify.sql` (từ `begin;` đến `rollback;`): không có dòng FAIL là đạt.

## Root vô hình với admin (từ `013_root_an.sql`)
Chạy `013_root_an.sql` (rồi `013_verify.sql`) trước khi triển khai lại function này. Từ đó:
- Admin không thấy tài khoản root ở đâu cả. Với admin, e-mail của root được trả lời Y NHƯ e-mail không tồn tại:
  `dat_lai_mat_khau` và `xoa` -> 404 "Không tìm thấy người dùng"; `tao` -> 409 "Email này đã có tài khoản đăng nhập từ trước nhưng
  chưa nằm trong danh sách…" (giống mọi tài khoản Auth không có trong danh sách). Không bao giờ có "đã tồn tại" hay "không đủ quyền" lộ root.
- Function này không trả danh sách hay nhật ký; chỉ `{ ok }` hoặc `{ error }`. Nhật ký chỉ root đọc được (RLS).
- Admin vẫn không tạo / nâng lên admin hoặc root; root cuối cùng vẫn được bảo vệ.
- Cột `created_by` của người do root tạo ghi là "hệ thống" (từ `013b`; 013 để trống; admin không đọc được e-mail root ở cột đó).

## Admin thêm người dùng: chống dò root (từ `013b_created_by.sql`)
Chủ công ty quyết định: admin VẪN được thêm người dùng (chấp nhận rủi ro còn lại: admin có thể dò xem một e-mail có phải root không bằng cách thử thêm nó).
Giảm thiểu, chỉ áp dụng khi người gọi `tao` là admin (root không đổi):
- Mọi lý do từ chối trên đường này (e-mail của root, tài khoản Auth chưa có trong danh sách, hỏi quá quyền) trả MỘT câu trả lời duy nhất:
  HTTP 403 "Không thể thêm tài khoản này. Kiểm tra lại email hoặc liên hệ quản trị cao nhất." Không còn phân biệt được "có trong Auth nhưng bị ẩn" với "bị từ chối".
  ("Người dùng đã tồn tại" cho một người đang hoạt động mà admin đọc được vẫn như cũ: nó không lộ root.)
- Mỗi lần thêm bị từ chối được ghi vào `nhat_ky` (hanh_dong `nguoi_dung_tao_bi_tu_choi`, doi_tuong = e-mail đã gõ, email = admin,
  chi_tiet `{ ly_do_noi_bo }`) bằng khóa service-role; chỉ root đọc được. Không ghi được nhật ký thì function báo lỗi 500 (không trả lời "từ chối" mà không ghi dấu vết): cần `013b` đã chạy.
- Mỗi admin tối đa 10 lần bị từ chối mỗi giờ; sau đó trả 429 "Thử quá nhiều lần, hãy đợi 1 giờ" và không gọi hàm SQL nữa.
- CÒN HỞ (chủ đã chấp nhận): admin gọi thẳng PostgREST `rpc/nguoi_dung_them` (không qua function này) vẫn được, nên vẫn dò được ở mức SQL, và lần gọi đó không bị giới hạn 10 lần/giờ.
  Giao diện web chỉ dùng đường Edge Function ở trên.

## Before deploying (trước khi triển khai function)
- Đã làm xong các bước trên. Function chỉ chạy đúng khi các hàm SQL của 010 đã có.

## Triển khai (không cần dòng lệnh)
1. Supabase Dashboard > Edge Functions > Deploy a new function > Via Editor.
2. Tên function: `admin-users` (đúng như vậy).
3. Dán toàn bộ nội dung `index.ts` vào, bấm Deploy.
4. Giữ BẬT "Verify JWT" (mặc định); không dùng `--no-verify-jwt`. Nếu đã đăng nhập mà MỌI lời gọi đều trả 401 "Invalid JWT",
   báo cho người làm kỹ thuật: dự án dùng khóa ký JWT mới có thể cần xem lại công tắc "legacy JWT secret" của function này.
   Đừng tắt xác thực để "cho chạy".

Hoặc bằng CLI (đã đăng nhập và link project): `supabase functions deploy admin-users`

Thư viện `@supabase/supabase-js` được ghim ở bản 2.45.x (trong `index.ts`); nâng cấp thì làm có chủ ý và thử lại.

## Khóa bí mật: không phải nhập
`SUPABASE_URL`, `SUPABASE_ANON_KEY`, `SUPABASE_SERVICE_ROLE_KEY` do Supabase tự cấp cho function. Không ghi khóa vào file nào.

Tùy chọn: secret `ALLOWED_ORIGINS` (cách nhau bằng dấu phẩy), ví dụ `https://kho.example.com,null`
(`null` = mở app từ file://). Không đặt thì mọi nơi gọi được, nhưng vẫn bắt buộc token của root / admin đang hoạt động.
Đặt: Dashboard > Edge Functions > Secrets, hoặc `supabase secrets set ALLOWED_ORIGINS=...`.

## Cách gọi từ web
```js
const { data, error } = await supabase.functions.invoke('admin-users', {
  body: { action: 'tao', email: 'a@x.com', ten: 'An', role: 'user', password: '...>=6 ký tự' },
});
// action: 'tao' | 'dat_lai_mat_khau' | 'xoa'   (xoa = khóa, không xóa thật)
// Lỗi: HTTP 4xx/5xx, thân JSON { error: 'thông báo tiếng Việt' } (đọc bằng await error.context.json()).
```
Mật khẩu tối thiểu 6 ký tự, tối đa 72 byte (Supabase Auth có cài đặt riêng "Minimum password length" trong Authentication > Sign In / Providers > Email: phải đặt từ 6 trở xuống, nếu không Auth từ chối mật khẩu ngắn). Mỗi lần gọi thành công ghi một dòng vào `nhat_ky` (do hàm SQL ghi).
`tao` với email đã có tài khoản Auth nhưng chưa có trong danh sách người dùng sẽ bị từ chối (409); chỉ người đã có dòng trong
`app_users` (kể cả đã khóa) mới được mở lại và đặt mật khẩu mới.

Khi hiển thị `mo_ta`, `ten`, `doi_tuong`, `chi_tiet` (và mọi chữ lấy từ nhật ký / danh sách người dùng), web phải dùng
`textContent` hoặc hàm escape có sẵn, KHÔNG dùng `innerHTML`.

## Nhật ký của function
Function chỉ ghi log mã lỗi và tên lỗi ngoại lệ (ví dụ `db error 42501`, `auth admin error weak_password`, `admin-users Error`),
không bao giờ ghi nội dung lỗi, thân yêu cầu hay mật khẩu.

## Kiểm tra sau khi áp dụng (cho người không làm kỹ thuật)
1. Đăng nhập bằng tài khoản chung `workingxuathang@gmail.com`: vẫn thấy dữ liệu Lệnh SX / Bàn giao / Xuất kho và lưu được.
2. Đăng nhập bằng root `thaibao06061997@gmail.com`: thấy trang quản lý người dùng và nhật ký.
3. Thêm thử một người dùng thường (mật khẩu >= 6 ký tự), đăng nhập bằng người đó ở cửa sổ khác: xem và sửa được dữ liệu,
   NHƯNG không xóa được dòng và không thấy trang quản lý.
4. Đặt lại mật khẩu người đó, đăng nhập lại bằng mật khẩu mới; sau đó bấm Khóa: người đó không đăng nhập / không thấy dữ liệu nữa.
5. Mở trang nhật ký: thấy các dòng "Thêm người dùng ...", "Đặt lại mật khẩu ...", "Khóa ...".
6. Chạy `smoke.sql` (và phần 010 ở cuối nó, chạy riêng): không có dòng nào `ok = false`.
