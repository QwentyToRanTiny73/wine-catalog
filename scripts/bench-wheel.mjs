// Локальный замер после npm run build. Время синхронной обработки и раскладки,
// без сетевых запросов, ожидания кадра или измерения скорости отрисовки на GPU.
import { preview } from 'vite';
import { chromium } from 'playwright';
import { BASE } from '../src/site/site.js';

const server = await preview({ preview: { host: '127.0.0.1', port: 0, open: false } });
let browser;
try {
  browser = await chromium.launch({ executablePath: process.env.CHROMIUM_PATH || undefined });
  const page = await browser.newPage({ viewport: { width: 1366, height: 950 }, reducedMotion: 'reduce' });
  const origin = 'http://127.0.0.1:' + server.httpServer.address().port;
  await page.goto(origin + BASE + 'aromaty/?v=Сира,Мерло,Шардоне', { waitUntil: 'networkidle' });
  const report = await page.evaluate(() => {
    const tones = document.querySelectorAll('.tone');
    if (tones.length !== 72 || document.querySelectorAll('.band').length !== 3) throw Error('Ожидалось 72 тона и 3 сорта');
    const observer = new MutationObserver(() => {});
    observer.observe(document.body, { childList: true, subtree: true, attributes: true });
    function measure(count, trigger) {
      const runs = [];
      for (let run = 0; run < 9; run++) {
        const start = performance.now();
        for (let i = 0; i < count; i++) {
          trigger(i);
          void document.body.offsetHeight;
        }
        runs.push({ ms: +(performance.now() - start).toFixed(2), mutations: observer.takeRecords().length });
      }
      return runs.sort((a, b) => a.ms - b.ms)[4];
    }
    const clicks = measure(36, (i) => tones[i % 18].dispatchEvent(new MouseEvent('click', { bubbles: true })));
    if (!tones[17].classList.contains('is-active')) throw Error('Не удалось выбрать тон');
    const pointer = (type, x) => tones[0].dispatchEvent(new PointerEvent(type, {
      bubbles: true, clientX: x, clientY: 500, pointerType: 'mouse',
    }));
    pointer('pointerover', 655);
    if (document.querySelector('#wheel-tip').hidden) throw Error('Нет подсказки');
    const moves = measure(100, (i) => pointer('pointermove', 655 + i % 5));
    observer.disconnect();
    return { clicks, moves };
  });
  console.log('Chromium', browser.version(), '· медиана 9 серий, мс и число изменений DOM');
  console.table({ '36 выборов тона': report.clicks, '100 движений в секторе': report.moves });
} finally {
  await browser?.close();
  await server.close();
}
