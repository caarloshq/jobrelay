import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync, spawnSync } from 'node:child_process';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const script = path.join(root, 'core/scripts/gerar-guia-chat.py');
const guidePath = 'docs/COMECAR-NO-CHAT.md';

test('guia de chat reproduz o catálogo, onboarding e modelo atuais; detecta e regenera alterações', t => {
  execFileSync('python3', [script, '--check']);
  const guide = fs.readFileSync(path.join(root, guidePath), 'utf8');
  assert.match(guide, /Última pergunta do onboarding: busca diária/);
  assert.match(guide, /todos os dias às 8h, no seu fuso horário/);
  assert.match(guide, /Aguarde confirmação explícita/);
  const file = 'core/config/modelos/config/catalogo-fontes.json';
  const catalog = JSON.parse(fs.readFileSync(path.join(root, file), 'utf8'));
  assert.match(guide, new RegExp(`Total: ${catalog.fontes.length} fontes`));
  for (const source of catalog.fontes) assert.ok(guide.includes(`| ${source.nome} | ${source.id} |`), source.nome);
  const model = JSON.parse(fs.readFileSync(path.join(root, 'docs/modelo-notion/quadro.json'), 'utf8'));
  for (const name of Object.keys(model.propriedades)) assert.ok(guide.includes(`| ${name} |`), name);
  assert.equal(new Set(guide.match(/raw\.githubusercontent\.com\/[^\s)`]+\/docs\/img\/apify\/[^\s)`]+\.webp/g) || []).size, 3);
  assert.ok(guide.indexOf('### Imagens originais do onboarding') < guide.indexOf('## 2. Adapt-resume'));
  assert.match(guide, /parcela determinística/);
  assert.match(guide, /Portas de passagem/);
  assert.match(guide, /17 separadores TAB/);
  assert.match(guide, /nível II como pleno/);
  assert.match(guide, /Continue o lote seguinte na mesma rodada/);
  assert.match(guide, /URL\/ID exato do painel privado/);
  assert.match(guide, /registro de cobertura com uma linha por ID de fonte/);
  assert.match(guide, /teto 55%/);
  assert.match(guide, /Sheets \(18\): Vaga \|/);
  const sheetFields = guide.match(/^Sheets \(18\): (.+)$/m)[1].split(' | ');
  assert.deepEqual(new Set(sheetFields), new Set(Object.keys(model.propriedades).filter(name => name !== 'Currículo (caminho)')));
  const fixture = fs.mkdtempSync(path.join(os.tmpdir(), 'jobrelay-chat-fixture-'));
  t.after(() => fs.rmSync(fixture, { recursive: true, force: true }));
  const paths = [...guide.matchAll(/^- `([^`]+)`: `[a-f0-9]{64}`$/gm)].map(match => match[1]);
  for (const name of [...paths, guidePath]) {
    const target = path.join(fixture, name);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    fs.copyFileSync(path.join(root, name), target);
  }
  catalog.fontes.push({ id: 'fixture', nome: 'Portal Fixture', modo: 'coletor' });
  fs.writeFileSync(path.join(fixture, file), JSON.stringify(catalog));
  const html = path.join(fixture, 'app/onboarding/index.html');
  fs.writeFileSync(html, fs.readFileSync(html, 'utf8').replace('Seu nome</label>', 'Nome completo para currículo</label>'));
  assert.notEqual(spawnSync('python3', [script, '--root', fixture, '--check']).status, 0);
  execFileSync('python3', [script, '--root', fixture]);
  execFileSync('python3', [script, '--root', fixture, '--check']);
  const updated = fs.readFileSync(path.join(fixture, guidePath), 'utf8');
  assert.match(updated, /\| Portal Fixture \|/);
  assert.match(updated, /Nome completo para currículo/);
});
