import { execSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const root = process.cwd();
execSync('npx tailwindcss -c tailwind.config.js -i www/tailwind.css -o www/app.css --minify', {
  stdio: 'inherit',
  cwd: root
});

fs.mkdirSync('www/vendor', { recursive: true });
fs.copyFileSync(
  'node_modules/chart.js/dist/chart.umd.min.js',
  'www/vendor/chart.umd.min.js'
);

const dataOut = path.join(root, 'www', 'data');
fs.mkdirSync(path.join(dataOut, 'prices'), { recursive: true });
fs.copyFileSync(path.join(root, 'data', 'set100.json'), path.join(dataOut, 'set100.json'));
const prices = path.join(root, 'data', 'prices');
if (fs.existsSync(prices)) {
  for (const name of fs.readdirSync(prices)) {
    if (!name.endsWith('.json')) continue;
    fs.copyFileSync(path.join(prices, name), path.join(dataOut, 'prices', name));
  }
}
console.log('web bundle ready');
