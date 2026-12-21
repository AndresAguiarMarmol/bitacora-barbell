'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const ROOT = path.resolve(__dirname, '..');
const html = fs.readFileSync(path.join(ROOT, 'index.html'), 'utf8');
const mainJs = fs.readFileSync(path.join(ROOT, 'assets/js/main.js'), 'utf8');
const css = fs.readFileSync(path.join(ROOT, 'assets/css/custom.css'), 'utf8');

test('Integridad DOM: todos los IDs referenciados en main.js existen en index.html', () => {
  const usedIds = [
    ...new Set([...mainJs.matchAll(/getElementById\(['"]([^'"]+)['"]\)/g)].map((m) => m[1])),
  ];
  assert.ok(usedIds.length > 25, 'Deben existir IDs de UI auditados');
  const missing = usedIds.filter((id) => !new RegExp(`id=["']${id}["']`).test(html));
  assert.deepEqual(missing, [], `IDs faltantes en index.html: ${missing.join(', ')}`);
});

test('RF-15: cero sinks DOM peligrosos (innerHTML, outerHTML, document.write, eval, new Function)', () => {
  const jsFiles = [
    'assets/js/data.js',
    'assets/js/security.js',
    'assets/js/barbell.js',
    'assets/js/firebase-config.js',
    'assets/js/cloud-sync.js',
    'assets/js/main.js',
    'assets/js/tailwind-config.js',
  ];
  for (const rel of jsFiles) {
    const raw = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    const codeOnly = raw.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/.*$/gm, '');
    const bad = codeOnly.match(/\b(innerHTML|outerHTML|document\.write|eval\s*\(|new\s+Function)\b/g);
    assert.equal(bad, null, `Sink peligroso detectado en ${rel}: ${bad}`);
  }
});

test('Seguridad HTML: CSP sin scripts inline, referrer no-referrer y SRI SHA-384 en CDNs', () => {
  const inlineScripts = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script>/gi)].filter(
    (m) => !/\bsrc\s*=/.test(m[1]) || m[2].trim().length > 0
  );
  assert.equal(inlineScripts.length, 0, 'No debe haber scripts inline en index.html');
  assert.match(html, /http-equiv="Content-Security-Policy"/);
  assert.doesNotMatch(html, /frame-ancestors/, 'frame-ancestors no debe ir en <meta> CSP');
  assert.match(html, /name="referrer"\s+content="no-referrer"/);
  assert.match(html, /integrity="sha384-vsrfeLOOY6KuIYKDlmVH5UiBmgIdB1oEf7p01YgWHuqmOHfZr374\+odEv96n9tNC"/);
  assert.match(html, /integrity="sha384-hJnF5AwidE18GSWTAGHv3ByzzvfNZ1Tcx5y1UUV3WkauuMCEzBJBMSwSt\/PUPXnM"/);
});

test('RNF-1, RNF-5: modales <dialog> nativos sin ARIA redundante, pestañas ARIA, color-scheme y footer oficial', () => {
  const htmlNoComments = html.replace(/<!--[\s\S]*?-->/g, '');
  const dialogs = htmlNoComments.match(/<dialog\b/g) || [];
  assert.equal(dialogs.length, 7);
  assert.doesNotMatch(htmlNoComments, /role=["']dialog["']|aria-modal=/);
  assert.ok(fs.existsSync(path.join(ROOT, 'firestore.rules')), 'firestore.rules debe existir');
  const rulesText = fs.readFileSync(path.join(ROOT, 'firestore.rules'), 'utf8');
  assert.match(rulesText, /encrypted\s+is\s+bool\s*&&\s*[\s\S]*encrypted\s*==\s*true/);
  assert.match(rulesText, /request\.auth\.uid\s*==\s*userId/);
  assert.match(html, /role="tablist"/);
  assert.equal((html.match(/role="tab"/g) || []).length, 6);
  assert.equal((html.match(/role="tabpanel"/g) || []).length, 6);
  assert.match(html, /name="color-scheme"\s+content="light dark"/);
  assert.match(html, /Análisis\/Diseño de Andrés Aguiar \| Santiago de Chile/);
  assert.match(css, /@media print/);
  assert.match(css, /overscroll-behavior:\s*contain/);
});

test('Privacidad Zero-PII: ningún archivo publicado contiene identificadores bancarios ni órdenes reales', () => {
  const filesToScan = [
    'index.html',
    'README.md',
    'AGENTS.md',
    'memory.md',
    'docs/constitution.md',
    'assets/js/data.js',
    'assets/js/barbell.js',
    'assets/js/security.js',
    'assets/js/firebase-config.js',
    'assets/js/cloud-sync.js',
    'assets/js/main.js',
    'assets/js/tailwind-config.js',
    'assets/css/custom.css',
    'firestore.rules',
    'firebase.json',
    'specs/001-bitacora-barbell/spec.md',
    'specs/001-bitacora-barbell/plan.md',
    'specs/001-bitacora-barbell/tasks.md',
    'specs/002-migracion-firebase/spec.md',
    'specs/002-migracion-firebase/plan.md',
    'specs/002-migracion-firebase/tasks.md',
  ];
  // Patrones ofuscados para detectar fugas accidentales de cuentas/órdenes personales sin exponerlos
  const forbiddenPatterns = [
    new RegExp(['0210', '341721'].join('')),
    new RegExp(['mxqx', 'qf2v'].join(''), 'i'),
    new RegExp(['mxqx', 's2cy'].join(''), 'i'),
    new RegExp(['2296', '67087'].join('')),
    new RegExp(['2296', '72020'].join('')),
    new RegExp(['2296', '77826'].join('')),
    new RegExp(['VANK', '_PRO'].join(''), 'i'),
    new RegExp(['3010', '0000'].join('')),
    new RegExp(['738', '817'].join('')),
  ];

  for (const rel of filesToScan) {
    const content = fs.readFileSync(path.join(ROOT, rel), 'utf8');
    for (const rx of forbiddenPatterns) {
      assert.doesNotMatch(content, rx, `Posible fuga de dato financiero real en ${rel}`);
    }
  }
});
