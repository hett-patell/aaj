import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { askQueryScope, runLocalAsk } from "../frontend/src/utils/entries.ts";
import { diaryDate } from "../frontend/src/utils/dates.ts";

// Loaded at runtime since esbuild's bundled test is written to pytest's temporary directory.
const fixtures=JSON.parse(readFileSync(process.argv[2],"utf8"));
const pool=fixtures.entries.map(e=>({...e,entry_date:e.date,created_at:e.date+"T08:00:00Z",people:[],themes:[],title:"fixture"}));
for (const item of fixtures.cases) {
  const today=diaryDate(0,new Date(item.now));
  assert.equal(today,item.diary_day,item.query);
  const {start,end,latest,invalid}=askQueryScope(item.query,today);
  assert.deepEqual([start??null,end??null],item.range,item.query);
  assert.equal(latest,item.latest,item.query);
  assert.equal(invalid,!!item.invalid,item.query);
  const result=runLocalAsk(pool,item.query,false,today);
  assert.deepEqual(result.citations.map(c=>c.entry_id),item.ids,item.query);
  assert.equal(result.no_match,!item.ids.length,item.query);
  for (const c of result.citations) assert.ok(pool.find(e=>e.id===c.entry_id).transcript.includes(c.quote));
}
