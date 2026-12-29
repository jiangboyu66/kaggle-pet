// Downloads the photographs of the animals in scripts/animals/records.json into animal-photos/, which Git ignores.
//
//   node scripts/fetch-animal-photos.mjs
//
// The records are open data; the pictures are on another address of the same ministry, which does not answer every
// network. Run it from a home connection. Nothing here goes into the site by itself: each picture is looked at first
// (no people, no telephone numbers), then cut and added to site/img/animals/ and docs/third-party.md.
import { mkdir, readFile, writeFile } from 'node:fs/promises';

const { records } = JSON.parse(await readFile(new URL('animals/records.json', import.meta.url), 'utf8'));
const out = new URL('../animal-photos/', import.meta.url);
await mkdir(out, { recursive: true });
const kindOf = (b) => (b.subarray(0, 3).toString('hex') === 'ffd8ff' ? 'jpg' : b.subarray(1, 4).toString('latin1') === 'PNG' ? 'png' : b.subarray(8, 12).toString('latin1') === 'WEBP' ? 'webp' : null);
let saved = 0;
const failed = [], queue = [...records];
const one = async () => {
  for (let r; (r = queue.shift());) {
    try {
      const answer = await fetch(r.album_file, { headers: { 'user-agent': 'second-gift-import/1.0' }, signal: AbortSignal.timeout(30_000) });
      if (!answer.ok) throw new Error(`HTTP ${answer.status}`);
      const bytes = Buffer.from(await answer.arrayBuffer()), kind = kindOf(bytes);
      if (!kind) throw new Error('not a picture');
      await writeFile(new URL(`${r.animal_id}.${kind}`, out), bytes);
      saved++;
      console.log(`${r.animal_id}  ${Math.round(bytes.length / 1024)} KB`);
    } catch (err) { failed.push(r.animal_id); console.log(`${r.animal_id}  failed: ${err.cause?.code ?? err.message}`); }
  }
};
await Promise.all([one(), one(), one()]);
console.log(`\n${saved} of ${records.length} photographs saved in animal-photos.${failed.length ? ` Not saved: ${failed.join(', ')}. Run the command again to retry.` : ''}`);
process.exitCode = failed.length ? 1 : 0;
