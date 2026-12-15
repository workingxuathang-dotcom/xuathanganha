// "Phiếu ai đang tạo thì người khác không được can thiệp": two Chrome clients, A (holder) and B, joined through their fake Realtime
// channels (pump: what one sent is delivered to the other). B must not type, paste, bulk-add or save lines into a Số PXK that A holds
// (add rows carrying it, Sửa open on one of its lines, or just issued to A), the check is repeated right before the write, the
// holder is not blocked by herself, a release or 10 idle minutes frees the phiếu. The database stays the final authority (not tested here).
import { openApp, ok, done } from './cdp.mjs';

const FAKE = `window.alert=m=>{window.lastAlert=m};Object.assign(cfg,{pxk:150});
const LSX={T0001:{ma_stt:'T0001',ten_mat_hang:'Bản mã',so_luong:12,trong_luong_rieng:'94.2'},T0002:{ma_stt:'T0002',ten_mat_hang:'B2',so_luong:1,trong_luong_rieng:'1'}};
const XK=[{id:100,version:1,loai:'GCN',ma_stt:'T0001',so_pxk:'AH26/12-160',ten_mat_hang:'Bản mã',so_luong:1}];
window.me={user:{id:'u',email:'x@x.vn'}};
window.onWrite=q=>{const w=q.ops.find(o=>['insert','upsert','update','delete'].includes(o[0]));
  if(q.t==='xuat_kho'&&w[0]==='upsert'){const seen={};
    const rows=JSON.parse(JSON.stringify([].concat(w[1]))).map(r=>{if(typeof r.so_pxk==='string'&&r.so_pxk[0]==='#'){r.so_pxk=seen[r.so_pxk]=seen[r.so_pxk]||'AH26/12-'+(cfg.pxk++);}return r;});
    return fakeWrite(q,[w[0],rows,w[2]]);}};
window.handle=function(q){const has=op=>q.ops.find(o=>o[0]===op);
  if(q.t.startsWith('rpc:'))return{data:[],error:null,count:0};
  if(q.t==='lenh_sx'&&has('filter')){return{data:[],error:null};}
  if(q.t==='lenh_sx'&&has('in'))return{data:has('in')[2].filter(m=>LSX[m]).map(m=>LSX[m]),error:null};
  if(q.t==='lenh_sx'&&has('maybeSingle')){const e=q.ops.filter(o=>o[0]==='eq').find(o=>o[1]==='ma_stt');return{data:LSX[e[2]]||null,error:null};}
  if(q.t==='xuat_kho'){const i=has('in');if(i)return{data:[],error:null};return{data:[],error:null,count:3};}
  if(q.t==='v_xuat_kho')return{data:XK,error:null,count:1};
  if(q.t==='ban_giao')return{data:[],error:null};
  return{data:[],error:null,count:0};};`;
const A = await openApp({ fake: FAKE }), B = await openApp({ fake: FAKE });
const P = '#panel-xk', NUM = 'AH26/12-150';
for (const x of [A, B]) { await x.ev(`runHooks('login',me)`); await x.ev(`rt.up()`); await x.ev(`showTab('xk')`); await x.idle(); }
// deliver what `from` broadcast to `to` (and its presence), as the server would
async function pump(from, to) {
  const sent = await from.ev(`rt.sent.splice(0)`), id = await from.ev(`collab.id`);
  for (const x of sent) if (x.name === 'kho:live') await to.ev(`rt.bcast(${JSON.stringify(x.msg.event)},${JSON.stringify(x.msg.payload)})`);
  return id;
}
const both = async () => { await pump(A, B); await pump(B, A); };
const setIn = (app, i, name, v) => app.ev(`(e=>{e.value=${JSON.stringify(v)};e.dispatchEvent(new Event('input',{bubbles:true}))})(document.querySelectorAll('${P} tr.addrow')[${i}].querySelector('[name=${name}]'))`);
const addRow = async app => { await app.ev(`document.querySelector('${P} [data-act=add]').click()`); await app.idle(); };
const status = app => app.ev(`document.querySelector('${P} .status').textContent`);
const xkWrites = app => app.ev(`writes.filter(w=>w.t==='xuat_kho').length`);
const held = app => app.ev(`[...collabHeldPxk()].join()`);
const rowErr = (app, i = 0) => app.ev(`document.querySelectorAll('${P} tr.addrow')[${i}].querySelector('.rowerr')?.textContent||''`);
const MSG = 'Phiếu ' + NUM + ' đang được x nhập, chưa thể thêm dòng vào phiếu này';
const saveBtn = (app, i = 0) => app.ev(`document.querySelectorAll('${P} tr.addrow')[${i}].querySelector('[data-row=save]').click()`);

// ----- A holds the phiếu by typing its number into an add row -----
await addRow(A);
await setIn(A, 0, 'so_pxk', NUM); await setIn(A, 0, 'ma_stt', 'T0001');
await both();
ok('B learns A holds the number (A is not blocked by her own hold)', (await held(B)) === NUM && (await held(A)) === '', [await held(B), await held(A)]);

// ----- (1) B types the same number: told at once, refused at save -----
await addRow(B); await B.idle();
await setIn(B, 0, 'ma_stt', 'T0001'); await B.idle();
await setIn(B, 0, 'so_pxk', NUM);
ok('B typing the held Số PXK: row marked, reason written next to the row, naming A', await B.ev(`document.querySelector('${P} tr.addrow').classList.contains('bad')`) && (await rowErr(B)) === MSG, await rowErr(B));
ok('...the status line (live region) says it too', (await status(B)) === MSG + '.', await status(B));
ok('...the Số PXK cell is flagged invalid', await B.ev(`document.querySelector('${P} tr.addrow [name=so_pxk]').getAttribute('aria-invalid')==='true'`));
await saveBtn(B); await B.idle();
ok('B saving the row: refused, nothing written', (await xkWrites(B)) === 0 && (await status(B)).includes('đang được x nhập, chưa thể thêm dòng vào phiếu này'), await status(B));
await setIn(B, 0, 'so_pxk', 'AH26/12-777');
ok('B changes the number: the warning goes away', !(await rowErr(B)) && !(await B.ev(`document.querySelector('${P} tr.addrow').classList.contains('bad')`)));

// ----- pasting the number -----
await B.ev(`paste('${P} tr.addrow [name=so_pxk]', ${JSON.stringify(NUM + '\n' + NUM)})`); await B.idle();
ok('B pasting the held number into 2 rows: both rows marked', (await rowErr(B, 0)) === MSG && (await rowErr(B, 1)) === MSG, [await rowErr(B, 0), await rowErr(B, 1)]);
ok('...and the status says it (it replaces the paste summary)', (await status(B)) === MSG + '.', await status(B));
await B.ev(`cancelAll('xk')`); await B.idle();

// ----- bulk dialog -----
await B.ev(`openBulk()`); await B.idle();
await B.ev(`(f=>{f.elements.so_pxk.value=${JSON.stringify(NUM)};f.elements.list.value='T0001';f.requestSubmit()})(document.querySelector('#dlg form'))`); await B.idle();
ok('bulk dialog with the held number: refused with the reason, nothing written, dialog stays', (await B.ev(`document.querySelector('#dlg .error').textContent`)) === MSG + '.' && (await xkWrites(B)) === 0 && await B.ev(`document.getElementById('dlg').open`), await B.ev(`document.querySelector('#dlg .error').textContent`));
await B.ev(`document.getElementById('dlg').close()`);

// ----- (4) the lock arrives AFTER B typed: the save-time check still blocks -----
await addRow(B);
await setIn(B, 0, 'ma_stt', 'T0001'); await setIn(B, 0, 'so_pxk', 'AH26/12-300'); await B.idle();
await B.ev(`window.__hold=new Promise(r=>{window.release=r});cfg.gate=q=>q.t==='lenh_sx'&&__hold`);
await saveBtn(B);
await A.ev(`document.querySelector('${P} tr.addrow [name=so_pxk]').value='AH26/12-300';document.querySelector('${P} tr.addrow [name=so_pxk]').dispatchEvent(new Event('input',{bubbles:true}))`);
await both();
await B.ev(`release()`); await B.idle();
ok('lock acquired by A while B was saving: B is refused right before the write, nothing written', (await xkWrites(B)) === 0 && (await status(B)).includes('đang được x nhập, chưa thể thêm dòng vào phiếu này') && (await rowErr(B)) !== '', [await status(B), await xkWrites(B)]);
ok('...and B can still edit the row (kept, not lost)', await B.ev(`!!document.querySelector('${P} tr.addrow')&&!document.querySelector('${P} tr.addrow [name=so_pxk]').readOnly`));
await B.ev(`cfg.gate=null`);

// ----- release: A cancels her row, B may save -----
await A.ev(`document.querySelector('${P} tr.addrow [data-row=cancel]').click()`); await A.idle();
await both();
ok('A cancelled her rows: the hold is released on B', (await held(B)) === '', await held(B));
await setIn(B, 0, 'so_pxk', 'AH26/12-300');
await saveBtn(B); await B.idle();
ok('B saves the number now', (await xkWrites(B)) === 1);

// ----- holder keeps full access -----
await addRow(A);
await setIn(A, 0, 'ma_stt', 'T0001'); await setIn(A, 0, 'so_pxk', 'AH26/12-400'); await A.idle();
await both();
ok('holder A: her own number is never in her own held set', (await held(A)) === '' && (await held(B)) === 'AH26/12-400', [await held(A), await held(B)]);
await saveBtn(A); await A.idle();
ok('holder A saves her own phiếu without being blocked', (await xkWrites(A)) === 1, await status(A));

// ----- Sửa open on a line of the phiếu holds it, in any sổ -----
await A.ev(`openForm('xk',state.lists.xk.rows[0])`); await A.idle();
await both();
ok('A has Sửa open on a line of AH26/12-160: B cannot add lines to it either', (await B.ev(`heldElsewhere('xk','so_pxk').has('AH26/12-160')`)) && (await B.ev(`pxkHeldMsg('AH26/12-160')`)) === 'Phiếu AH26/12-160 đang được x nhập, chưa thể thêm dòng vào phiếu này');
await A.ev(`document.getElementById('dlg').close()`); await A.idle(); await both();
ok('...closing Sửa releases it', !(await B.ev(`heldElsewhere('xk','so_pxk').has('AH26/12-160')`)));

// ----- just issued: held for a while after the save -----
await A.ev(`cancelAll('xk')`); await A.idle(); await A.ev(`rt.sent.length=0`);
await addRow(A);
await setIn(A, 0, 'ma_stt', 'T0002'); await A.idle();
await saveBtn(A); await A.idle();
const issued = await A.ev(`[...collab.fresh.keys()].join()`);
ok('A saved a new phiếu (empty Số PXK): the issued number is held by A, B sees it', /^AH26\/12-\d+$/.test(issued) && (await pump(A, B), (await B.ev(`heldElsewhere('xk','so_pxk').has(${JSON.stringify(issued)})`))), issued);
await A.ev(`collab.now=()=>Date.now()+16000;collabTouch(false)`); await both();
ok('...and let go FRESH_MS after the save', !(await B.ev(`heldElsewhere('xk','so_pxk').has(${JSON.stringify(issued)})`)));
await A.ev(`collab.now=()=>Date.now()`);

// ----- a placeholder is nobody else's to reach -----
await A.ev(`rt.sent.length=0`);
await setIn(B, 0, 'so_pxk', '#abc'); await B.idle();
ok('"#..." (a placeholder) is never announced as a held number', await B.ev(`rt.sent.every(x=>!(x.msg.event==='plock'&&String(x.msg.payload.pxk).startsWith('#')))`));
await saveBtn(B); await B.idle();
ok('...and typing one is refused (it only exists inside one save of its creator)', (await status(B)).includes('Số PXK không được bắt đầu bằng #'), await status(B));

// ----- expiry after 10 minutes without a heartbeat -----
await B.ev(`cancelAll('xk')`); await B.idle();
await A.ev(`collab.now=()=>Date.now()`);
await addRow(A);
await setIn(A, 0, 'so_pxk', 'AH26/12-500'); await both();
ok('held again', (await held(B)) === 'AH26/12-500');
await B.ev(`collab.now=()=>Date.now()+600001`);
ok('10 minutes without activity: the hold expires on B (heldElsewhere empty)', (await held(B)) === '' && (await B.ev(`heldElsewhere('xk','so_pxk').size`)) === 0);

await done();
