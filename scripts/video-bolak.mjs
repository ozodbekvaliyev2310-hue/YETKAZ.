// Yig'ilgan saytdagi videoni 1 MB dan bo'ladi: worker/index.js iPhone uchun kerakli joyini shulardan beradi
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
const DIR = 'out/qollanma', PART = 1048576;
if (existsSync(DIR)) {
  rmSync(DIR + '/bolak', { recursive: true, force: true });
  for (const f of readdirSync(DIR).filter((x) => x.endsWith('.mp4'))) {
    const b = readFileSync(`${DIR}/${f}`), to = `${DIR}/bolak/${f}`;
    mkdirSync(to, { recursive: true });
    for (let i = 0; i * PART < b.length; i++) writeFileSync(`${to}/${i}.bin`, b.subarray(i * PART, (i + 1) * PART));
    writeFileSync(to + '/hajm.json', JSON.stringify({ size: b.length, part: PART }));
    console.log(`✓ ${f}: ${Math.ceil(b.length / PART)} bo'lak`);
  }
}
