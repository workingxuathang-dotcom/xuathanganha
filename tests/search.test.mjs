// Tìm box and deep pages go through the ds_trang RPC (fake db): same rows and pager, a capped count shows "hơn 10.000",
// and a database without the RPC (PGRST202) keeps the old query.
import { openApp, ok, done, sleep } from './cdp.mjs';

const INIT = `window.role='admin';window.calls=[];window.sels=[];window.mode='ok';window.total=10000;window.tran=true;
const row=i=>({id:100000-i,version:1,loai:'GCN',ma_stt:'T'+i,so_luong:1});
window.handle=q=>{
  if(q.t==='rpc:vai_tro_cua_toi')return{data:window.role,error:null};
  if(q.t==='rpc:ds_trang'){const a=JSON.parse(JSON.stringify(q.args));calls.push(a);
    if(mode==='missing')return{data:null,error:{code:'PGRST202',message:'Could not find the function'}};
    if(mode==='fail')return{data:null,error:{code:'57014',message:'canceling statement due to statement timeout'}};
    const n=a.p_q===''?30000:total, len=Math.max(0,Math.min(a.p_limit,(a.p_q!==''&&tran?n+120:n)-a.p_from));
    return{data:{rows:Array.from({length:len},(_,i)=>row(a.p_from+i)),count:a.p_q===''&&!a.p_dem?null:n,tran:a.p_q!==''&&tran},error:null};}
  if(q.t==='lenh_sx'){const s=q.ops.find(o=>o[0]==='select'),r=q.ops.find(o=>o[0]==='range');
    sels.push({or:(q.ops.find(o=>o[0]==='or')||[])[1]||null,range:r?[r[1],r[2]]:null});
    const from=r?r[1]:0;return{data:Array.from({length:Math.max(0,Math.min(50,30000-from))},(_,i)=>row(from+i)),error:null,count:s&&s[2]&&s[2].count?30000:null};}
  return{data:[],error:null,count:0};};`;
const app = await openApp({ fake: INIT });
const { ev, idle } = app;
const P = '#panel-lsx';
const typeQ = async v => { await ev(`(()=>{const i=document.querySelector('${P} input[type=search]');i.value=${JSON.stringify(v)};i.dispatchEvent(new Event('input',{bubbles:true}))})()`); await sleep(500); await idle(); };
const status = () => ev(`document.querySelector('${P} .status').textContent`);
const pages = () => ev(`document.querySelector('${P} .pages').textContent`);
const rows = () => ev(`document.querySelectorAll('${P} tbody tr:not(.addrow)').length`);
const disabled = act => ev(`document.querySelector('${P} [data-act=${act}]').disabled`);
const go = async n => { await ev(`(()=>{const i=document.querySelector('${P} .pagego');i.value=${n};i.dispatchEvent(new Event('change',{bubbles:true}))})()`); await idle(); };

await ev(`showTab('lsx')`); await idle();
await ev(`calls.length=0;sels.length=0;state.lists.lsx.page=0;loadList('lsx')`); await idle();
ok('unfiltered page 1 uses the plain query, not the RPC', (await ev(`calls.length`)) === 0 && (await ev(`sels.length`)) === 1);

await typeQ('abc');
const c = await ev(`calls[0]`);
ok('a search calls ds_trang once, for page 1 of this sổ', (await ev(`calls.length`)) === 1 && c.p_bang === 'lsx' && c.p_loai === 'GCN' && c.p_q === 'abc' && c.p_from === 0 && c.p_limit === 50, c);
ok('...and no second query on the table', (await ev(`sels.length`)) === 1, await ev(`sels`));
ok('50 rows shown, with Sửa buttons', (await rows()) === 50 && (await ev(`document.querySelectorAll('${P} [data-act=edit]').length`)) === 50);
ok('more than 10,000 matches: the status says "hơn"', /^Hơn 10\.000 dòng khớp tìm kiếm/.test(await status()), await status());
ok('...the pager says 200+', (await pages()) === '200+', await pages());

await go(200);
ok('page 200 of a capped search', (await ev(`calls.at(-1).p_from`)) === 9950);
ok('...Trang sau stays enabled while pages are full', (await disabled('next')) === false);
await ev(`document.querySelector('${P} [data-act=next]').click()`); await idle();
ok('...and reaches page 201', (await ev(`calls.at(-1).p_from`)) === 10000 && (await ev(`document.querySelector('${P} .pagego').value`)) === '201');
await go(205);
ok('a page past the end of the matches goes back to a page with rows', (await rows()) > 0 && (await ev(`state.lists.lsx.page`)) < 204, await ev(`state.lists.lsx.page`));

await ev(`total=120;tran=false`); await typeQ('abcd');
ok('an exact count is shown as before', /^120 dòng khớp tìm kiếm/.test(await status()) && (await pages()) === '3', [await status(), await pages()]);
await go(3);
ok('last page: 20 rows, Trang sau disabled', (await rows()) === 20 && (await disabled('next')) === true);

await ev(`total=0`); await typeQ('zzz');
ok('no match: the empty message', /Không có dòng nào khớp "zzz"/.test(await ev(`document.querySelector('${P} tbody').textContent`)));

await typeQ('');
await ev(`calls.length=0;sels.length=0`);
await go(300);
ok('a deep unfiltered page uses the RPC', (await ev(`calls.length`)) === 1 && (await ev(`calls[0].p_from`)) === 14950 && (await ev(`calls[0].p_q`)) === '' && (await ev(`sels.length`)) === 0, await ev(`calls`));
ok('...and the pager still reads 600 pages', (await pages()) === '600', await pages());

await ev(`mode='fail';total=120`); await typeQ('boom');
ok('an RPC error is shown, not replaced by the slow query', (await ev(`document.querySelector('${P} .status').className`)) === 'status error' && (await ev(`sels.length`)) === 0);

await ev(`mode='missing';sels.length=0`); await typeQ('old');
ok('no ds_trang in the database: the old or-ilike query runs', (await ev(`sels.length`)) === 1 && /ma_stt\.ilike\."%old%"/.test(await ev(`sels[0].or`)), await ev(`sels`));
ok('...with its rows and count', (await rows()) === 50 && /30\.000 dòng khớp/.test(await status()), await status());

ok('no console errors', app.errors().length === 0, app.errors());
await done();
