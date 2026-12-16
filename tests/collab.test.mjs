// Multi-user collaboration (web/collab.js) against a fake Realtime channel (cdp.mjs: rt.*): presence strip, focus outline,
// Sửa row lock (blocks Sửa / Xóa, 10-minute release on a moved clock), live refresh on db events, add-row counter,
// presence throttle, typed values travel ONLY in 'cells' messages (never in presence, lock, res, act, focus), and the app still works when realtime fails or is missing.
import { openApp, ok, done, sleep } from './cdp.mjs';

// The account has a role now (window.role, 'admin' unless a test changes it): collab.js sends nothing until admin.js knows the role,
// because root must never announce itself under its own e-mail (see the "root is invisible" section below).
const INIT = `window.ver='A';window.alert=m=>{window.lastAlert=m};window.role='admin';
window.handle=q=>{const rows=[11,12,13].map((id,i)=>({id,version:id===12?ver.charCodeAt(0):1,loai:'GCN',so_pxk:id===13?'':'PXK-1',ma_stt:'T000'+(i+1),so_lenh_sx:ver+id,so_luong:1}));
  if(q.t==='rpc:vai_tro_cua_toi')return{data:window.role,error:null};
  return q.t==='lenh_sx'||q.t.startsWith('v_')?{data:rows,error:null,count:3}:{data:[],error:null,count:0};};
window.me={user:{id:'u',email:'an@x.vn'}};`;
const app = await openApp({ fake: INIT });
const { ev, idle, waitFor, key } = app;
const colorOf = async email => ev(`(()=>{const e=document.createElement('i');e.style.color=collabColor(${JSON.stringify(email)});document.body.append(e);const c=getComputedStyle(e).color;e.remove();return c})()`);
const row = id => `document.querySelector('#panel-lsx tr[data-id="${id}"]')`;
const peer = (extra = {}) => ({ email: 'binh@x.vn', tab: 'lsx', loai: 'GCN', adds: { lsx: 0, bg: 0, xk: 0 }, locks: [], ...extra });
const lastTrack = () => ev(`rt.tracked[rt.tracked.length-1]&&rt.tracked[rt.tracked.length-1].payload`);

// ----- start -----
await ev(`runHooks('login',me)`);
await idle(); // the role (admin) arrives; collab.js announces nothing before that
ok('login hook opens private channels kho:presence and kho:live', await ev(`rt.made.join()==='kho:presence,kho:live'&&rt.chs['kho:presence'].opts.config.private===true&&rt.chs['kho:live'].opts.config.private===true`));
ok('status dot is "wait" until both channels are subscribed', (await ev(`document.querySelector('#cx-dot').dataset.s`)) === 'wait');
await ev(`rt.up()`);
ok('both subscribed: dot "ok" and my presence tracked once (email, tab, loai, add counts, locks)', (await ev(`document.querySelector('#cx-dot').dataset.s`)) === 'ok' && (await ev(`rt.tracked.length`)) === 1
  && JSON.stringify(await lastTrack()) === JSON.stringify({ email: 'an@x.vn', tab: 'lsx', loai: 'GCN', adds: { lsx: 0, bg: 0, xk: 0 }, locks: [], pxks: [] }), await lastTrack());

// ----- presence strip -----
await ev(`rt.peers({me1:${JSON.stringify(peer({ email: 'an@x.vn' }))},p1:${JSON.stringify(peer({ email: 'bình@x.vn' }))},p2:${JSON.stringify(peer({ email: '"><b id=pwn>@evil' }))}})`);
const strip = () => ev(`[...document.querySelectorAll('#cx-strip .cx-av')].map(a=>a.textContent+'|'+a.title+'|'+a.style.getPropertyValue('--cx'))`);
const s1 = await strip();
ok('strip: one avatar per person (initial letter), title = email, colour from the email', s1.length === 3 && s1.some(x => x.startsWith('B|bình@x.vn|')) && s1.some(x => x.startsWith('A|an@x.vn (bạn)|'))
  && new Set(s1.map(x => x.split('|')[2])).size === 3, s1);
ok('strip: a hostile e-mail is plain text, no element is created from it', await ev(`!document.querySelector('#pwn')&&document.querySelectorAll('#cx-strip b').length===0`));
ok('the first presence sync after login is silent (nobody "vừa vào" for people already there)', !(await ev(`document.getElementById('cx-live').textContent`)).includes('vừa vào'));
await ev(`rt.peers({p1:${JSON.stringify(peer({ email: 'bình@x.vn' }))}})`);
ok('strip: me first; a peer that leaves disappears', (await strip()).length === 2 && !(await strip()).some(x => x.includes('evil')));

const cell = (id, c) => `${row(id)}.cells[${c + 1}]`;
// ----- other people's selection: outline + name flag (Google Sheets style) -----
const sel = () => ev(`[...document.querySelectorAll('#panel-lsx .cx-sel')].map(e=>{const r=e.getBoundingClientRect(),f=e.querySelector('.cx-flag').getBoundingClientRect(),s=getComputedStyle(e);return{l:r.left,t:r.top,w:r.width,h:r.height,fl:f.left,fb:f.bottom,flag:e.querySelector('.cx-flag').textContent,flagBg:getComputedStyle(e.querySelector('.cx-flag')).backgroundColor,border:s.borderTopColor,bw:parseFloat(s.borderTopWidth),z:s.zIndex,pos:s.position,inWrap:e.parentElement.classList.contains('table-wrap')}})`);
const rect = id => c => ev(`(r=>({l:r.left,t:r.top,w:r.width,h:r.height}))(${cell(id, c)}.getBoundingClientRect())`);
const near = (a, b) => Math.abs(a - b) <= 2;
await ev(`rt.peers({p1:${JSON.stringify(peer({ email: 'bình@x.vn' }))},p2:${JSON.stringify(peer({ email: 'chi@x.vn' }))}})`);
await ev(`rt.bcast('focus',{id:'p1',tab:'lsx',loai:'GCN',rid:12,c:3,rid2:12,c2:3})`);
const col = await colorOf('bình@x.vn');
let [b1] = await sel(), c12 = await rect(12)(3);
ok('remote cell: a 2px outline box over exactly that cell, in the user colour', b1 && near(b1.l, c12.l) && near(b1.t, c12.t) && near(b1.w, c12.w) && near(b1.h, c12.h) && b1.bw === 2 && b1.border === col && b1.pos === 'absolute', [b1, c12]);
ok('...with a name flag (e-mail before @) in the user colour, white text, on the top-left corner', b1.flag === 'bình' && b1.flagBg === col && near(b1.fl, b1.l) && near(b1.fb, b1.t) && (await ev(`getComputedStyle(document.querySelector('.cx-flag')).color`)) === 'rgb(255, 255, 255)', b1);
ok('...inside the table scroller, below the sticky header (z-index lower)', b1.inWrap && (await ev(`getComputedStyle(document.querySelector('#panel-lsx .table-wrap')).overflow`)) === 'auto' && +b1.z < +(await ev(`getComputedStyle(document.querySelector('#panel-lsx th')).zIndex`)));
await ev(`rt.bcast('focus',{id:'p1',tab:'lsx',loai:'GCN',rid:11,c:3,rid2:11,c2:3})`);
ok('a flag on the first row lies in the sticky header band, which is drawn above it (th z-index 1 > box 0)', await ev(`(f=>{const r=f.getBoundingClientRect(),th=document.querySelector('#panel-lsx th').getBoundingClientRect();return r.top>=th.top&&r.bottom<=th.bottom+1&&getComputedStyle(document.querySelector('#panel-lsx th')).position==='sticky'&&+getComputedStyle(f.parentElement).zIndex<+getComputedStyle(document.querySelector('#panel-lsx th')).zIndex})(document.querySelector('#panel-lsx .cx-flag'))`));
await ev(`rt.bcast('focus',{id:'p1',tab:'lsx',loai:'GCN',rid:12,c:3,rid2:13,c2:5})`);
[b1] = await sel(); const ra = await rect(12)(3), rb = await rect(13)(5);
ok('a range: one box from corner cell to corner cell', near(b1.l, ra.l) && near(b1.t, ra.t) && near(b1.l + b1.w, rb.l + rb.w) && near(b1.t + b1.h, rb.t + rb.h), [b1, ra, rb]);
await ev(`(w=>{w.style.minHeight='0';w.style.maxHeight='75px';w.scrollTop=0})(document.querySelector('#panel-lsx .table-wrap'))`);
await ev(`rt.bcast('focus',{id:'p1',tab:'lsx',loai:'GCN',rid:13,c:3,rid2:13,c2:3})`);
const off0 = await ev(`(o=>[o.getBoundingClientRect().top-${cell(13, 3)}.getBoundingClientRect().top,o.getBoundingClientRect().left-${cell(13, 3)}.getBoundingClientRect().left])(document.querySelector('#panel-lsx .cx-sel'))`);
await ev(`document.querySelector('#panel-lsx .table-wrap').scrollTop=30;document.querySelector('#panel-lsx .table-wrap').scrollLeft=0`);
const off1 = await ev(`(o=>[o.getBoundingClientRect().top-${cell(13, 3)}.getBoundingClientRect().top,o.getBoundingClientRect().left-${cell(13, 3)}.getBoundingClientRect().left])(document.querySelector('#panel-lsx .cx-sel'))`);
ok('scrolling the table: the box stays on its cell (it scrolls with the rows, clipped by the scroller)', (await ev(`document.querySelector('#panel-lsx .table-wrap').scrollTop`)) > 0 && near(off0[0], off1[0]) && near(off0[1], off1[1]), [off0, off1]);
await ev(`(w=>{w.style.minHeight='';w.style.maxHeight='';w.scrollTop=0})(document.querySelector('#panel-lsx .table-wrap'))`);
await ev(`rt.bcast('focus',{id:'p1',tab:'lsx',loai:'GCN',rid:12,c:3,rid2:12,c2:3});rt.bcast('focus',{id:'p2',tab:'lsx',loai:'GCN',rid:12,c:3,rid2:12,c2:3})`);
const two = await sel();
ok('two people on the same cell: both outlines show (different boxes, their own colours and names)', two.length === 2 && two[0].border !== two[1].border && two[0].flag !== two[1].flag && (two[0].w !== two[1].w || two[0].l !== two[1].l), two);
await ev(`rt.bcast('focus',{id:'p2',tab:null,loai:'GCN',rid:null,c:null})`);
ok('a person who clears their selection loses their outline', (await sel()).length === 1);
await ev(`rt.bcast('focus',{id:'p1',tab:'bg',loai:'GCN',rid:12,c:3})`);
ok('a selection on another tab draws nothing here', (await sel()).length === 0);
await ev(`rt.bcast('focus',{id:'p1',tab:'lsx',loai:'XCT',rid:12,c:3})`);
ok('...nor one in another sổ', (await sel()).length === 0);
await ev(`rt.bcast('focus',{id:'p1',tab:'lsx',loai:'GCN',rid:12,c:3})`);
await ev(`rt.peers({p2:${JSON.stringify(peer({ email: 'chi@x.vn' }))}})`);
ok('a person who goes offline loses their outline', (await sel()).length === 0);
ok('outline colours: not the blues of the UI, saturated, and >= 3:1 on white, the zebra row and the selected-cell blue', await ev(`(()=>{const lum=c=>{const [r,g,b]=c.match(/\\d+/g).slice(0,3).map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4});return .2126*r+.7152*g+.0722*b};
  const ratio=(a,b)=>{const x=lum(a),y=lum(b);return (Math.max(x,y)+.05)/(Math.min(x,y)+.05)};
  return Array.from({length:60},(_,i)=>'user'+i+'@x.vn').every(e=>{const h=collabColor(e),m=/hsl\\((\\d+),(\\d+)%/.exec(h),e2=document.createElement('i');e2.style.color=h;document.body.append(e2);const c=getComputedStyle(e2).color;e2.remove();
    return (+m[1]<190||+m[1]>250)&&+m[2]>=60&&['rgb(255, 255, 255)','rgb(246, 248, 250)','rgb(207, 224, 245)'].every(bg=>ratio(c,bg)>=3)&&ratio(c,'rgb(255, 255, 255)')>=4.5})})()`));

// ----- my own selection is sent (coordinates only), throttled to ~150 ms, cleared when I leave -----
const focusMsgs = () => ev(`rt.sent.filter(x=>x.msg.event==='focus').map(x=>x.msg.payload)`);
const md = (id, c, shift = false) => ev(`document.querySelector('#panel-lsx tr[data-id="${id}"]').cells[${c + 1}].dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0,shiftKey:${shift}}));document.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));0`);
await ev(`rt.sent.length=0;collab.lastSel=-1e12`);
await md(13, 2);
ok('my selection is sent at once (in the same task as the click, so well inside 300 ms; SEL_MS is the only delay)', await ev(`rt.sent.some(x=>x.msg.event==='focus'&&x.msg.payload.rid===13)&&collab.SEL_MS<=150`));
ok('it carries only {id, tab, loai, rid, c, rid2, c2}: row ids and column numbers', await ev(`(m=>JSON.stringify(Object.keys(m).sort())===JSON.stringify(['c','c2','id','loai','rid','rid2','tab'])&&m.tab==='lsx'&&m.rid===13&&m.c===2&&m.rid2===13&&m.c2===2)(rt.sent.filter(x=>x.msg.event==='focus').pop().msg.payload)`));
await ev(`rt.sent.length=0`);
// the whole burst inside one task, so how slow the machine is cannot spread it over several 150 ms windows
await ev(`(()=>{const md=(id,c,shift)=>{document.querySelector('#panel-lsx tr[data-id="'+id+'"]').cells[c+1].dispatchEvent(new MouseEvent('mousedown',{bubbles:true,button:0,shiftKey:shift}));document.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}))};
  md(11,0,false);for(let i=0;i<8;i++)md(i%2?12:13,i%4,true);md(12,4,true)})()`);
await waitFor(`rt.sent.some(x=>x.msg.event==='focus'&&x.msg.payload.rid2===12&&x.msg.payload.c2===4)`, 5000);
const burst = await focusMsgs();
ok('a burst of selection changes is throttled (a leading and a trailing send) and the last one wins; a Shift range sends both corners', burst.length <= 2 && burst.at(-1).rid === 11 && burst.at(-1).c === 0 && burst.at(-1).rid2 === 12 && burst.at(-1).c2 === 4, burst);
ok('presence is still tracked only every 7.5 s (selection goes by broadcast, not presence)', (await ev(`collab.TRACK_MS`)) === 7500 && (await ev(`rt.tracked.every(x=>!('rid' in x.payload))`)));
await ev(`rt.sent.length=0;showTab('bg')`);
ok('leaving the tab clears my selection for the others (rid null)', await ev(`rt.sent.some(x=>x.msg.event==='focus'&&x.msg.payload.rid===null)`));
await ev(`showTab('lsx')`);

// ----- the keyboard moves my selection too (Google Sheets style), same message -----
await ev(`document.getElementById('app').inert=false`); // this file never gives the fake account a role, so admin.js keeps the app inert: real focus needs it live
const lastFocus = () => ev(`rt.sent.filter(x=>x.msg.event==='focus').pop()?.msg.payload`);
const press = async (k, mods = 0) => { // let an earlier throttled send (a click's trailing timer) finish first, or it would eat this key's leading send
  await waitFor(`!collab.selT`); await ev(`rt.sent.length=0;collab.lastSel=-1e12`); await key(k, mods);
  await waitFor(`rt.sent.some(x=>x.msg.event==='focus')`, 3000).catch(() => { }); await sleep(200); await waitFor(`!collab.selT`).catch(() => { }); return lastFocus(); };
const ncols = await ev(`gridOf('lsx').cols.length`);
const at = (m, rid, c, rid2 = rid, c2 = c) => m && m.tab === 'lsx' && m.rid === rid && m.c === c && m.rid2 === rid2 && m.c2 === c2;
await md(12, 1);
let m = await press('ArrowDown');
ok('ArrowDown: selection moves to the next row and is sent (ids and columns only)', at(m, 13, 1) && JSON.stringify(Object.keys(m).sort()) === JSON.stringify(['c', 'c2', 'id', 'loai', 'rid', 'rid2', 'tab']), m);
ok('...and the cell is painted here', await ev(`${cell(13, 1)}.classList.contains('sel')&&!${cell(12, 1)}.classList.contains('sel')`));
ok('ArrowUp', at(await press('ArrowUp'), 12, 1));
ok('ArrowRight', at(await press('ArrowRight'), 12, 2));
ok('ArrowLeft', at(await press('ArrowLeft'), 12, 1));
ok('Tab: next cell', at(await press('Tab'), 12, 2));
ok('Shift+Tab: previous cell', at(await press('Tab', 8), 12, 1));
ok('Enter: down', at(await press('Enter'), 13, 1));
ok('Shift+Enter: up', at(await press('Enter', 8), 12, 1));
ok('Home: first column', at(await press('Home'), 12, 0));
ok('End: last column', at(await press('End'), 12, ncols - 1));
ok('PageUp: first row of the page', at(await press('PageUp'), 11, ncols - 1));
ok('PageDown: last row', at(await press('PageDown'), 13, ncols - 1));
await md(11, 2);
ok('Shift+ArrowDown: the block grows from the anchor, both corners are sent', at(await press('ArrowDown', 8), 11, 2, 12, 2));
ok('Shift+ArrowRight: the far corner moves on', at(await press('ArrowRight', 8), 11, 2, 12, 3));
ok('a plain arrow after a range: one cell again', (m => m && m.rid === m.rid2 && m.c === m.c2)(await press('ArrowDown')));
ok('PageDown from there: the last row, the same column (no move past the end)', at(await press('PageDown'), 13, 2));
await md(13, ncols - 1);
ok('Tab on the very last cell is left to the browser (the keyboard can leave the table)', await ev(`(e=>{document.body.dispatchEvent(e);return !e.defaultPrevented})(new KeyboardEvent('keydown',{key:'Tab',bubbles:true,cancelable:true}))`));
await md(11, 0);
ok('Shift+Tab on the very first cell is left to the browser too', await ev(`(e=>{document.body.dispatchEvent(e);return !e.defaultPrevented})(new KeyboardEvent('keydown',{key:'Tab',shiftKey:true,bubbles:true,cancelable:true}))`));
// a burst of key presses inside one task: throttled like the mouse, the last position wins
await md(11, 0);
await ev(`rt.sent.length=0;collab.lastSel=-1e12;(()=>{for(let i=0;i<6;i++)document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true,cancelable:true}))})()`);
await waitFor(`rt.sent.some(x=>x.msg.event==='focus'&&x.msg.payload.c===6)`, 5000);
const kb = await ev(`rt.sent.filter(x=>x.msg.event==='focus').map(x=>x.msg.payload)`);
ok('a burst of key presses is throttled (<= 2 messages) and the last one wins', kb.length <= 2 && kb.at(-1).c === 6 && kb.at(-1).rid === 11, kb);
// no selection and the table focused: an arrow starts at the first cell
await ev(`clearSel();document.querySelector('#panel-lsx .table-wrap').focus()`);
ok('table focused, nothing selected: ArrowDown starts at the first cell and tells the others', at(await press('ArrowDown'), 11, 0));
// add rows: moving the keyboard focus into one ends my block for the others (an unsaved row has no row id to show)
await ev(`document.activeElement.blur()`);
await md(12, 1);
await ev(`rt.sent.length=0;collab.lastSel=-1e12;document.querySelector('#panel-lsx [data-act=add]').click()`);
await waitFor(`document.querySelector('#panel-lsx tr.addrow input')`);
ok('focus goes into an add row: my selection is cleared for the others (rid null), also here', await ev(`document.activeElement.closest('tr.addrow')&&!cellSel.a&&rt.sent.some(x=>x.msg.event==='focus'&&x.msg.payload.rid===null)`));
await ev(`rt.sent.length=0;collab.lastSel=-1e12`); await key('ArrowDown'); await key('Tab');
ok('keys inside the add row never select list cells nor send a row id', await ev(`!cellSel.a&&rt.sent.filter(x=>x.msg.event==='focus').every(x=>x.msg.payload.rid===null)`));
await ev(`cancelAll('lsx')`); await idle();

// ----- row lock -----
const btns = id => ev(`[...${row(id)}.querySelectorAll('button')].map(b=>b.disabled)`);
await ev(`rt.bcast('lock',{id:'p1',email:'bình@x.vn',tab:'lsx',rid:12,on:true})`);
ok('lock: Sửa and Xóa of that row are disabled, other rows are not', JSON.stringify(await btns(12)) === '[true,true]' && JSON.stringify(await btns(11)) === '[false,false]');
ok('lock: the row shows who holds it', await ev(`${row(12)}.classList.contains('cx-locked')&&${row(12)}.querySelector('button').title.includes('bình@x.vn')`));
await ev(`openForm('lsx',state.lists.lsx.rows[1])`);
ok('lock: openForm on the locked row does nothing (no dialog)', !(await ev(`document.getElementById('dlg').open`)));
await ev(`writes.length=0;delRow('lsx',state.lists.lsx.rows[1])`); await idle();
ok('lock: delRow on the locked row sends no delete', (await ev(`writes.length`)) === 0 && (await ev(`confirmCalls`)) === 0);
await ev(`rt.bcast('lock',{id:'p1',tab:'lsx',rid:12,on:false})`);
ok('unlock: buttons work again', JSON.stringify(await btns(12)) === '[false,false]' && !(await ev(`${row(12)}.classList.contains('cx-locked')`)));
await ev(`rt.sent.length=0;${row(12)}.querySelector('[data-act=edit]').click()`);
ok('my Sửa opens and broadcasts lock {tab, rid, on:true}', (await ev(`document.getElementById('dlg').open`)) && await ev(`rt.sent.some(x=>x.msg.event==='lock'&&x.msg.payload.tab==='lsx'&&x.msg.payload.rid===12&&x.msg.payload.on===true)`));
ok('my lock is in my next presence (for people joining later)', await ev(`JSON.stringify(collabState().locks)===JSON.stringify([{t:'lsx',id:12}])`));
await ev(`rt.sent.length=0;document.getElementById('dlg').close()`);
await waitFor(`collabState().locks.length===0`);
ok('closing the Sửa dialog releases the lock (broadcast on:false)', await ev(`rt.sent.some(x=>x.msg.event==='lock'&&x.msg.payload.rid===12&&x.msg.payload.on===false)&&collabState().locks.length===0`));

// ----- 10 minute release (clock moved) -----
await ev(`rt.bcast('lock',{id:'p1',tab:'lsx',rid:13,on:true})`);
await ev(`window.__real=collab.now;collab.now=()=>__real()+9*60000;collab.sweep()`);
ok('lock still held after 9 minutes', JSON.stringify(await btns(13)) === '[true,true]');
await ev(`collab.now=()=>__real()+11*60000;collab.sweep()`);
ok('lock gone after 11 minutes without a refresh', JSON.stringify(await btns(13)) === '[false,false]');
await ev(`collab.now=__real;rt.sent.length=0;${row(11)}.querySelector('[data-act=edit]').click()`);
await ev(`collab.now=()=>__real()+11*60000;collab.sweep()`);
ok('my own idle Sửa lock is released after 10 minutes (broadcast on:false)', await ev(`rt.sent.some(x=>x.msg.event==='lock'&&x.msg.payload.rid===11&&x.msg.payload.on===false)&&collabState().locks.length===0`));
await ev(`collab.now=__real;document.getElementById('dlg').close()`);

// ----- live refresh -----
await ev(`qlog.length=0;ver='B';for(let i=0;i<5;i++)rt.bcast('db',{t:'lenh_sx',op:'UPDATE',loai:'GCN'})`);
await waitFor(`${row(12)}.cells[1].textContent==='B12'`);
await idle();
ok('db event for this sổ: visible list reloaded, once for a burst of 5 events', (await ev(`qlog.filter(x=>x.startsWith('lenh_sx:')||x.startsWith('v_')).length`)) === 1, await ev(`qlog`));
await ev(`qlog.length=0;ver='C';rt.bcast('db',{t:'lenh_sx',op:'UPDATE',loai:'XCT'})`); await sleep(1500); await idle();
ok('db event for another sổ: no reload', (await ev(`qlog.length`)) === 0 && (await ev(`${row(12)}.cells[1].textContent`)) === 'B12');
await ev(`addRow('lsx');(i=>{i.value='SECRET-TYPING';i.dispatchEvent(new Event('input',{bubbles:true}))})(document.querySelector('#panel-lsx tr.addrow [name=ma_stt]'));ver='D';rt.bcast('db',{t:'lenh_sx',op:'INSERT',loai:'GCN'})`);
await waitFor(`${row(12)}.cells[1].textContent==='D12'`);
ok('live refresh keeps the rows being typed', (await ev(`document.querySelector('#panel-lsx tr.addrow [name=ma_stt]').value`)) === 'SECRET-TYPING');
await ev(`qlog.length=0;ver='E';openForm('lsx',state.lists.lsx.rows[0]);rt.bcast('db',{t:'lenh_sx',op:'UPDATE',loai:'GCN'})`); await sleep(1500); await idle();
ok('live refresh waits while a Sửa dialog is open', (await ev(`qlog.length`)) === 0);
await ev(`document.getElementById('dlg').close()`);
await waitFor(`${row(12)}.cells[1].textContent==='E12'`);
ok('...and runs once the dialog closes', true);

// ----- add-row counter -----
const adds = () => ev(`(()=>{const e=document.querySelector('#panel-lsx .cx-adds');return e&&!e.hidden?e.textContent:null})()`);
ok('no one else typing: no counter', (await adds()) === null);
await ev(`rt.peers({p1:${JSON.stringify(peer({ adds: { lsx: 3, bg: 0, xk: 0 } }))},p2:${JSON.stringify(peer({ email: 'chi@x.vn', adds: { lsx: 2, bg: 0, xk: 0 } }))},p3:${JSON.stringify(peer({ email: 'x@x.vn', loai: 'XCT', adds: { lsx: 9, bg: 0, xk: 0 } }))}})`);
ok('others\' pending rows in this sổ: "đang nhập 5 dòng" (other sổ ignored)', (await adds()) === 'đang nhập 5 dòng', await adds());
ok('the counter is not shown on the other tabs', await ev(`(()=>{const e=document.querySelector('#panel-bg .cx-adds');return !e||e.hidden})()`));
await ev(`rt.peers({p1:${JSON.stringify(peer({ adds: { lsx: 0, bg: 0, xk: 0 } }))}})`);
ok('counter hides at 0', (await adds()) === null);
await ev(`rt.peers({p1:${JSON.stringify(peer({ adds: { lsx: 1e9, bg: -4, xk: 'x' } }))}})`);
ok('a hostile count is clamped (99 max, junk = 0)', (await adds()) === 'đang nhập 99 dòng');
await ev(`rt.peers({})`);

// ----- presence throttle + what is sent -----
await ev(`collab.lastTrack=-1e12;collabTouch()`); // pretend the last track was long ago, so the next change goes out at once
const before = await ev(`rt.tracked.length`);
await ev(`collab.lastTrack=-1e12;addRow('lsx');(i=>{i.value='SECRET-123';i.dispatchEvent(new Event('input',{bubbles:true}))})([...document.querySelectorAll('#panel-lsx tr.addrow [name=ma_stt]')].pop());
  for(let k=0;k<6;k++){showTab(k%2?'bg':'lsx');}showTab('lsx');0`);
ok('presence is tracked at most once per 7.5 s (a burst of changes sends one track)', (await ev(`rt.tracked.length`)) === before + 1 && (await ev(`collab.TRACK_MS`)) === 7500, await ev(`rt.tracked.length`));
ok('my pending add row is counted, not shown: adds.lsx === 2', (await lastTrack()).adds.lsx === 2, await lastTrack());
await ev(`openForm('lsx',state.lists.lsx.rows[0]);(f=>{f.value='SECRET-456';f.dispatchEvent(new Event('input',{bubbles:true}))})(document.querySelector('#dlg [name=so_lenh_sx]'))`);
await ev(`document.querySelector('#panel-lsx tr.addrow [name=ma_stt]').dispatchEvent(new FocusEvent('focusin',{bubbles:true}));document.getElementById('dlg').close();collab.lastTrack=-1e12;collabTouch()`);
await sleep(250); // the live 'cells' message goes out ~100 ms after typing
const wire = await ev(`JSON.stringify([rt.tracked,rt.sent.filter(x=>x.msg.event!=='cells')])`);
ok('typed values (SECRET-123 / SECRET-456) are in no track and in no broadcast except "cells"; the Sửa dialog text is never sent', !wire.includes('SECRET') && wire.length > 100 && await ev(`rt.sent.some(x=>x.msg.event==='cells'&&JSON.stringify(x.msg.payload).includes('SECRET-123'))&&!JSON.stringify(rt.sent).includes('SECRET-456')`));
await ev(`document.querySelectorAll('#panel-lsx tr.addrow').forEach(dropRow);0`);

// ----- a row another user saved flashes in their colour -----
const flashed = () => ev(`[...document.querySelectorAll('#panel-lsx tr.cx-flash')].map(t=>t.dataset.id+'|'+t.style.getPropertyValue('--cx')+'|'+getComputedStyle(t.cells[1]).animationName)`);
await waitFor(`!document.querySelector('#panel-lsx tr.cx-flash')`, 4000);
await ev(`rt.peers({p1:${JSON.stringify(peer({ email: 'bình@x.vn' }))}});rt.bcast('lock',{id:'p1',tab:'lsx',rid:12,on:true});rt.bcast('lock',{id:'p1',tab:'lsx',rid:12,on:false});ver='F';rt.bcast('db',{t:'lenh_sx',op:'UPDATE',loai:'GCN'})`);
await waitFor(`document.querySelector('#panel-lsx tr.cx-flash')&&document.querySelector('#panel-lsx tr.cx-flash').dataset.ver==='70'`);
const fl = await flashed();
ok('after another user saved: only the changed row flashes, in that user\'s colour, with the fade animation', fl.length === 1 && fl[0] === '12|' + (await ev(`collabColor('bình@x.vn')`)) + '|cxflash', fl);
await waitFor(`!document.querySelector('#panel-lsx tr.cx-flash')`, 4000);
ok('...and the flash ends by itself', true);
await app.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
await ev(`rt.bcast('lock',{id:'p1',tab:'lsx',rid:12,on:true});rt.bcast('lock',{id:'p1',tab:'lsx',rid:12,on:false});ver='G';rt.bcast('db',{t:'lenh_sx',op:'UPDATE',loai:'GCN'})`);
await waitFor(`(t=>t&&t.dataset.ver==='71')(document.querySelector('#panel-lsx tr.cx-flash'))`);
ok('prefers-reduced-motion: no animation, a static marker instead', await ev(`(s=>s.animationName==='none'&&s.boxShadow!=='none')(getComputedStyle(document.querySelector('#panel-lsx tr.cx-flash td')))`));
await app.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
await waitFor(`!document.querySelector('#panel-lsx tr.cx-flash')`, 4000);
await ev(`rt.peers({})`);

// ----- the whole phiếu (Số PXK) is held, across the 3 sổ -----
await ev(`showTab('xk')`);
await waitFor(`document.querySelector('#panel-xk tr[data-id="11"]')`); await idle();
const xb = id => ev(`[...document.querySelector('#panel-xk tr[data-id="${id}"]').querySelectorAll('button[data-act=edit], button[data-act=del]')].map(b=>b.disabled)`); // Sửa / Xóa; the print icons are checked below
const badge = id => ev(`(b=>b&&b.textContent)(document.querySelector('#panel-xk tr[data-id="${id}"] .cx-badge'))`);
await ev(`rt.bcast('plock',{id:'p1',email:'bình@x.vn',pxk:'PXK-1',on:true})`);
ok('another user holds PXK-1: Sửa and Xóa are disabled on every line of that phiếu, with "đang được bình giữ"', JSON.stringify(await xb(11)) === '[true,true]' && JSON.stringify(await xb(12)) === '[true,true]' && (await badge(11)) === 'đang được bình giữ' && (await badge(12)) === 'đang được bình giữ');
ok('...but the print icons of a held phiếu stay enabled (printing is allowed for everyone)', await ev(`(b=>b.length>0&&b.every(x=>!x.disabled))([...document.querySelectorAll('#panel-xk tr[data-id="11"] .pbtn')])`));
ok('...a line of another phiếu, or with no Số PXK yet, is free', JSON.stringify(await xb(13)) === '[false,false]' && (await badge(13)) === null);
await ev(`setLoai('XCT')`); await waitFor(`document.querySelector('#panel-xk tr[data-id="11"]')`); await idle();
ok('...the same in another sổ (the PXK series is shared)', JSON.stringify(await xb(11)) === '[true,true]' && JSON.stringify(await xb(12)) === '[true,true]');
await ev(`setLoai('GCN')`); await waitFor(`document.querySelector('#panel-xk tr[data-id="11"]')`); await idle();
await ev(`writes.length=0;confirmCalls=0;openForm('xk',state.lists.xk.rows[0]);delRow('xk',state.lists.xk.rows[1])`); await idle();
ok('checked again at click time: openForm / delRow on a held line do nothing', !(await ev(`document.getElementById('dlg').open`)) && (await ev(`writes.length+confirmCalls`)) === 0);
ok('...and a lock that arrives after the page was drawn is honoured too', await ev(`(()=>{rt.bcast('plock',{id:'p1',email:'bình@x.vn',pxk:'PXK-2',on:true});const r={...state.lists.xk.rows[2],so_pxk:'PXK-2'};openForm('xk',r);return !document.getElementById('dlg').open})()`));
await ev(`rt.bcast('plock',{id:'p1',pxk:'#abc',on:true});rt.bcast('plock',{id:'p1',pxk:'',on:true});rt.bcast('plock',{id:'p1',pxk:'PXK-2',on:false})`);
ok('a placeholder or empty Số PXK is never a phiếu lock', await ev(`collab.plocks.size===1&&collab.plocks.has('PXK-1')`));
await ev(`rt.bcast('plock',{id:'p1',pxk:'PXK-1',on:false})`);
ok('released by the holder: the lines are free again', JSON.stringify(await xb(11)) === '[false,false]' && (await badge(11)) === null);
await ev(`rt.bcast('plock',{id:'p1',email:'bình@x.vn',pxk:'PXK-1',on:true});collab.now=()=>__real()+9*60000;collab.sweep()`);
ok('10-minute release (clock moved): still held at 9 min', JSON.stringify(await xb(11)) === '[true,true]');
await ev(`collab.now=()=>__real()+11*60000;collab.sweep()`);
ok('...free at 11 min without a refresh', JSON.stringify(await xb(11)) === '[false,false]');
await ev(`collab.now=__real;rt.bcast('plock',{id:'p1',email:'bình@x.vn',pxk:'PXK-1',on:true});rt.peers({})`);
ok('disconnect: when the holder leaves presence the phiếu is released', JSON.stringify(await xb(11)) === '[false,false]');
await ev(`rt.peers({p9:${JSON.stringify({ ...peer({ email: 'chi@x.vn' }), pxks: ['PXK-1'] })}})`);
ok('someone who joins later is told by presence which phiếu a peer holds', JSON.stringify(await xb(12)) === '[true,true]' && (await badge(12)) === 'đang được chi giữ');
await ev(`rt.peers({})`);
// holder side
await ev(`rt.sent.length=0;document.querySelector('#panel-xk tr[data-id="12"] [data-act=edit]').click()`);
const pl = () => ev(`rt.sent.filter(x=>x.msg.event==='plock').map(x=>x.msg.payload)`);
ok('my Sửa on a line announces the phiếu: {id, email, pxk, on} only, and my own lines stay usable', JSON.stringify((await pl()).at(-1).pxk) === '"PXK-1"' && (await pl()).at(-1).on === true && JSON.stringify(Object.keys((await pl()).at(-1)).sort()) === '["email","id","left","on","pxk"]'
  && JSON.stringify(await xb(11)) === '[false,false]' && await ev(`document.getElementById('dlg').open`));
ok('...my presence lists it for later joiners', await ev(`JSON.stringify(collabState().pxks)==='["PXK-1"]'`));
await ev(`rt.sent.length=0;document.getElementById('dlg').close()`);
await waitFor(`collabState().pxks.length===0`);
ok('closing the dialog (cancel or after save) releases the phiếu', (await pl()).some(x => x.pxk === 'PXK-1' && x.on === false));
await ev(`rt.sent.length=0;document.querySelector('#panel-xk tr[data-id="13"] [data-act=edit]').click()`);
ok('a line with no Số PXK is held by row only (no phiếu lock)', (await pl()).length === 0 && await ev(`rt.sent.some(x=>x.msg.event==='lock')`));
await ev(`document.getElementById('dlg').close()`);
await ev(`rt.sent.length=0;collab.lastTrack=-1e12;addRow('xk');(i=>{i.value='PXK-9';i.dispatchEvent(new Event('input',{bubbles:true}))})([...document.querySelectorAll('#panel-xk tr.addrow [name=so_pxk]')].pop());
  (i=>{i.value='SECRET-GHI';i.dispatchEvent(new Event('input',{bubbles:true}))})([...document.querySelectorAll('#panel-xk tr.addrow [name=ma_stt]')].pop())`);
ok('add rows typed into a Số PXK hold that phiếu (only the Số PXK and seconds left are sent)', JSON.stringify(await pl()) === JSON.stringify([{ id: await ev(`collab.id`), email: 'an@x.vn', pxk: 'PXK-9', on: true, left: 600 }]) && !(await ev(`JSON.stringify(rt.sent.filter(x=>x.msg.event!=='cells'))`)).includes('SECRET-GHI'), await pl());
await ev(`rt.sent.length=0;collab.now=()=>__real()+11*60000;collab.sweep()`);
ok('...and let go after 10 minutes without activity (and not taken again by the timer)', (await pl()).at(-1).pxk === 'PXK-9' && (await pl()).at(-1).on === false);
await ev(`collab.now=__real;document.querySelectorAll('#panel-xk tr.addrow').forEach(dropRow);collabTouch()`);
await ev(`showTab('lsx')`);

// ----- activity rows with a countdown (clock moved) -----
await ev(`showTab('lsx')`); await waitFor(`document.querySelector('#panel-lsx tr[data-id="11"]')`); await idle();
await ev(`window.__t0=__real();collab.now=()=>__t0+0;rt.peers({p1:${JSON.stringify(peer({ adds: { lsx: 3, bg: 0, xk: 0 } }))}})`);
const actRows = () => ev(`[...document.querySelectorAll('#panel-lsx tr.cx-act')].map(r=>r.textContent)`);
await ev(`rt.bcast('act',{id:'p1',email:'bình@x.vn',tab:'lsx',n:3,left:290})`);
ok('add rows by another user: an activity row at the top of the list, "[tên] đang nhập N dòng · còn mm:ss"', JSON.stringify(await actRows()) === JSON.stringify(['binh đang nhập 3 dòng · còn 04:50']) && await ev(`document.querySelector('#panel-lsx tbody').firstElementChild.classList.contains('cx-act')`), await actRows());
ok('...name in bold, the countdown is aria-live off, tinted with the user colour but dark text keeps AA contrast', await ev(`(()=>{const r=document.querySelector('#panel-lsx tr.cx-act'),td=r.cells[0],lum=c=>{const [a,b,d]=c.match(/\\d+/g).slice(0,3).map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4});return .2126*a+.7152*b+.0722*d},
  L=(x,y)=>{const p=lum(x),q=lum(y);return (Math.max(p,q)+.05)/(Math.min(p,q)+.05)},cs=getComputedStyle(td);
  return r.querySelector('b').textContent==='binh đang nhập'&&getComputedStyle(r.querySelector('b')).fontWeight>=600&&r.querySelector('.cx-cd').getAttribute('aria-live')==='off'&&cs.backgroundColor!=='rgb(255, 255, 255)'&&L(cs.color,cs.backgroundColor)>=4.5})()`));
ok('...it is announced once (live region), not every second', (await ev(`document.getElementById('cx-live').textContent`)) === 'binh đang nhập 3 dòng' && await ev(`document.getElementById('cx-live').getAttribute('aria-live')==='polite'&&!!collab.tickT`));
await ev(`collab.now=()=>__t0+30000;collab.tick1()`);
ok('the countdown ticks from the seconds left the holder sent plus local time: 04:50 - 30 s = 04:20', (await actRows())[0] === 'binh đang nhập 3 dòng · còn 04:20', await actRows());
await ev(`rt.bcast('act',{id:'p1',email:'bình@x.vn',tab:'lsx',n:3,left:600})`);
ok('their activity resets it to 10:00', (await actRows())[0].endsWith('còn 10:00'));
await ev(`rt.bcast('act',{id:'p1',email:'bình@x.vn',tab:'lsx',n:0,left:0})`);
ok('when they finish the row disappears at once, the timer stops, the end is announced', (await actRows()).length === 0 && (await ev(`collab.tickT`)) === null && (await ev(`document.getElementById('cx-live').textContent`)) === 'binh đã xong');
await ev(`rt.bcast('act',{id:'p1',email:'bình@x.vn',tab:'lsx',n:2,left:5})`);
await ev(`collab.now=()=>__t0+30000+6000;collab.tick1()`);
ok('at 0 the row expires by itself', (await actRows()).length === 0 && (await ev(`collab.tickT`)) === null);
await ev(`collab.now=()=>__t0+40000;rt.bcast('act',{id:'p1',email:'bình@x.vn',tab:'lsx',n:2,left:100});rt.peers({})`);
ok('someone who goes offline: their row disappears', (await actRows()).length === 0);
await ev(`rt.peers({p1:${JSON.stringify(peer({ adds: { lsx: 1, bg: 0, xk: 0 } }))}});rt.bcast('act',{id:'p1',email:'bình@x.vn',tab:'lsx',n:1,left:100});rt.bcast('act',{id:'p1',email:'bình@x.vn',tab:'lsx',n:'x',left:-5});rt.bcast('act',{id:'p1',tab:'nope',n:5,left:5})`);
ok('a bad act message is ignored or removes the row (n must be a number)', (await actRows()).length === 0 && await ev(`collab.acts.size===0`));
// a held line: tint + "đang giữ ..." row above the first held line
await ev(`rt.bcast('lock',{id:'p1',email:'bình@x.vn',tab:'lsx',rid:12,on:true,left:100})`);
ok('a row held in Sửa: "[tên] đang giữ dòng N · còn mm:ss" above it, the held line tinted', (await actRows()).join() === 'binh đang giữ dòng 2 · còn 01:40' && await ev(`document.querySelector('#panel-lsx tr[data-id="12"]').previousElementSibling.classList.contains('cx-act')&&getComputedStyle(document.querySelector('#panel-lsx tr[data-id="12"] td:nth-child(3)')).backgroundColor!=='rgb(255, 255, 255)'`), await actRows());
await ev(`rt.bcast('lock',{id:'p1',tab:'lsx',rid:12,on:false})`);
ok('released: the row is gone immediately', (await actRows()).length === 0);
await ev(`showTab('xk')`); await waitFor(`document.querySelector('#panel-xk tr[data-id="11"]')`); await idle();
await ev(`rt.bcast('plock',{id:'p1',email:'bình@x.vn',pxk:'PXK-1',on:true,left:500})`);
ok('a held phiếu: one "đang giữ phiếu PXK-1 · còn 08:20" row, above its first line only; every line tinted', await ev(`(()=>{const a=[...document.querySelectorAll('#panel-xk tr.cx-act')];return a.length===1&&a[0].textContent==='binh đang giữ phiếu PXK-1 · còn 08:20'&&a[0].nextElementSibling.dataset.id==='11'&&['11','12'].every(i=>getComputedStyle(document.querySelector('#panel-xk tr[data-id="'+i+'"] td:nth-child(3)')).backgroundColor!=='rgb(255, 255, 255)')})()`));
await ev(`collab.now=()=>__t0+40000+501000;collab.tick1()`);
ok('the hold expires at 0: row gone, lines free', await ev(`!document.querySelector('#panel-xk tr.cx-act')&&!document.querySelector('#panel-xk .cx-locked')`));
await ev(`collab.now=()=>__t0+40000;rt.bcast('plock',{id:'p1',pxk:'PXK-1',on:false});showTab('lsx')`);
// what I send
await ev(`rt.sent.length=0;collab.lastTrack=-1e12;addRow('lsx');(i=>{i.value='SECRET-JKL';i.dispatchEvent(new Event('input',{bubbles:true}))})([...document.querySelectorAll('#panel-lsx tr.addrow [name=ma_stt]')].pop())`);
const act = () => ev(`rt.sent.filter(x=>x.msg.event==='act').map(x=>x.msg.payload)`);
ok('my add rows are announced as {id, email, tab, n, left:600}: counts and seconds, nothing typed, no absolute time', JSON.stringify(Object.keys((await act())[0]).sort()) === '["email","id","left","n","tab"]' && (await act())[0].n === 1 && (await act())[0].left === 600 && !(await ev(`JSON.stringify(rt.sent.filter(x=>x.msg.event!=='cells'))`)).includes('SECRET'), await act());
await ev(`collab.now=()=>__t0+40000+25000;(i=>i.dispatchEvent(new Event('input',{bubbles:true})))(document.querySelector('#panel-lsx tr.addrow [name=ma_stt]'))`);
ok('while I keep working it is re-announced (every 20 s) with the seconds left reset', (await act()).length === 2 && (await act())[1].left === 600);
await ev(`collab.now=()=>__t0+40000+25000+300000;collab.sweep()`);
ok('five idle minutes later the countdown I would show others is 05:00 (left = 300 on the next beat)', await ev(`cxLeft(collab.amine.get('lsx').ts)===300`));
await ev(`rt.sent.length=0;collab.now=()=>__t0+40000+25000+601000;collab.sweep()`);
ok('after 10 idle minutes I let go (n:0)', (await act()).at(-1).n === 0);
await ev(`collab.now=__real;document.querySelectorAll('#panel-lsx tr.addrow').forEach(dropRow);collabTouch()`);

// ----- an open add-row area is activity from the moment it opens, typed in or not -----
await ev(`collab.now=__real;rt.sent.length=0`);
const acts2 = () => ev(`rt.sent.filter(x=>x.msg.event==='act').map(x=>x.msg.payload)`);
await ev(`state.lists.lsx.nextNum=null;document.querySelector('#panel-lsx [data-act=add]').click()`);
let a2 = await acts2();
ok('Thêm with nothing typed (only the seeded Mã STT): "act" {tab lsx, n 1, left 600} is sent at once', a2.length === 1 && a2[0].tab === 'lsx' && a2[0].n === 1 && a2[0].left === 600 && !(await ev(`document.querySelector('#panel-lsx tr.addrow').dataset.dirty`)), a2);
await waitFor(`document.querySelector('#panel-lsx tr.addrow [name=ma_stt]').value&&rt.sent.some(x=>x.msg.event==='res'&&x.msg.payload.codes.length===1)`);
ok('...the seeded code reservation is announced too (res, same moment as the code appears)', await ev(`rt.sent.filter(x=>x.msg.event==='res').pop().msg.payload.codes.length===1`));
ok('...and my presence says "đang thêm" for the online block of the others (cxDoing)', await ev(`(()=>{collab.peers.set('self',{email:'me@x.vn',tab:'lsx',loai:'GCN',adds:{}});collab.acts.set('self|lsx',{peer:'self',email:'me@x.vn',tab:'lsx',n:1,ts:collab.now()});const t=cxDoing('self');collab.peers.delete('self');collab.acts.delete('self|lsx');return t==='đang thêm 1 dòng'})()`));
await ev(`document.querySelector('#panel-lsx tr.addrow [data-row=cancel]').click()`); await idle();
a2 = await acts2();
ok('cancelling the untouched row: "act" n 0 is sent at once', a2.at(-1).n === 0 && a2.at(-1).tab === 'lsx', a2);
// a second row added: n follows
await ev(`rt.sent.length=0;document.querySelector('#panel-lsx [data-act=add]').click()`); await waitFor(`document.querySelector('#panel-lsx tr.addrow [name=ma_stt]').value`);
await ev(`document.querySelector('#panel-lsx [data-act=add]').click()`);
ok('a second row: n 2', (await acts2()).at(-1).n === 2, await acts2());
// untouched rows expire after IDLE_MS; a key press outside the add rows does not keep them alive
await ev(`rt.sent.length=0;collab.now=()=>__real()+300000;document.body.dispatchEvent(new KeyboardEvent('keydown',{key:'a',bubbles:true}))`);
await ev(`collab.now=()=>__real()+600500;collab.sweep()`);
ok('open 10 minutes, only touched outside the rows: the activity ends (n 0 sent), the rows stay for me', (await acts2()).at(-1)?.n === 0 && (await ev(`document.querySelectorAll('#panel-lsx tr.addrow').length`)) === 2, await acts2());
await ev(`rt.sent.length=0;document.querySelector('#panel-lsx tr.addrow [name=ten_ct]').dispatchEvent(new Event('focusin',{bubbles:true}));document.querySelector('#panel-lsx tr.addrow [name=ten_ct]').click()`);
ok('touching a row again announces it again (n 2)', (await acts2()).at(-1)?.n === 2, await acts2());
await ev(`collab.now=__real;document.querySelectorAll('#panel-lsx tr.addrow').forEach(dropRow);collabTouch()`);

// the receiving side: an "act" from another client is drawn on the right tab and sổ only
await ev(`rt.peers({p1:${JSON.stringify(peer({ email: 'bình@x.vn' }))},p3:${JSON.stringify(peer({ email: 'dung@x.vn', loai: 'XCT' }))}})`);
await ev(`rt.bcast('act',{id:'p1',email:'bình@x.vn',tab:'lsx',n:1,left:600});rt.bcast('act',{id:'p3',email:'dung@x.vn',tab:'lsx',n:1,left:600})`);
ok('another client with 1 untouched row: the tinted activity row "đang nhập 1 dòng" at the top of Lệnh SX, same sổ only', await ev(`(r=>r.length===1&&r[0].textContent.startsWith('bình đang nhập 1 dòng')&&r[0].style.getPropertyValue('--cx')!==''&&document.querySelectorAll('#panel-bg tr.cx-act').length===0)([...document.querySelectorAll('#panel-lsx tr.cx-act')])`));
ok('...and the sidebar block reads "đang thêm 1 dòng" for that person', await ev(`[...document.querySelectorAll('#cx-online .cx-ol-what')].some(e=>e.textContent==='đang thêm 1 dòng')`));
await ev(`rt.bcast('act',{id:'p1',email:'bình@x.vn',tab:'lsx',n:0,left:0});rt.peers({})`);

// ----- automatic Mã STT: two clients never get the same code -----
await ev(`showTab('lsx');window.__h0=window.handle;window.handle=q=>q.t==='lenh_sx'&&q.ops.some(o=>o[0]==='filter')?{data:[{ma_stt:'T1523'}],error:null}:__h0(q);rt.peers({pB:${JSON.stringify(peer({ email: 'zed@x.vn' }))},pA:${JSON.stringify(peer({ email: 'aaa@x.vn' }))}})`);
const code = () => ev(`[...document.querySelectorAll('#panel-lsx tr.addrow [name=ma_stt]')].map(i=>i.value)`);
const resMsgs = () => ev(`rt.sent.filter(x=>x.msg.event==='res').map(x=>x.msg.payload)`);
const dropAll = async () => { await ev(`document.querySelectorAll('#panel-lsx tr.addrow').forEach(dropRow);state.lists.lsx.nextNum=null;collabReserve()`); await sleep(50); };
await dropAll(); await ev(`rt.sent.length=0;addRow('lsx')`);
await waitFor(`document.querySelector('#panel-lsx tr.addrow [name=ma_stt]').value`);
ok('alone, the first add row gets the next free code (T1524) and announces it: {id, email, loai, codes}', JSON.stringify(await code()) === '["T1524"]' && await ev(`rt.sent.some(x=>x.msg.event==='res')`)); await waitFor(`rt.sent.some(x=>x.msg.event==='res')`);
ok('...the announcement has only the automatic code, nothing typed', JSON.stringify((await resMsgs()).at(-1).codes) === '["T1524"]' && JSON.stringify(Object.keys((await resMsgs()).at(-1)).sort()) === '["codes","email","id","loai"]');
await dropAll();
await ev(`rt.bcast('res',{id:'pB',email:'zed@x.vn',loai:'GCN',codes:['T1524']});rt.sent.length=0;addRow('lsx')`);
await waitFor(`document.querySelector('#panel-lsx tr.addrow [name=ma_stt]').value`);
ok('another client already holds T1524: my new row skips it and takes T1525', JSON.stringify(await code()) === '["T1525"]', await code());
await ev(`addRow('lsx')`); await waitFor(`document.querySelectorAll('#panel-lsx tr.addrow [name=ma_stt]')[1].value`);
ok('...the next one T1526 (not T1525 again, not T1524)', JSON.stringify(await code()) === '["T1525","T1526"]', await code());
await ev(`rt.bcast('res',{id:'pB',email:'zed@x.vn',loai:'XCT',codes:['T1525','T1526']})`);
ok('a reservation in another sổ does not matter', JSON.stringify(await code()) === '["T1525","T1526"]');
await dropAll(); await ev(`rt.bcast('res',{id:'pB',email:'zed@x.vn',loai:'GCN',codes:[]})`);
// forced race: both hold T1524
await ev(`state.lists.lsx.nextNum=null;addRow('lsx')`); await waitFor(`document.querySelector('#panel-lsx tr.addrow [name=ma_stt]').value==='T1524'`);
await ev(`rt.bcast('res',{id:'pB',email:'zed@x.vn',loai:'GCN',codes:['T1524']})`); await sleep(100);
ok('forced race, the other holder sorts LATER (zed > an): I keep T1524, nothing renumbers', JSON.stringify(await code()) === '["T1524"]' && !(await ev(`document.getElementById('toast').textContent`)).includes('đã đổi'));
await ev(`rt.bcast('res',{id:'pA',email:'aaa@x.vn',loai:'GCN',codes:['T1524']})`);
await waitFor(`document.querySelector('#panel-lsx tr.addrow [name=ma_stt]').value!=='T1524'`);
await waitFor(`document.querySelector('#panel-lsx tr.addrow [name=ma_stt]').value`);
ok('forced race, another holder sorts EARLIER (aaa < an): exactly my row renumbers, to the next free code (T1525; T1524 is held)', JSON.stringify(await code()) === '["T1525"]' && await ev(`document.getElementById('toast').textContent`) === 'Mã STT đã đổi sang T1525 vì người khác đang dùng', [await code(), await ev(`document.getElementById('toast').textContent`)]);
ok('...and the new code is announced', await waitFor(`rt.sent.some(x=>x.msg.event==='res'&&x.msg.payload.codes.includes('T1525'))`));
await dropAll(); await ev(`rt.bcast('res',{id:'pB',email:'zed@x.vn',loai:'GCN',codes:[]});rt.bcast('res',{id:'pA',email:'aaa@x.vn',loai:'GCN',codes:[]})`);
// typed code is never changed
await ev(`state.lists.lsx.nextNum=null;addRow('lsx');(i=>{i.value='T1524';i.dispatchEvent(new Event('input',{bubbles:true}))})(document.querySelector('#panel-lsx tr.addrow [name=ma_stt]'));rt.sent.length=0;rt.bcast('res',{id:'pA',email:'aaa@x.vn',loai:'GCN',codes:['T1524']})`);
await sleep(100);
ok('a hand-typed T1524 is never renumbered, even against an earlier holder', JSON.stringify(await code()) === '["T1524"]');
ok('...it shows "đang trùng với dòng đang nhập của aaa" in its row', await ev(`document.querySelector('#panel-lsx tr.addrow .cx-clash').textContent`) === 'đang trùng với dòng đang nhập của aaa');
ok('...a typed code is not announced as a reservation (the text goes only in the cells message)', !(await resMsgs()).some(m => m.codes.includes('T1524')) && !(await ev(`JSON.stringify(rt.sent.filter(x=>x.msg.event!=='cells'))`)).includes('T1524'));
await ev(`rt.bcast('res',{id:'pA',email:'aaa@x.vn',loai:'GCN',codes:[]})`);
ok('...the warning goes when the other holder lets go', await ev(`!document.querySelector('#panel-lsx .cx-clash')`));
await ev(`rt.bcast('res',{id:'pA',email:'aaa@x.vn',loai:'GCN',codes:['T1524']})`);
await ev(`rt.peers({pB:${JSON.stringify(peer({ email: 'zed@x.vn' }))}})`);
ok('...or leaves (presence)', await ev(`!document.querySelector('#panel-lsx .cx-clash')&&collab.res.size===0`));
// cancel clears my reservation
await dropAll(); await ev(`state.lists.lsx.nextNum=null;addRow('lsx')`); await waitFor(`document.querySelector('#panel-lsx tr.addrow [name=ma_stt]').value`);
await waitFor(`rt.sent.some(x=>x.msg.event==='res'&&x.msg.payload.codes.length)`);
await ev(`rt.sent.length=0;cancelAddRow('lsx',document.querySelector('#panel-lsx tr.addrow'))`);
await waitFor(`rt.sent.some(x=>x.msg.event==='res'&&x.msg.payload.codes.length===0)`);
ok('cancelling the row clears its reservation', true);
await ev(`window.handle=window.__h0`);

// ----- retry: the read-back of a stored Số PXK uses only the placeholder rows' client_ids -----
await ev(`showTab('xk')`); await waitFor(`document.querySelector('#panel-xk tr[data-id="11"]')`); await idle();
await ev(`window.__h1=window.handle;window.handle=q=>{const i=q.ops.find(o=>o[0]==='in');
  if(q.t==='lenh_sx'&&i)return{data:i[2].map(m=>({ma_stt:m,ten_mat_hang:'x'})),error:null};
  if(q.t==='xuat_kho'&&i&&i[1]==='client_id')return{data:store.xuat_kho.filter(r=>i[2].includes(r.client_id)),error:null};
  if(q.t==='xuat_kho'&&i&&i[1]==='so_pxk')return{data:store.xuat_kho.filter(r=>i[2].includes(r.so_pxk)),error:null};
  return __h1(q)};
store.xuat_kho=[{client_id:'cid-typed',loai:'GCN',ma_stt:'T0001',so_pxk:'PXK-77'}];writes.length=0;
document.querySelectorAll('#panel-xk tr.addrow').forEach(dropRow);
const a=addRow('xk'),b=addRow('xk');
for(const [tr,stt,px,cid] of [[a,'T0001','PXK-77','cid-typed'],[b,'T0002','','cid-empty']]){tr.querySelector('[name=ma_stt]').value=stt;tr.querySelector('[name=so_pxk]').value=px;tr.dataset.cid=cid;tr.dataset.dirty='1'}
window.__done=false;saveRows('xk',addRows('xk')).then(()=>{window.__done=true});0`);
await waitFor(`window.__done`); await idle();
const up = await ev(`writes.filter(w=>w.op==='upsert').map(w=>w.payload.map(p=>[p.ma_stt,p.so_pxk]))`);
ok('retry with a typed-phiếu line already stored and an empty-Số-PXK line: the empty line does NOT join the typed phiếu (keeps a placeholder)', up.length === 1 && up[0].find(r => r[0] === 'T0001')[1] === 'PXK-77' && up[0].find(r => r[0] === 'T0002')[1].startsWith('#'), up);
await ev(`window.handle=window.__h1;showTab('lsx')`);

// ----- sidebar block "Đang trực tuyến (N)" -----
await ev(`rt.peers({})`);
const ol = () => ev(`(b=>({hidden:b.hidden,title:(b.querySelector('.cx-ol-t')||{}).textContent,n:(b.querySelector('.cx-ol-n')||{}).textContent,rows:[...b.querySelectorAll('.cx-ol-list li')].map(li=>li.children.length?[...li.children].map(c=>c.textContent).join('|'):li.textContent),label:b.getAttribute('aria-label')}))(document.getElementById('cx-online'))`);
ok('only me online: the block is hidden', (await ol()).hidden === true && (await ev(`document.getElementById('cx-online').parentElement.id`)) === 'side');
await ev(`rt.peers({o1:${JSON.stringify(peer({ email: 'binh@x.vn' }))}})`);
let o = await ol();
ok('one other online: "Đang trực tuyến (2)", an entry with the initial, the name (e-mail before @) and "đang xem" when idle', !o.hidden && o.title === 'Đang trực tuyến (2)' && JSON.stringify(o.rows) === '["B|binh|đang xem"]' && o.label === 'Đang trực tuyến (2): binh', o);
ok('...the join is announced politely (live region, role=status)', (await ev(`document.getElementById('cx-live').textContent`)) === 'binh vừa vào' && await ev(`document.getElementById('cx-live').getAttribute('aria-live')==='polite'`));
await ev(`rt.peers({o1:${JSON.stringify(peer({ email: 'binh@x.vn' }))},o2:${JSON.stringify(peer({ email: 'chi@x.vn' }))}})`);
ok('a join: "chi vừa vào" is announced, the list has both', (await ev(`document.getElementById('cx-live').textContent`)) === 'chi vừa vào' && (await ol()).rows.length === 2 && (await ol()).title === 'Đang trực tuyến (3)');
ok('the activity text is not in an aria-live region (only join / leave are announced)', await ev(`!document.getElementById('cx-online').closest('[aria-live]')&&!document.querySelector('#cx-online [aria-live]')&&!document.querySelector('#cx-online [role=status]')`));
await ev(`rt.bcast('act',{id:'o1',email:'binh@x.vn',tab:'lsx',n:3,left:300})`);
ok('add rows: "đang thêm 3 dòng"', (await ol()).rows[0] === 'B|binh|đang thêm 3 dòng', (await ol()).rows);
await ev(`rt.bcast('lock',{id:'o2',email:'chi@x.vn',tab:'lsx',rid:12,on:true})`);
ok('Sửa on a row: "đang sửa dòng T0002" (the Mã STT of that line)', (await ol()).rows[1] === 'C|chi|đang sửa dòng T0002', (await ol()).rows);
await ev(`rt.bcast('plock',{id:'o1',email:'binh@x.vn',pxk:'AH26/12-150',on:true,left:500})`);
ok('add rows into a held phiếu: "đang thêm phiếu · giữ AH26/12-150"', (await ol()).rows[0] === 'B|binh|đang thêm phiếu · giữ AH26/12-150', (await ol()).rows);
await ev(`rt.bcast('act',{id:'o1',tab:'lsx',n:0,left:0})`);
ok('a held phiếu alone: "đang sửa phiếu AH26/12-150"', (await ol()).rows[0] === 'B|binh|đang sửa phiếu AH26/12-150', (await ol()).rows);
await ev(`rt.bcast('plock',{id:'o1',pxk:'AH26/12-150',on:false});rt.bcast('lock',{id:'o2',tab:'lsx',rid:12,on:false})`);
ok('back to "đang xem" when they let go (live)', JSON.stringify((await ol()).rows) === '["B|binh|đang xem","C|chi|đang xem"]');
await ev(`rt.peers({o2:${JSON.stringify(peer({ email: 'chi@x.vn' }))}})`);
ok('a leave: "binh đã rời" is announced and the entry goes', (await ev(`document.getElementById('cx-live').textContent`)) === 'binh đã rời' && (await ol()).rows.length === 1);
await ev(`rt.peers({o3:${JSON.stringify(peer({ email: '"><img id=pwn src=x onerror=alert(1)>@evil' }))}})`);
ok('a hostile name is plain text: no element is created from it', await ev(`!document.querySelector('#pwn')&&document.querySelector('#cx-online .cx-ol-name').textContent.startsWith('"><img')`));
await ev(`rt.peers(Object.fromEntries(Array.from({length:8},(_,i)=>['q'+i,${JSON.stringify(peer())}.constructor===Object?{...${JSON.stringify(peer())},email:'u'+i+'@x.vn'}:0])))`);
o = await ol();
ok('8 others: 5 entries, then "+3 nữa", the list scrolls (max-height, overflow-y auto)', o.rows.length === 6 && o.rows[5] === '+3 nữa' && (await ev(`getComputedStyle(document.querySelector('#cx-online .cx-ol-list')).overflowY`)) === 'auto', o.rows);
ok('text is light on the dark sidebar: name and muted line >= 4.5:1 against the sidebar colour, in every sổ, at 12-13px', await ev(`(async()=>{const lum=c=>{const [a,b,d]=c.match(/[\\d.]+/g).slice(0,3).map(v=>{v/=255;return v<=.03928?v/12.92:((v+.055)/1.055)**2.4});return .2126*a+.7152*b+.0722*d},
  L=(x,y)=>{const p=lum(x),q=lum(y);return (Math.max(p,q)+.05)/(Math.min(p,q)+.05)};let ok=true;
  for(const so of ['XCT','DC','GCN']){document.body.dataset.loai=so;await new Promise(r=>requestAnimationFrame(r));const bg=getComputedStyle(document.querySelector('.side')).backgroundColor;
    for(const sel of ['.cx-ol-name','.cx-ol-what','.cx-ol-t','.cx-ol-more']){const e=document.querySelector('#cx-online '+sel),cs=getComputedStyle(e);ok=ok&&L(cs.color,bg)>=4.5&&parseFloat(cs.fontSize)>=12&&parseFloat(cs.fontSize)<=13}}document.body.dataset.loai='GCN';return ok})()`));
await ev(`rt.peers({o1:${JSON.stringify(peer({ email: 'binh@x.vn' }))},o2:${JSON.stringify(peer({ email: 'chi@x.vn' }))}})`);
await ev(`localStorage.setItem('side','mini');document.body.classList.add('side-mini')`);
ok('collapsed sidebar: only the dot with the count shows; names and activity are hidden; the tooltip / aria-label lists everyone', await ev(`(()=>{const b=document.getElementById('cx-online'),v=s=>getComputedStyle(b.querySelector(s)).display;return v('.cx-ol-dot')!=='none'&&v('.cx-ol-n')!=='none'&&b.querySelector('.cx-ol-n').textContent==='3'&&v('.cx-ol-list')==='none'&&v('.cx-ol-t')==='none'&&b.title==='Đang trực tuyến (3): binh, chi'&&b.getAttribute('aria-label')===b.title})()`));
ok('...and it fits the narrow sidebar (no horizontal overflow)', await ev(`(s=>s.scrollWidth<=s.clientWidth)(document.querySelector('.side'))`));
await ev(`document.body.classList.remove('side-mini');localStorage.removeItem('side')`);
await app.vp(600, 800, true);
await ev(`document.body.classList.add('drawer-open')`);
ok('phone: the block is inside the drawer (the sidebar) and visible there', await ev(`(b=>b.closest('#side')&&b.offsetParent!==null&&getComputedStyle(b.querySelector('.cx-ol-list')).display!=='none')(document.getElementById('cx-online'))`));
await ev(`document.body.classList.remove('drawer-open')`);
await app.vp(1366, 768);
await ev(`rt.peers({})`);

// ----- failure: error, closed, backoff -----
await ev(`collab.base=300`);
const made = await ev(`rt.made.length`);
await ev(`rt.status('kho:live','CHANNEL_ERROR')`);
ok('CHANNEL_ERROR: dot "off", other people\'s locks forgotten', (await ev(`document.querySelector('#cx-dot').dataset.s`)) === 'off');
await waitFor(`rt.made.length===${made + 2}`);
ok('...then both channels are created again (retry)', await ev(`rt.made.slice(-2).join()==='kho:presence,kho:live'`));
await ev(`rt.up()`);
ok('...and when subscribed again the dot is "ok"', (await ev(`document.querySelector('#cx-dot').dataset.s`)) === 'ok');
const made2 = await ev(`rt.made.length`);
await ev(`rt.status('kho:presence','CLOSED')`);
await waitFor(`rt.made.length===${made2 + 2}`);
ok('CLOSED also retries', true);
ok('backoff grows and is capped: delay(0) < delay(3) <= 60000', await ev(`collab.delay(0)<collab.delay(3)&&collab.delay(30)<=60000`));
await ev(`rt.up();collab.base=2000`);
await ev(`document.querySelector('#panel-lsx [data-act=edit]').click()`);
ok('the app works while realtime is down: Sửa opens, list loads', await ev(`document.getElementById('dlg').open`) && (await ev(`state.lists.lsx.rows.length`)) === 3);
await ev(`document.getElementById('dlg').close()`);

// ----- root is invisible to everybody else -----
// Root sends NO message at all (no presence, no lock / plock / res / focus / afocus / cells / act): the others never see a holder without a name.
// The receiving side below still tolerates a holder with no name, because a root page loaded BEFORE this rule is still announcing one with an
// empty e-mail until it is reloaded. It protects the data ("đang được người khác giữ") but is never listed or counted.
const NEUTRAL = await ev(`CX_ANON`);
const anonBadge = () => ev(`(b=>b&&b.textContent)(document.querySelector('#panel-lsx tr[data-id="12"] .cx-badge'))`);
await ev(`rt.peers({});document.getElementById('cx-live').textContent='';rt.bcast('lock',{id:'hid1',email:'',tab:'lsx',rid:12,on:true,left:300})`);
ok('a hidden holder: the row is held, it says "đang được người khác giữ" (also the button title), no name', JSON.stringify(await btns(12)) === '[true,true]' && (await anonBadge()) === 'đang được người khác giữ'
  && (await ev(`document.querySelector('#panel-lsx tr[data-id="12"] button').title`)) === 'Đang được người khác giữ', await anonBadge());
ok('...in the neutral colour (not one made from its id)', (await ev(`document.querySelector('#panel-lsx tr[data-id="12"]').style.getPropertyValue('--cx')`)) === NEUTRAL && /^#|^hsl|^rgb/.test(NEUTRAL));
ok('...not announced to screen readers, no avatar, no sidebar block', (await ev(`document.getElementById('cx-live').textContent`)) === '' && (await ev(`document.querySelectorAll('#cx-strip .cx-av').length`)) === 1 && await ev(`document.getElementById('cx-online').hidden`));
await ev(`rt.peers({p1:${JSON.stringify(peer({ email: 'binh@x.vn' }))}})`);
ok('...a presence change does not drop it (its holder is in nobody\'s presence); "Đang trực tuyến (2)" counts only people who can be seen', JSON.stringify(await btns(12)) === '[true,true]' && (await ev(`document.querySelector('#cx-online .cx-ol-t').textContent`)) === 'Đang trực tuyến (2)' && (await ev(`document.querySelectorAll('#cx-strip .cx-av').length`)) === 2);
ok('...its "đang giữ" row names nobody and is not announced', (await ev(`[...document.querySelectorAll('#panel-lsx tr.cx-act')].map(r=>r.textContent.replace(/ · còn.*/,''))`)).join() === 'người khác đang giữ dòng 2' && !(await ev(`document.getElementById('cx-live').textContent`)).includes('người khác')); // (it says "binh vừa vào" for the visible peer)
await ev(`rt.bcast('lock',{id:'hid1',tab:'lsx',rid:12,on:false});rt.peers({})`);
ok('...released by its holder: free again', JSON.stringify(await btns(12)) === '[false,false]');
await ev(`rt.bcast('plock',{id:'hid1',email:'',pxk:'PXK-1',on:true,left:300});rt.bcast('res',{id:'hid1',email:'',loai:'GCN',codes:['T7777']});rt.peers({p9:${JSON.stringify(peer({ email: 'chi@x.vn' }))}})`);
ok('a hidden phiếu hold and code reservation still protect the data and survive a presence change, still without a name', await ev(`(()=>{const r=collabBlocked('xk',{id:11,so_pxk:'PXK-1'});return r&&document.getElementById('toast').textContent.includes('Phiếu PXK-1 đang được người khác giữ')&&collabHolder('PXK-1')==='người khác'&&collabReserved('GCN').has('T7777')})()`));
await ev(`rt.bcast('plock',{id:'hid1',pxk:'PXK-1',on:false});rt.bcast('res',{id:'hid1',email:'',loai:'GCN',codes:[]});rt.peers({})`);
ok('...and they go when released', await ev(`collab.plocks.size===0&&!collabReserved('GCN').has('T7777')`));

// the root client itself. First the role is not known yet: nothing at all may leave (it could be root).
await ev(`runHooks('logout');window.role='root';cfg.gate=q=>q.t==='rpc:vai_tro_cua_toi'?new Promise(r=>{window.relRole=r}):undefined;rt.sent.length=0;rt.tracked.length=0;runHooks('login',{user:{id:'r',email:'root@x.vn'}})`);
await ev(`rt.up();showTab('lsx');addRow('lsx')`);
await waitFor(`document.querySelector('#panel-lsx tr.addrow [name=ma_stt]').value`);
await ev(`(i=>{i.value='ROOT-SECRET';i.dispatchEvent(new Event('input',{bubbles:true}))})(document.querySelector('#panel-lsx tr.addrow [name=ma_stt]'))`);
await sleep(300);
ok('role not known yet: nothing is tracked or sent (no presence, no lock, no code, no cells)', (await ev(`rt.sent.length+rt.tracked.length`)) === 0, await ev(`JSON.stringify(rt.sent)`));
await ev(`relRole();cfg.gate=null`); await idle(); await sleep(150);
ok('role known (root): collab knows it, the screen still shows root its own e-mail', (await ev(`state.role`)) === 'root' && (await ev(`collab.email`)) === 'root@x.vn'
  && (await strip()).length === 1 && (await strip())[0].startsWith('R|root@x.vn (bạn)|'));
ok('root never tracks presence', (await ev(`rt.tracked.length`)) === 0);
await md(13, 2); await waitFor(`!collab.selT`);
await ev(`${row(11)}.querySelector('[data-act=edit]').click()`); await sleep(120);
await ev(`document.getElementById('dlg').close()`); await sleep(60);
await ev(`showTab('xk')`); await waitFor(`document.querySelector('#panel-xk tr[data-id="12"]')`); await idle();
await ev(`document.querySelector('#panel-xk tr[data-id="12"] [data-act=edit]').click()`); await sleep(150);
const rootWire = await ev(`JSON.stringify([rt.tracked,rt.sent])`);
// root did: a Sửa on a Lệnh SX row, a Sửa on a phiếu (holds its Số PXK), an add row with typed text, selections.
ok('root sends nothing at all: no broadcast and no presence track (so no holder, with or without a name, appears for the others)', await ev(`rt.sent.length===0&&rt.tracked.length===0`), rootWire.slice(0, 300));
ok('...the root client really did hold things itself (own Sửa lock and phiếu), they just were not announced', await ev(`!!collab.mine&&collab.pmine.size>0&&collab.lch!=null`));
ok('cxOut: root\'s lock / plock / res / focus / afocus / cells / act are all dropped (and any unknown event: deny by default)', await ev(`['lock','plock','res','focus','afocus','cells','act','whatever'].every(e=>cxOut(e,{id:'i',email:'',tab:'lsx',rid:1,on:true})===null)`));
// the others used to give way to root's code, now root never announces one: root renumbers itself on a clash
await ev(`document.getElementById('dlg').close();showTab('lsx');document.querySelectorAll('tr.addrow').forEach(dropRow);state.lists.lsx.nextNum=null;addRow('lsx')`);
await waitFor(`document.querySelector('#panel-lsx tr.addrow [name=ma_stt]').value`);
const rootCode = await ev(`document.querySelector('#panel-lsx tr.addrow [name=ma_stt]').value`);
await ev(`rt.sent.length=0;rt.bcast('res',{id:'pZ',email:'zed@x.vn',loai:state.loai,codes:[${JSON.stringify(rootCode)}]})`);
await waitFor(`document.querySelector('#panel-lsx tr.addrow [name=ma_stt]').value!==${JSON.stringify(rootCode)}`);
ok('root: the others cannot see root\'s automatic code, so on a clash root gives way (even against a later-sorting e-mail) and still announces nothing', (await ev(`document.querySelector('#panel-lsx tr.addrow [name=ma_stt]').value`)) !== rootCode && await ev(`rt.sent.length===0`));
await ev(`rt.bcast('res',{id:'pZ',email:'zed@x.vn',loai:state.loai,codes:[]});document.querySelectorAll('tr.addrow').forEach(dropRow)`);
// root sees everyone, as before
await ev(`showTab('lsx');rt.peers({p1:${JSON.stringify(peer({ email: 'binh@x.vn' }))},p2:${JSON.stringify(peer({ email: 'chi@x.vn' }))}});rt.bcast('focus',{id:'p1',tab:'lsx',loai:'GCN',rid:12,c:3,rid2:12,c2:3});rt.bcast('lock',{id:'p2',email:'chi@x.vn',tab:'lsx',rid:13,on:true,left:300})`);
ok('root sees the others by name: avatars, "Đang trực tuyến (3)", the outline flag, the holder of a row', (await strip()).length === 3 && (await ev(`document.querySelector('#cx-online .cx-ol-t').textContent`)) === 'Đang trực tuyến (3)'
  && (await ev(`[...document.querySelectorAll('#cx-online .cx-ol-name')].map(e=>e.textContent).join()`)) === 'binh,chi' && (await ev(`document.querySelector('#panel-lsx .cx-flag').textContent`)) === 'binh'
  && (await ev(`document.querySelector('#panel-lsx tr[data-id="13"] .cx-badge').textContent`)) === 'đang được chi giữ');
await ev(`rt.peers({})`);
// logging out: root says nothing then either
await ev(`rt.sent.length=0;runHooks('logout')`);
const offWire = await ev(`JSON.stringify(rt.sent)`);
ok('root logs out: nothing is sent (it never announced anything, so there is nothing to release)', offWire === '[]', offWire);
// a plain admin again: unchanged behaviour, its name goes out
await ev(`document.querySelectorAll('tr.addrow').forEach(dropRow);window.role='admin';rt.sent.length=0;rt.tracked.length=0;runHooks('login',me)`);
await idle(); await ev(`rt.up()`); await sleep(100);
ok('a non-root account is tracked and announces itself with its own e-mail, as before', JSON.stringify((await lastTrack()).email) === '"an@x.vn"' && (await ev(`cxOut('cells',{id:'i',email:'an@x.vn'}).email`)) === 'an@x.vn');
await ev(`showTab('lsx');rt.sent.length=0;document.querySelector('#panel-lsx tr[data-id="11"] [data-act=edit]').click()`); await sleep(100);
ok('...and so do its locks', await ev(`rt.sent.some(x=>x.msg.event==='lock'&&x.msg.payload.email==='an@x.vn')`));
await ev(`document.getElementById('dlg').close()`);

// ----- logout, no realtime at all -----
await ev(`rt.bcast('lock',{id:'p1',tab:'lsx',rid:12,on:true});rt.sent.length=0;runHooks('logout')`);
ok('logout: channels removed, strip empty, locks forgotten', await ev(`Object.keys(rt.chs).length===0&&document.querySelectorAll('#cx-strip .cx-av').length===0&&!document.querySelector('.cx-locked')`));
await ev(`delete db.channel;runHooks('login',me)`);
ok('no realtime (db.channel missing): login hook does not throw, dot "off"', (await ev(`document.querySelector('#cx-dot').dataset.s`)) === 'off' && app.errors().length === 0, app.errors());
await ev(`document.querySelector('#panel-lsx [data-act=edit]').click()`);
ok('no realtime: Sửa still opens, nothing disabled', (await ev(`document.getElementById('dlg').open`)) && !(await ev(`document.querySelector('#panel-lsx tr button:disabled')`)));
await ev(`document.getElementById('dlg').close();addRow('lsx')`);
await waitFor(`document.querySelector('#panel-lsx tr.addrow [name=ma_stt]').value`);
ok('no realtime: a new add row is still seeded with a code, as before (no reservation needed)', /^T\d{4}$/.test((await code())[0]) && app.errors().length === 0, await code());
await ev(`document.querySelectorAll('#panel-lsx tr.addrow').forEach(dropRow)`);
await ev(`document.getElementById('dlg').close()`);
ok('no console errors or exceptions', app.errors().length === 0, app.errors());

await done();
