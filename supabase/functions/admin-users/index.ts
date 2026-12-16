// admin-users: Edge Function for the user-management page (buttons "Thêm người dùng", "Đặt lại mật khẩu", "Khóa").
// It is the only place that holds the service-role key (read from the environment, never written in a file).
// Every permission rule lives in the SQL functions of 010_nguoi_dung.sql, called here WITH THE CALLER'S JWT
// (nguoi_dung_them / nguoi_dung_doi / nguoi_dung_dat_lai_mk): root anything; admin only 'user' rows; nobody
// changes their own role / active; the last root is protected; every call writes the activity log.
// So the rules cannot drift between SQL and this file. This file only (1) checks the caller early, (2) creates /
// updates / bans the Auth user with the service role AFTER the SQL rules said yes.
//
// POST JSON { action: 'tao' | 'dat_lai_mat_khau' | 'xoa', email, ten?, role?, password? }
//   tao               add the member row, then create the Auth user. If the e-mail already has an Auth account it
//                     is only touched when it already has an app_users row (even a locked one): the new password
//                     is set and the ban lifted (re-adding a locked user). An unlisted Auth account -> 409.
//   dat_lai_mat_khau  set a new password
//   xoa               soft: active = false in app_users + Auth ban of 100 years. Never a hard delete.
// Answers { ok: true } or { error: '<Vietnamese message>' } with 400 / 401 / 403 / 404 / 409 / 502 / 500.
// Root is invisible to an admin (013_root_an.sql): for an admin caller a root e-mail answers like an unknown one
// ('dat_lai_mat_khau' / 'xoa': 404 "Không tìm thấy người dùng", the SQL says so before any Auth call) or like an unlisted Auth
// account ('tao': 409). This function returns no list and no log, so nothing else can name root. The service-role helper
// nguoi_dung_auth_id never reaches the caller: its answer only decides between those same responses.
// 'tao' by an ADMIN is stricter (admins keep the right to add users, so adding is the one way left to probe for a root e-mail): every
// refusal there is the same 403 + REFUSED text, each refused attempt is logged in nhat_ky as 'nguoi_dung_tao_bi_tu_choi' (root reads it),
// and after MAX_REFUSED refused attempts in an hour the answer is 429. Needs 013b (service_role may insert / select nhat_ky).
// NOT covered here: an admin can still call the SQL function rpc/nguoi_dung_them directly through PostgREST (accepted by the owner).
import { createClient } from 'npm:@supabase/supabase-js@2.45'; // minor version pinned: upgrade on purpose

const ROLES = ['root', 'admin', 'user'];
// 'tao' by an admin: the one answer for every refusal (it must not tell "hidden root" from "unlisted Auth account" from "refused").
const REFUSED = 'Không thể thêm tài khoản này. Kiểm tra lại email hoặc liên hệ quản trị cao nhất.';
const REFUSED_ACTION = 'nguoi_dung_tao_bi_tu_choi'; // nhat_ky.hanh_dong of a refused add by an admin (013b grants service_role insert / select)
const MAX_REFUSED = 10; // per admin per hour
// A login name (tên đăng nhập) without a real e-mail arrives from the web app as name@kho.local (LOGIN_DOMAIN in web/core.js): it is an
// ordinary e-mail-shaped id for Auth and passes this check and the SQL checks unchanged. The suffix lives only in the client.
const EMAIL_RE = /^[^@\s]+@[^@\s]+\.[^@\s]+$/;
// ALLOWED_ORIGINS = comma separated list, e.g. "https://kho.example.com,null" ("null" = the app opened from file://).
// Not set: any origin may call, which is safe here because every request still needs a valid JWT of an
// active root / admin (no cookies are used).
const ALLOWED = (Deno.env.get('ALLOWED_ORIGINS') ?? '').split(',').map((s) => s.trim()).filter(Boolean);

function cors(origin: string | null): Record<string, string> {
  const h: Record<string, string> = {
    'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Max-Age': '86400',
    Vary: 'Origin',
  };
  if (ALLOWED.length === 0) h['Access-Control-Allow-Origin'] = '*';
  else if (origin && ALLOWED.includes(origin)) h['Access-Control-Allow-Origin'] = origin;
  return h;
}

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}
function fail(status: number, message: string): never {
  throw new HttpError(status, message);
}

// SQLSTATEs raised by 010_nguoi_dung.sql; their messages are already Vietnamese.
const DB_STATUS: Record<string, number> = { '42501': 403, '22023': 400, '23505': 409, 'P0002': 404, 'ND001': 409, 'ND002': 409 };
function dbFail(e: { code?: string; message?: string }): never {
  const status = DB_STATUS[e.code ?? ''];
  if (status) fail(status, e.message ?? 'Không thực hiện được');
  console.error('db error', e.code);
  fail(500, 'Lỗi hệ thống, thử lại sau');
}
function authFail(e: { code?: string }): never {
  if (e.code === 'weak_password') fail(400, 'Mật khẩu bị từ chối (quá yếu hoặc đã bị lộ). Hãy chọn mật khẩu khác.');
  console.error('auth admin error', e.code);
  fail(502, 'Không cập nhật được tài khoản đăng nhập. Thử lại sau.');
}

function checkPassword(p: unknown): string {
  // 72 bytes: the limit of bcrypt, which Supabase Auth uses
  if (typeof p !== 'string' || p.length < 6 || new TextEncoder().encode(p).length > 72) {
    fail(400, 'Mật khẩu phải từ 6 ký tự (tối đa 72 byte)');
  }
  return p;
}

async function run(req: Request): Promise<Record<string, unknown>> {
  if (req.method !== 'POST') fail(405, 'Chỉ hỗ trợ POST');
  const url = Deno.env.get('SUPABASE_URL');
  const anon = Deno.env.get('SUPABASE_ANON_KEY');
  const service = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!url || !anon || !service) fail(500, 'Máy chủ thiếu cấu hình');

  // 1. Who is calling? Ask the database with the caller's own JWT (it validates the token, the e-mail, active).
  const authorization = req.headers.get('Authorization') ?? '';
  if (!/^Bearer\s+\S+$/i.test(authorization)) fail(401, 'Chưa đăng nhập');
  const opts = { auth: { persistSession: false, autoRefreshToken: false } };
  const caller = createClient(url!, anon!, { ...opts, global: { headers: { Authorization: authorization } } });
  const me = await caller.rpc('vai_tro_cua_toi');
  if (me.error) {
    if (me.status === 401) fail(401, 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
    fail(502, 'Không kiểm tra được quyền, thử lại sau');
  }
  if (!me.data) fail(403, 'Tài khoản không có quyền sử dụng hệ thống');
  if (me.data !== 'root' && me.data !== 'admin') fail(403, 'Không đủ quyền');

  // 2. Input.
  let body: Record<string, unknown> = {};
  try {
    body = await req.json();
  } catch {
    fail(400, 'Dữ liệu gửi lên không hợp lệ');
  }
  if (body === null || typeof body !== 'object') fail(400, 'Dữ liệu gửi lên không hợp lệ');
  const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
  if (!EMAIL_RE.test(email) || email.length > 254) fail(400, 'Email không hợp lệ');

  const admin = createClient(url!, service!, opts);
  const authId = async (): Promise<string | null> => {
    const r = await admin.rpc('nguoi_dung_auth_id', { p_email: email });
    if (r.error) dbFail(r.error);
    return (r.data as string | null) ?? null;
  };
  const doi = (active: boolean) => caller.rpc('nguoi_dung_doi', { p_email: email, p_ten: null, p_role: null, p_active: active });

  switch (body.action) {
    case 'tao': {
      const role = body.role;
      if (typeof role !== 'string' || !ROLES.includes(role)) fail(400, 'Vai trò không hợp lệ');
      const password = checkPassword(body.password);
      const ten = typeof body.ten === 'string' ? body.ten.trim().slice(0, 100) : null;
      // An Auth account that exists but is not in app_users (even as a locked row) is not ours to take over:
      // in a shared Supabase project it may belong to another app. Only a known member row may be re-activated.
      // `known` is read with the CALLER's JWT, so RLS (013_root_an.sql) hides root rows from an admin: a root e-mail
      // gets exactly this 409, the same answer as any unlisted Auth account (root must stay invisible to admins).
      // An ADMIN caller is the one who could probe "is this e-mail a hidden root?" by adding it (owner decision: admins keep the right
      // to add users). So for an admin: every refusal of this path (unlisted Auth account, SQL refusal 42501) is ONE answer, 403 + REFUSED,
      // the attempt is written to nhat_ky (root reads it) and an admin gets at most MAX_REFUSED refused attempts per hour.
      const isAdmin = me.data === 'admin';
      let who = { id: '', email: '' };
      if (isAdmin) {
        const u = await caller.auth.getUser(authorization.replace(/^Bearer\s+/i, ''));
        if (u.error || !u.data.user || !u.data.user.email) fail(401, 'Phiên đăng nhập không hợp lệ hoặc đã hết hạn');
        who = { id: u.data.user.id, email: u.data.user.email.toLowerCase() };
        const n = await admin.from('nhat_ky').select('id', { count: 'exact', head: true }).eq('email', who.email)
          .eq('hanh_dong', REFUSED_ACTION).gte('at', new Date(Date.now() - 3600_000).toISOString());
        if (n.error) { console.error('throttle count', n.error.code); fail(500, 'Lỗi hệ thống, thử lại sau'); }
        if ((n.count ?? 0) >= MAX_REFUSED) fail(429, 'Thử quá nhiều lần, hãy đợi 1 giờ');
      }
      const refuse = async (why: string): Promise<never> => { // log first: no log row, no answer (fail closed)
        const w = await admin.from('nhat_ky').insert({ uid: who.id, email: who.email, hanh_dong: REFUSED_ACTION, doi_tuong: email, chi_tiet: { ly_do_noi_bo: why } });
        if (w.error) { console.error('refused log', w.error.code); fail(500, 'Lỗi hệ thống, thử lại sau'); }
        fail(403, REFUSED);
      };
      const id = await authId();
      if (id) {
        const known = await caller.from('app_users').select('email').eq('email', email).maybeSingle();
        if (known.error) dbFail(known.error);
        if (!known.data) {
          if (isAdmin) await refuse('auth_chua_co_trong_danh_sach'); // also what a hidden root e-mail looks like to an admin
          fail(409, 'Email này đã có tài khoản đăng nhập từ trước nhưng chưa nằm trong danh sách người dùng của ứng dụng. Nhờ người quản trị kỹ thuật xử lý.');
        }
      }
      const added = await caller.rpc('nguoi_dung_them', { p_email: email, p_ten: ten, p_role: role }); // rules + log
      if (added.error) {
        if (isAdmin && added.error.code === '42501') await refuse('sql_khong_du_quyen'); // root row, or more than 'user' asked
        dbFail(added.error);
      }
      try {
        const r = id
          ? await admin.auth.admin.updateUserById(id, { password, email_confirm: true, ban_duration: 'none' })
          : await admin.auth.admin.createUser({ email, password, email_confirm: true });
        if (r.error) throw r.error;
      } catch (e) {
        // undo: no member row without a way to sign in; the same "tao" can be retried
        const undo = await doi(false);
        if (undo.error) console.error('undo failed', undo.error.code);
        authFail(e as { code?: string });
      }
      return { ok: true };
    }
    case 'dat_lai_mat_khau': {
      const password = checkPassword(body.password);
      const ok = await caller.rpc('nguoi_dung_dat_lai_mk', { p_email: email }); // rules + log
      if (ok.error) dbFail(ok.error);
      const id = await authId();
      if (!id) fail(404, 'Người dùng chưa có tài khoản đăng nhập');
      const r = await admin.auth.admin.updateUserById(id, { password });
      if (r.error) authFail(r.error);
      return { ok: true };
    }
    case 'xoa': {
      const locked = await doi(false); // rules + log; the app stops serving this user at once
      if (locked.error) dbFail(locked.error);
      const id = await authId();
      if (id) {
        const r = await admin.auth.admin.updateUserById(id, { ban_duration: '876000h' });
        if (r.error) fail(502, 'Đã khóa trong hệ thống nhưng chưa khóa được đăng nhập. Hãy thử lại.');
      }
      return { ok: true };
    }
    default:
      fail(400, 'Hành động không hợp lệ');
  }
}

Deno.serve(async (req) => {
  const base = cors(req.headers.get('Origin'));
  if (req.method === 'OPTIONS') return new Response(null, { status: 204, headers: base });
  const reply = (status: number, payload: unknown) =>
    new Response(JSON.stringify(payload), { status, headers: { ...base, 'Content-Type': 'application/json' } });
  try {
    return reply(200, await run(req));
  } catch (e) {
    if (e instanceof HttpError) return reply(e.status, { error: e.message });
    console.error('admin-users', (e as Error)?.name); // name only: never log message / body (password)
    return reply(500, { error: 'Lỗi hệ thống, thử lại sau' });
  }
});
