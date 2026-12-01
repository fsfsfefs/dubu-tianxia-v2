import {test} from 'node:test';
import assert from 'node:assert/strict';
import {outlineRowIssues, sortOutlineByPage} from '../.tmp/tests/features/outline/outlineReview.js';

test('out-of-order outline is marked and sorting preserves same-page order, titles and depth',()=>{
 const rows=[{title:'后章',page:3,depth:0},{title:'先章',page:1,depth:0},{title:'同页小节',page:1,depth:1}];
 const original=structuredClone(rows);
 assert.match(outlineRowIssues(rows,4)[1],/早于上一项/);
 const sorted=sortOutlineByPage(rows);
 assert.deepEqual(sorted,[rows[1],rows[2],rows[0]]);
 assert.deepEqual(rows,original);
 assert.deepEqual(outlineRowIssues(sorted,4),['','','']);
});
test('sorting never silently fixes hierarchy or invents PDF pages',()=>{
 const rows=[{title:'后页',page:3,depth:0},{title:'早页子节',page:1,depth:2}];
 const sorted=sortOutlineByPage(rows);
 assert.equal(sorted[0].page,1); assert.equal(sorted[0].depth,2);
 assert.match(outlineRowIssues(sorted,4)[0],/首项层级/);
 const fixed=sorted.map((row,index)=>({...row,depth:index?0:0}));
 assert.deepEqual(outlineRowIssues(fixed,4),['','']);
 assert.match(outlineRowIssues([{title:'章节',page:0,depth:0}],4)[0],/实际PDF页码/);
 assert.match(outlineRowIssues([{title:'章节',page:5,depth:0}],4)[0],/实际PDF页码/);
});
