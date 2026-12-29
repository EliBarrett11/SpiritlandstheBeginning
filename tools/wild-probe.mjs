// Step 209: people over time in rival matches with Wanderers: how many were called, camps left, homes.
// SEEDS=1-4 MIN=20 LV=2,2 (strength per side) WILD=2 node tools/wild-probe.mjs
import { createServer } from 'vite';
const server = await createServer({ server: { middlewareMode: true, hmr: false }, appType: 'custom', logLevel: 'error' });
const [lo,hi]=(process.env.SEEDS||'1-4').split('-').map(Number), min=Number(process.env.MIN||20), lv=(process.env.LV||'2,2').split(',').map(Number), vs=lv.map((_,k)=>k);
try {
 const { runDuel } = await server.ssrLoadModule('/src/ai/duel.ts');
 const U0 = await server.ssrLoadModule('/src/sim/units.ts');
 for (let s=lo;s<=hi;s++){ const rows=[]; let was=new Set(), joined=vs.map(()=>0);
  const r=runDuel(s,min*600,lv,vs,(w)=>{
   for(const u of w.units.list){ if(u.role===U0.ROLE_WANDERER) was.add(u.id); else if(was.has(u.id)){was.delete(u.id); if(u.village>=0&&u.role===0){joined[vs.indexOf(u.village)]++;}}}
   if([0,3,5,8,10,15,20,30,40,50].some(m=>w.tick-1===m*600)) rows.push(`${(w.tick-1)/600}m ${vs.map(v=>w.units.population[v]).join('/')} called ${joined.join('/')} bands ${w.wild.bands.length} wild ${was.size} homes ${vs.map(v=>w.units.housing[v]).join('/')}`);
  },Number(process.env.WILD??2),1,1,1);
  console.log(`seed ${s} winner ${r.winner} at ${r.endedAt}\n  `+rows.join('\n  '));
 }
} finally { await server.close(); }
