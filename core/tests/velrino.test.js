import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  NOME, MAX_CONSULTAS, MAX_PAGINAS, POR_PAGINA,
  coletarDe, paraVaga, linkOriginal, termosDeBusca, urlConsulta, dataIso, buscarGithub,
} from '../src/fontes/velrino.js';
import { criarFontes } from '../src/fontes-registro.js';
import { fontesAtivas } from '../src/mercado.js';
import { juntar } from '../src/dedupe.js';
import { ARQUIVOS_COMPARTILHADOS } from '../scripts/sincronizar-fontes.mjs';

// Fixtures fictícias no formato das issues públicas; nenhuma chamada de rede.
const corpo = ({ titulo, empresa = 'Empresa fictícia', local, original, publicado = '2026-11-20', comp }) => [
  '## Company', empresa,
  '## Job title', titulo,
  ...(local === undefined ? [] : ['## Eligible location', local]),
  '## Responsibilities', 'Conduzir discovery e entregas.',
  '## Requirements', 'Experiência comprovada na função.',
  ...(comp ? ['## Compensation', comp] : []),
  '## Application and working conditions', 'Full-time.',
  '## Original posting and application', original,
  '## Source key', 'fixture-key',
  '## Published on', publicado,
  '## Last checked', '2026-12-01',
  '## Classification', 'fixture',
].join('\n');
const issue = (id, opcoes, extra = {}) => ({
  id, number: id % 1000, state: 'open', title: `${opcoes.titulo} at ${opcoes.empresa || 'Empresa fictícia'}`,
  html_url: `https://github.com/velrino/jobs/issues/${id % 1000}`,
  repository_url: 'https://api.github.com/repos/velrino/jobs',
  labels: [{ name: 'work:remote' }], created_at: '2026-12-03T10:00:00Z',
  body: corpo(opcoes), ...extra,
});
const resposta = (items, extra = {}) => ({ total_count: items.length, incomplete_results: false, items, ...extra });
const consulta = url => new URL(url).searchParams.get('q');

const design = { consultas_estreitas: ['product designer', 'ux designer'], titulo_aceito: { 'product designer': 20, 'ux designer': 18 } };

test('perfil de design: uma frase por consulta, só issues abertas e remotas, URL original e issue separadas', async () => {
  const urls = [];
  const aberta = issue(1001, { titulo: 'Senior Product Designer', local: 'Remote - Worldwide', original: '[Apply here](https://job-boards.greenhouse.io/exemplo/jobs/123)' });
  const itens = [
    aberta,
    issue(1002, { titulo: 'Product Designer', original: 'https://example.com/a' }, { state: 'closed' }),
    issue(1003, { titulo: 'Product Designer', original: 'https://example.com/b' }, { labels: [{ name: 'work:hybrid' }] }),
    issue(1004, { titulo: 'Product Designer', original: 'https://example.com/c' }, { pull_request: {} }),
    issue(1005, { titulo: 'Product Designer', local: 'United States', original: 'https://example.com/d' }),
    issue(1006, { titulo: 'Product Designer', original: 'https://example.com/e' }, { repository_url: 'https://api.github.com/repos/outra/vagas' }),
  ];
  const r = await coletarDe({ perfil: { cargo_alvo: 'Product Designer' }, palavras: design, pausaMs: 0,
    buscarJson: async url => { urls.push(url); return consulta(url).includes('"ux designer"') ? resposta([aberta]) : resposta(itens); } });
  assert.equal(urls.length, 2);
  for (const url of urls) {
    const q = consulta(url);
    assert.match(q, /^repo:velrino\/jobs is:issue is:open label:"work:remote" in:title "[^",]+"$/);
    assert.equal(new URL(url).searchParams.get('per_page'), String(POR_PAGINA));
  }
  assert.deepEqual(urls.map(u => consulta(u).match(/"([^"]+)"$/)[1]), ['product designer', 'ux designer']);
  assert.equal(r.contador.status, 'ok');
  assert.equal(r.vagas.length, 1);
  const [v] = r.vagas;
  assert.equal(v.idExterno, 'velrino:1001');
  assert.equal(v.fonte, NOME);
  assert.equal(v.titulo, 'Senior Product Designer');
  assert.equal(v.empresa, 'Empresa fictícia');
  assert.equal(v.link, 'https://job-boards.greenhouse.io/exemplo/jobs/123');
  assert.equal(v.linkIssue, 'https://github.com/velrino/jobs/issues/1');
  assert.equal(v.publicadaEm, '2026-11-20T00:00:00.000Z');
  assert.equal(v.conferidaNaFonteEm, '2026-12-01T00:00:00.000Z');
  assert.equal(v.validada, false);
  assert.equal(v.remoto, true); assert.equal(v.modelo, 'remoto');
  assert.equal(v.pais, null); assert.equal(v.local, 'Remote - Worldwide');
  assert.equal(v.elegibilidadeLatam, true);
  assert.match(v.descricao, /Responsibilities: Conduzir discovery/);
});

test('Product Manager: termos vêm das palavras e, sem elas, do cargo; local ausente fica desconhecido', async () => {
  assert.deepEqual(termosDeBusca({ cargo_alvo: 'Product Manager' }, {}), ['Product Manager']);
  assert.deepEqual(termosDeBusca({ cargo_alvo: 'Product Manager' }, { titulo_aceito: { 'product manager': 20, 'Product  Manager': 5, 'group "product" manager': 10 } }), ['product manager', 'group product manager']);
  assert.deepEqual(termosDeBusca({ cargo_alvo: 'Designer' }, { consultas_estreitas: ['product manager'], titulo_aceito: { 'designer': 1 } }), ['product manager']);
  assert.deepEqual(termosDeBusca({}, {}), []);

  const urls = [];
  const pm = issue(2001, { titulo: 'Product Manager', original: 'Original: https://jobs.lever.co/exemplo/abc-123.', comp: 'USD 120,000 - 150,000 per year', publicado: 'não informado' });
  const r = await coletarDe({ perfil: { cargo_alvo: 'Product Manager' }, palavras: {}, pausaMs: 0, buscarJson: async url => { urls.push(url); return resposta([pm]); } });
  assert.equal(urls.length, 1);
  assert.match(consulta(urls[0]), /in:title "Product Manager"$/);
  const [v] = r.vagas;
  assert.equal(v.link, 'https://jobs.lever.co/exemplo/abc-123');
  assert.equal(v.local, null); assert.equal(v.pais, null);
  assert.equal(v.elegibilidadeLatam, null);
  assert.equal(v.publicadaEm, null, 'created_at não substitui a data do anúncio');
  assert.equal(v.salarioBruto, null);
  assert.equal(v.remuneracaoTexto, 'USD 120,000 - 150,000 per year');
  assert.match(v.descricao, /Compensation: USD 120,000 - 150,000 per year/);
});

test('URL original: Markdown ou pura, nunca a issue, credencial ou esquema não HTTP', () => {
  assert.equal(linkOriginal('[Vaga](https://careers.example.com/jobs/1 "titulo")'), 'https://careers.example.com/jobs/1');
  assert.equal(linkOriginal('<https://careers.example.com/jobs/2>'), 'https://careers.example.com/jobs/2');
  assert.equal(linkOriginal('https://github.com/velrino/jobs/issues/9'), null);
  assert.equal(linkOriginal('[x](javascript:alert(1)) https://user:pw@example.com/job'), null);
  assert.equal(linkOriginal('http://127.0.0.1/job'), null);
  assert.equal(linkOriginal('Veja https://github.com/velrino/jobs/issues/9 ou https://jobs.example.org/9'), 'https://jobs.example.org/9');
  assert.equal(paraVaga(issue(3001, { titulo: 'Product Manager', original: 'https://github.com/velrino/jobs/issues/1' })), null, 'issue sem anúncio original não vira vaga');
  assert.equal(paraVaga(issue(3002, { titulo: 'Product Manager', original: 'Candidatura pelo site da empresa.' })), null);
  const v = paraVaga(issue(3003, { titulo: 'Product Manager', original: 'https://jobs.example.org/3003' }));
  assert.equal(v.link, 'https://jobs.example.org/3003');
  assert.equal(v.linkIssue, 'https://github.com/velrino/jobs/issues/3');
  assert.equal(dataIso('2026-02-31'), null);
  assert.equal(dataIso('2026-11-20T08:30:00-03:00'), '2026-11-20T11:30:00.000Z');
});

test('vazio válido difere de falha; incompleta, corte de páginas e de termos ficam parciais', async () => {
  const pm = { cargo_alvo: 'Product Manager' };
  const vazia = await coletarDe({ perfil: pm, palavras: {}, pausaMs: 0, buscarJson: async () => resposta([]) });
  assert.equal(vazia.contador.status, 'vazia'); assert.equal(vazia.contador.falhas, 0); assert.equal(vazia.contador.completa, true);

  const nula = await coletarDe({ perfil: pm, palavras: {}, pausaMs: 0, buscarJson: async () => null });
  assert.equal(nula.contador.status, 'erro'); assert.equal(nula.contador.falhas, 1); assert.equal(nula.vagas.length, 0);

  const incompleta = await coletarDe({ perfil: pm, palavras: {}, pausaMs: 0, buscarJson: async () => resposta([], { incomplete_results: true }) });
  assert.equal(incompleta.contador.status, 'parcial'); assert.equal(incompleta.contador.incompleta, true);

  let chamadas = 0;
  const cheia = Array.from({ length: POR_PAGINA }, () => ({}));
  const corte = await coletarDe({ perfil: pm, palavras: {}, pausaMs: 0, buscarJson: async () => { chamadas++; return { total_count: 500, incomplete_results: false, items: cheia }; } });
  assert.equal(chamadas, MAX_PAGINAS);
  assert.equal(corte.contador.status, 'parcial'); assert.equal(corte.contador.truncada, true);

  const muitos = { consultas_estreitas: ['a1', 'a2', 'a3', 'a4', 'a5', 'a6'] };
  const urls = [];
  const termos = await coletarDe({ perfil: {}, palavras: muitos, pausaMs: 0, buscarJson: async url => { urls.push(url); return resposta([]); } });
  assert.equal(urls.length, MAX_CONSULTAS);
  assert.equal(termos.contador.status, 'parcial');

  const sem = await coletarDe({ perfil: {}, palavras: {}, buscarJson: async () => { throw new Error('não deveria consultar'); } });
  assert.equal(sem.contador.status, 'sem_consulta'); assert.equal(sem.contador.consultadas, 0);

  const misto = await coletarDe({ perfil: {}, palavras: { consultas_estreitas: ['product manager', 'product owner'] }, pausaMs: 0,
    buscarJson: async url => { if (consulta(url).includes('owner')) throw new Error('HTTP 500'); return resposta([]); } });
  assert.equal(misto.contador.status, 'parcial'); assert.equal(misto.contador.falhas, 1); assert.match(misto.contador.erro, /HTTP 500/);
});

test('limite da API (403/429) interrompe as consultas restantes e fica explícito', async () => {
  for (const codigo of [403, 429]) {
    const urls = [];
    const r = await coletarDe({ perfil: {}, palavras: { consultas_estreitas: ['product manager', 'product owner', 'head of product'] }, pausaMs: 0,
      buscarJson: async url => { urls.push(url); if (urls.length === 2) throw new Error(`HTTP ${codigo}`); return resposta([]); } });
    assert.equal(urls.length, 2, 'não consulta o terceiro termo depois do limite');
    assert.equal(r.contador.limiteApi, true);
    assert.equal(r.contador.status, 'parcial');
    assert.ok(r.contador.avisos.some(a => /Limite de requisições/.test(a)));
  }
  const bloqueada = await coletarDe({ perfil: { cargo_alvo: 'Product Manager' }, palavras: {}, pausaMs: 0, buscarJson: async () => { throw new Error('HTTP 403'); } });
  assert.equal(bloqueada.contador.status, 'erro');
});

test('transporte padrão: 403 vira erro HTTP numa única tentativa, sem rede', async () => {
  const original = globalThis.fetch;
  let chamadas = 0, cabecalhos;
  globalThis.fetch = async (_url, init) => { chamadas++; cabecalhos = init.headers; return { ok: false, status: 403 }; };
  try {
    await assert.rejects(buscarGithub(urlConsulta('Product Manager')), /HTTP 403/);
    assert.equal(chamadas, 1);
    assert.equal(cabecalhos.Accept, 'application/vnd.github+json');
    assert.equal('Authorization' in cabecalhos, false);
  } finally { globalThis.fetch = original; }
});

test('dedupe: qualquer outra fonte vence a Velrino e herda o alias', () => {
  const link = 'https://job-boards.greenhouse.io/exemplo/jobs/123';
  const nova = () => paraVaga(issue(4001, { titulo: 'Product Manager', original: link }));
  const direta = () => ({ idExterno: 'greenhouse:exemplo:123', fonte: 'Greenhouse', camada: 'API', titulo: 'Product Manager', empresa: 'Empresa fictícia', link, descricao: null });
  for (const lista of [[nova(), direta()], [direta(), nova()]]) {
    const { vagas, colisoes } = juntar(lista);
    assert.equal(colisoes, 1); assert.equal(vagas.length, 1);
    assert.equal(vagas[0].fonte, 'Greenhouse');
    assert.ok(vagas[0].idsAlternativos.includes('velrino:4001'));
    assert.ok(vagas[0].tambemVistoEm.includes(NOME));
    assert.ok(vagas[0].descricao, 'lacuna preenchida pela Velrino');
  }
  const desconhecida = { ...direta(), idExterno: 'outra:1', fonte: 'Fonte sem prioridade' };
  assert.equal(juntar([nova(), desconhecida]).vagas[0].fonte, 'Fonte sem prioridade');
});

test('registro: fonte ligada ao perfil, respeita desligamento e mercado, e catálogo/sincronizador a conhecem', async () => {
  const urls = [];
  const buscarVelrino = async url => { urls.push(url); return resposta([issue(5001, { titulo: 'Product Manager', original: 'https://jobs.example.org/5001' })]); };
  const fontes = criarFontes({ perfil: { cargo_alvo: 'Product Manager' }, palavras: {}, buscarVelrino });
  const fonte = fontes.find(f => f.NOME === NOME);
  assert.ok(fonte);
  const r = await fonte.coletar();
  assert.match(consulta(urls[0]), /"Product Manager"$/);
  assert.equal(r.vagas[0].idExterno, 'velrino:5001');

  assert.equal(criarFontes({ perfil: { cargo_alvo: 'Product Manager', fontes_desligadas: [NOME] }, palavras: {} }).some(f => f.NOME === NOME), false);
  for (const foco of ['nacional', 'internacional', 'ambos']) assert.ok(fontesAtivas(fontes, { mercado: { foco } }).some(f => f.NOME === NOME), foco);

  const catalogo = JSON.parse(readFileSync(new URL('../config/modelos/config/catalogo-fontes.json', import.meta.url), 'utf8'));
  assert.deepEqual(catalogo.fontes.find(f => f.id === 'velrino'), { id: 'velrino', nome: NOME, modo: 'coletor', arquivo: 'src/fontes/velrino.js', nicho: 'configuravel' });
  assert.ok(ARQUIVOS_COMPARTILHADOS.includes('src/fontes/velrino.js'));
  assert.ok(ARQUIVOS_COMPARTILHADOS.includes('test/velrino.test.js'));
});
