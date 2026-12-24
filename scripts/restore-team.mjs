// Puts a team backup file into the database named in the environment or in .env.local:
//   npm run restore -- HursUrh-2027-01-15-team-backup.json
// It adds what is missing and replaces nothing. Afterwards people sign in again with a new code.
import { existsSync } from 'node:fs';
import { readFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { restoreBackup } from '../server/backup.js';

const settings = fileURLToPath(new URL('../.env.local', import.meta.url));
if (existsSync(settings)) process.loadEnvFile(settings);
try {
  const [name] = process.argv.slice(2);
  if (!name) throw new Error('Нөөц файлын замыг бичнэ үү: npm run restore -- файл.json');
  const { UPSTASH_REDIS_REST_URL: address } = process.env;
  if (!address) throw new Error('UPSTASH_REDIS_REST_URL, UPSTASH_REDIS_REST_TOKEN хоёрыг .env.local-д бичнэ үү.');
  const file = JSON.parse((await readFile(name, 'utf8')).replace(/^\uFEFF/, ''));
  const days = Math.floor((Date.now() - Date.parse(file.exportedAt)) / 86400000);
  console.log(`Сан: ${new URL(address).host}\nНөөц: ${file.exportedAt} (${days} хоногийн өмнөх)`);
  if (days > 0) console.log('Түүнээс хойш бүртгэлээ устгасан хүн байсан бол тэр нь буцаж орно. Тийм хүнийг дахин устгана уу.');
  const { accounts, homes, skipped, workspace, admins } = await restoreBackup(file);
  console.log(`Нэмсэн: ${accounts} бүртгэл, ${homes} өрхийн тэмдэглэл, ${admins} админ.`);
  console.log(workspace ? 'Багийн бүртгэлийг сэргээлээ.' : 'Багийн бүртгэл санд аль хэдийн байсан эсвэл файлд байхгүй тул хөндсөнгүй.');
  if (skipped) console.log(`${skipped} хүн шинээр бүртгүүлсэн тул алгаслаа.`);
} catch (error) {
  console.error(error.message);
  process.exitCode = 1;
}
