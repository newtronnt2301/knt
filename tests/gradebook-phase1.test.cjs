const { test } = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const src = fs.readFileSync('ส่งงาน/gradebook.js', 'utf8');
function part(a, b) {
  const start = src.indexOf(a), end = src.indexOf(b, start + 1);
  assert(start >= 0 && end > start, a);
  return src.slice(start, end);
}
function setup() {
  const cur = {
    room:'ม.4/1', subject:'วิชาทดลอง',
    students:[{id:'a',name:'สมมติ A',no:1},{id:'b',name:'สมมติ B',no:2}],
    works:[{id:'x',name:'งาน',type:'ส่ง'},{id:'y',name:'สอบ',type:'สอบ',max:20}],
    data:{a:{x:'late',y:0},b:{x:false}}
  };
  const handlers = {};
  const ctx = {
    cur, unlocked:true, cloneData:structuredClone,
    document:{querySelector:()=>({addEventListener:(name,fn)=>handlers[name]=fn})},
    save(){}, filterStudentRows(){ctx.filtered++;}, filtered:0,
    setTimeout(){throw Error('unexpected delay');}, clearTimeout(){},
    sameData:(a,b)=>JSON.stringify(a)===JSON.stringify(b)
  };
  vm.runInNewContext([
    part('function escapeHtml(', '/* ===== แถบห้อง/วิชา'),
    part('function termOf(', 'function insertCourse('),
    part('function csvField(', "byId('exportCsv').onclick"),
    part('function validBackup(', 'var recoveryItems='),
    part('function setStats(', 'function renderAll('),
    part('function matchesRisk(', 'function filterStudentRows('),
    part('function heatBand(', 'function paintHeat('),
    part('/* คลิกครั้งเดียวสลับส่ง/ไม่ส่ง', '/* คลิกลิงก์รายงาน'),
    part('function handleScannedCode(', 'function renderScanHistory(')
  ].join('\n'), ctx);
  const cell = {classList:{contains:k=>k==='cell'},getAttribute:k=>k==='data-s'?'a':'x'};
  ctx.click = ()=>handlers.click({target:cell,detail:1});
  return ctx;
}
test('legacy course retains IDs, booleans, late and zero without migration',()=>{
  const c=setup(), before=structuredClone(c.cur);
  assert.equal(c.termOf(c.cur),'');
  assert.equal(c.setStats(c.cur).rate,50);
  assert.equal(c.pendingCount('a'),0);
  assert.equal(c.pendingCount('b'),1);
  assert.equal(c.val('a','y'),0);
  assert.deepEqual(c.cur,before);
});
test('every explicit stamp writes immediately and refreshes the filter',()=>{
  const c=setup();
  for (const [mode,expected,pending] of [
    ['sent',true,0],['late','late',0],['miss',false,1],['pending','pending',1],
    ['revise','revise',1],['leave','leave',0],['exempt','exempt',0]
  ]) {
    c.stampMode=mode;c.click();
    assert.equal(c.val('a','x'),expected);
    assert.equal(c.pendingCount('a'),pending);
  }
  assert.equal(c.filtered,7);
});
test('leave and exemption are excluded, follow-ups are still due',()=>{
  const c=setup();
  for (const status of ['leave','exempt','pending','revise']) {
    c.setVal('b','x',status);
    const stats=c.setStats(c.cur);
    assert.equal(stats.sent,1);
    assert.equal(stats.rate,['leave','exempt'].includes(status)?100:50);
  }
});
test('risk chips distinguish late, revision and three outstanding assignments',()=>{
  const c=setup();
  assert(c.matchesRisk('a','late'));
  c.cur.works.push({id:'z',type:'ส่ง'},{id:'t',type:'ส่ง'});
  assert(!c.matchesRisk('a','risk'));
  c.setVal('a','x','revise');
  for (const mode of ['all','pending','revise','risk'])assert(c.matchesRisk('a',mode));
  assert(!c.matchesRisk('a','late'));
});
test('filtered bulk, clear and redo preserve existing and absent cells',()=>{
  const c=setup();
  c.changeColumn(['a'],'x',true);
  assert.equal(c.val('b','x'),false);
  c.changeColumn(['a','b'],'x',undefined);
  assert(!Object.hasOwn(c.cur.data.a,'x'));
  assert(c.replayEdit(false));assert.equal(c.val('b','x'),false);
  assert(c.replayEdit(false));assert.equal(c.val('a','x'),'late');
  assert(c.replayEdit(true));assert.equal(c.val('a','x'),true);
  c.changeColumn(['a','b'],'y',10);
  assert(!c.replayEdit(true));
  assert(c.replayEdit(false));assert.equal(c.val('a','y'),0);
  assert(!Object.hasOwn(c.cur.data.b,'y'));
});
test('history caps at 50 and stale bulk edits cannot overwrite later data',()=>{
  const c=setup();
  for(let i=0;i<55;i++)c.setVal('a','x',i%2===0);
  assert.equal(c.undoSteps.length,50);
  c.changeColumn(['a','b'],'x','pending');
  c.cur.data.b.x='late';
  assert(!c.replayEdit(false));assert.equal(c.val('a','x'),'pending');
});
test('archive blocks manual changes, bulk, scan, history and destructive recovery',()=>{
  const c=setup();
  c.setVal('a','x',true);c.cur.archived=true;
  const before=structuredClone(c.cur);
  c.click();c.handleScannedCode('1');
  assert(!c.setVal('a','y',5));
  assert(!c.changeColumn(['a','b'],'x',undefined));
  assert(!c.replayEdit(false));
  const current={sets:{demo:c.cur}};
  assert(!c.protectsArchives(current,{sets:{}}));
  assert(c.protectsArchives(current,structuredClone(current)));
  assert.deepEqual(c.cur,before);
});
test('clone carries metadata and IDs to an independent blank register',()=>{
  const c=setup();
  Object.assign(c.cur.works[0],{category:'เก็บคะแนน',weight:10,dueDate:'2026-01-01'});
  c.cur.archived=true;
  const copy=c.cloneCourse({},c.cur,'2569/1',false);
  assert.equal(copy.archived,false);assert.equal(copy.termKey,'2569/1');
  assert.deepEqual(copy.works,c.cur.works);assert.deepEqual(copy.students,c.cur.students);
  assert.equal(Object.keys(copy.data).length,0);
  copy.works[0].weight=5;assert.equal(c.cur.works[0].weight,10);
  assert.equal(c.val('a','x'),'late');
});
test('promotion skips terminal grades and refuses duplicate destinations',()=>{
  const c=setup();
  assert.equal(c.promoteRoom('ม.5/1'),'ม.6/1');
  for(const room of ['ม.3/1','ม.6/1','unknown'])assert.throws(()=>c.promoteRoom(room));
  const promoted=c.cloneCourse({},c.cur,'2570/1',true);
  assert.equal(promoted.room,'ม.5/1');
  assert.throws(()=>c.cloneCourse({promoted},c.cur,'2570/1',true));
  assert.throws(()=>c.cloneCourse({},c.cur,'2570/7',true));
  assert.equal(c.cur.room,'ม.4/1');
});
test('heatmap boundaries and score validation preserve zero',()=>{
  const c=setup();
  assert.deepEqual(['',0,49,50,69,70,84,85].map(v=>c.heatBand(v,100)),['','low','low','mid','mid','good','good','high']);
  for(const v of [-1,21,NaN,'late'])assert(!c.setVal('a','y',v));
  assert.equal(c.val('a','y'),0);
});
test('backup validation rejects malformed data, duplicate IDs and unsafe keys',()=>{
  const c=setup();
  assert(c.validBackup({sets:{set:c.cur}}));
  assert.match(c.backupSummary({sets:{set:c.cur}}),/1 ห้อง.*2 งาน.*2 คน/);
  assert(!c.validBackup({sets:[]}));
  c.cur.students[1].id='a';assert(!c.validBackup({sets:{set:c.cur}}));
  c.cur.students[1].id='__proto__';assert(!c.validBackup({sets:{set:c.cur}}));
});
test('CSV starts with a BOM, escapes quotes and neutralizes spreadsheet formulas',()=>{
  const c=setup();
  for (const v of ['=1','+1','-1','@cmd','\t=1','  +1'])assert.equal(c.csvField(v)[1],"'");
  c.cur.students[0].name='A "B", C';
  const csv=c.courseCsv(c.cur);
  assert.equal(csv.charCodeAt(0),0xfeff);assert(csv.includes('"A ""B"", C"'));
  assert(csv.includes('"ส่งสาย","0","0"'));
  assert.equal(c.escapeHtml('<b "x">'),'&lt;b &quot;x&quot;&gt;');
});
