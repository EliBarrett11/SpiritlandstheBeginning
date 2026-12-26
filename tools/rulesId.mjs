// Step 160: a mark of everything two games must share to stay in step: the rules, the computer players, how orders are
// taken and what the match settings mean. The relay lets only games with the same mark play together.
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';

const NET = ['protocol', 'orders', 'onlineGame', 'lockstep'].map((n) => `src/net/${n}.ts`);

export function rulesId() {
  const files = [...NET, 'src/ui/matchSetup.ts'];
  for (const dir of ['src/sim', 'src/ai']) {
    for (const f of readdirSync(dir, { recursive: true })) if (String(f).endsWith('.ts')) files.push(`${dir}/${String(f).replaceAll('\\', '/')}`);
  }
  const h = createHash('sha256');
  for (const f of files.sort()) h.update(f).update('\0').update(readFileSync(f, 'utf8').replaceAll('\r\n', '\n')).update('\0');
  return h.digest('hex').slice(0, 12);
}
