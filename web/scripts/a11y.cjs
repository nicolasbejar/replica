const { chromium } = require('playwright');
(async () => {
  // Usage: node scripts/a11y.cjs <path-to-axe.min.js> [base-url]
  // Needs Playwright with Chromium and a running preview server (npm run build && npm run preview).
  const axePath = process.argv[2];
  const base = process.argv[3] || 'http://localhost:4173/';
  const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
  const pages = ['#/', '#/explorer?city=pereira&cell=8966e65ad27ffff', '#/explorer?city=buenaventura&v=3d', '#/priorities', '#/validation', '#/methods'];
  let total = 0;
  for (const lang of ['en-US', 'es-CO']) for (const h of pages) {
    // Reduced motion: audit content in its final state, not mid-animation.
    const ctx = await b.newContext({ viewport: { width: 1280, height: 800 }, locale: lang, reducedMotion: 'reduce' });
    const p = await ctx.newPage();
    await p.goto(base + h, { waitUntil: 'load' }); await p.waitForTimeout(3500);
    await p.addScriptTag({ path: axePath });
    const r = await p.evaluate(async () => await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'best-practice'] } }));
    for (const v of r.violations) {
      total++;
      console.log(`[${lang} ${h}] ${v.impact} ${v.id}: ${v.help} (${v.nodes.length}) e.g. ${v.nodes[0].target.join(' ')} :: ${(v.nodes[0].failureSummary||'').split('\n').slice(0,2).join(' | ').slice(0,200)}`);
    }
    await ctx.close();
  }
  console.log('violations:', total);
  process.exitCode = total ? 1 : 0;
  await b.close();
})();
