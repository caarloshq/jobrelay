// Fontes que mudaram de método em 07/12/2026. Os exemplos repetem o formato que cada site respondia nesse dia.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerPagina, coletarDe as portais } from '../src/fontes/portais.js';
import { expandirConsultas, atualizarEntradas, coletarDe as gringas } from '../src/fontes/gringas.js';
import { readFileSync } from 'node:fs';
import { criarFontes } from '../src/fontes-registro.js';
import himalayas from '../src/fontes/careerops/providers/himalayas.mjs';
import jobicy from '../src/fontes/careerops/providers/jobicy.mjs';
import remoteok from '../src/fontes/careerops/providers/remoteok.mjs';
import { coletar as vagasux } from '../src/fontes/vagasux.js';

const pagina = corpo => ({ ok: true, headers: new Headers(), text: async () => corpo });

test('Dribbble lê cargo, empresa e local do card, nunca o texto do botão', () => {
  const card = (local) => `<li class="job-list-item "><a class="job-link" href="/jobs/309878-UI-Designer?source=index"></a><span class="job-board-job-company">Acme</span><h4 class="job-title job-board-job-title">UI Designer</h4><a href="/jobs/309878-UI-Designer">View job</a><div class="location-container"><svg class="icon location-icon"><path d="M1"></path></svg><span class="location">\n ${local}\n </span></div></li>`;
  const [v] = lerPagina(card('Remote'), 'dribbble');
  assert.deepEqual([v.titulo, v.empresa, v.remoto, v.link], ['UI Designer', 'Acme', true, 'https://dribbble.com/jobs/309878-UI-Designer']);
  assert.equal(lerPagina(card('Berlin, Germany'), 'dribbble')[0].remoto, null);
});

test('Authentic Jobs sai do feed oficial, com empresa separada do cargo', () => {
  const [v] = lerPagina('<rss><item><title>Product Designer at Acme</title><link>https://authenticjobs.com/job/40036/acme-product-designer/</link><pubDate>Fri, 04 Dec 2026 18:45:32 GMT</pubDate><description>Resumo…</description></item></rss>', 'authenticjobs');
  assert.deepEqual([v.titulo, v.empresa, v.publicadaEm.slice(0, 10), v.descricaoPendente], ['Product Designer', 'Acme', '2026-12-04', true]);
});

test('Trampos usa a lista pública, separa remoto, híbrido e presencial e só abre a descrição das remotas', async () => {
  const pedidos = [];
  const o = (id, extra) => ({ id, name: 'Designer', company: { name: 'Acme' }, published_at: '2026-12-03T10:00:00.000-03:00', twitter_share_url: `http://twitter.com/share?url=http://trampos.co/oportunidades/${id}-designer`, ...extra });
  const r = await portais([{ id: 'trampos', enabled: true }], { termos: ['designer'], fetchImpl: async url => {
    pedidos.push(url);
    if (/opportunities\/1$/.test(url)) return pagina(JSON.stringify({ opportunity: { description: 'Desenhar </script> telas' } }));
    return pagina(JSON.stringify({ opportunities: [o(1, { home_office: true }), o(2, { hybrid: true, city: 'São Paulo ', state: 'SP' }), o(3, { city: 'Campinas', state: 'SP' })], pagination: { total_pages: 1 } }));
  } });
  assert.deepEqual(r.vagas.map(v => v.modelo), ['remoto', 'hibrido', 'presencial']);
  assert.equal(r.vagas[0].empresa, 'Acme');
  assert.match(r.vagas[0].descricao, /Desenhar/);
  assert.equal(pedidos.length, 2);
});

test('Trampos guarda o que leu quando um termo falha, aceita % no título e não presume presencial', async () => {
  const o = (id, name, extra) => ({ id, name, twitter_share_url: `http://twitter.com/share?url=http%3A%2F%2Ftrampos.co%2Foportunidades%2F${id}-designer&text=${name}`, ...extra });
  const r = await portais([{ id: 'trampos', enabled: true }], { termos: ['a', 'b'], fetchImpl: async url => /tr=b/.test(url) ? { ok: false, status: 500 }
    : pagina(JSON.stringify({ opportunities: [o(1, 'Designer 100% criativo', { city: 'Campinas' }), o(2, 'Product Designer Remoto', { city: 'São Paulo' }), o(3, 'Designer')], pagination: { total_pages: 1 } })) });
  assert.equal(r.vagas.length, 3);
  assert.deepEqual(r.vagas.map(v => v.modelo === 'presencial'), [true, false, false]);
  assert.equal(r.contador.falhas, 1);
  assert.match(r.porFonte.Trampos.erro, /parcial/);
});

test('Himalayas preserva a primeira página quando a segunda falha, e portal zerado aparece como falha', async () => {
  let n = 0; const job = { title: 'Product Designer', applicationLink: 'https://himalayas.app/jobs/1', locationRestrictions: ['Brazil'] };
  const itens = await himalayas.fetch({ search: 'ux' }, { fetchJson: async () => { if (++n > 1) throw new Error('HTTP 429'); return { totalCount: 40, jobs: [job] }; } });
  assert.equal(itens.length, 1);
  assert.match(itens.parcial, /429/);
  const r = await gringas([{ name: 'A', provider: 'a', enabled: true }, { name: 'B', provider: 'b', enabled: true }], async id => ({ fetch: async () => id === 'a' ? [] : itens }), {}, { consultas_estreitas: [] });
  assert.match(r.porFonte.A.erro, /nenhum item/);
  assert.match(r.porFonte.B.erro, /parcial/);
  assert.equal(r.porFonte.B.brutas, 1);
});

test('Trampos com outro formato vira falha', async () => {
  const r = await portais([{ id: 'trampos', enabled: true }], { termos: ['designer'], fetchImpl: async () => pagina('{"erro":1}') });
  assert.equal(r.contador.falhas, 1);
});

test('Himalayas busca por cargo e país e para na última página', async () => {
  const urls = [];
  const ctx = { fetchJson: async url => { urls.push(url); return { totalCount: 25, jobs: [{ title: 'Product Designer', companyName: 'Acme', applicationLink: `https://himalayas.app/jobs/${urls.length}`, locationRestrictions: ['Brazil'], description: '<p>Texto</p>' }] }; } };
  const r = await himalayas.fetch({ search: 'product designer', country: 'BR' }, ctx);
  assert.equal(urls.length, 2);
  assert.match(urls[0], /search\?q=product%20designer&country=BR&page=1$/);
  assert.equal(r[0].description, '<p>Texto</p>');
  await assert.rejects(himalayas.fetch({ search: 'x' }, { fetchJson: async () => ({}) }));
});

test('recorte de design só entra quando a busca é de design', async () => {
  const fontes = [{ provider: 'jobicy', design: { industry: 'design-multimedia' } }, { provider: 'remoteok', design: { tag: 'design' } }];
  const design = expandirConsultas(fontes, { consultas_estreitas: ['product designer'] });
  const outra = expandirConsultas(fontes, { consultas_estreitas: ['product owner', 'ux writer'] });
  const urls = []; const ctx = { fetchJson: async u => { urls.push(u); return u.includes('remoteok') ? [] : { jobs: [] }; } };
  for (const e of [design[0], outra[0]]) await jobicy.fetch(e, ctx);
  for (const e of [design[1], outra[1]]) await remoteok.fetch(e, ctx);
  assert.deepEqual(urls.map(u => /design/.test(u)), [true, false, true, false]);
});

test('Vagas UX sem a lista conhecida acusa falha', async t => {
  const real = globalThis.fetch; t.after(() => { globalThis.fetch = real; });
  globalThis.fetch = async () => ({ ok: true, status: 200, text: async () => '<html>site novo</html>' });
  const { contador } = await vagasux();
  assert.equal(contador.falhas, 3);
  assert.match(contador.erro, /lista de vagas/);
});

test('instalação existente recebe o método novo sem perder as próprias escolhas, e Torre fica fora', () => {
  const r = atualizarEntradas([{ provider: 'himalayas', enabled: false }, { provider: 'torre', enabled: true }, { provider: 'remotive', enabled: true }]);
  assert.deepEqual(r, [{ search: '', country: 'BR', provider: 'himalayas', enabled: false }, { provider: 'remotive', enabled: true }]);
  assert.deepEqual(expandirConsultas(r, { consultas_estreitas: ['product owner', 'po'] }).filter(f => f.provider === 'himalayas').map(f => f.search), ['product owner', 'po']);
});

test('Vagas UX sai da rodada também para quem é de design', () => {
  const nomes = criarFontes({ perfil: { cargo_alvo: 'Product Designer' } }).map(f => f.NOME);
  assert.ok(nomes.includes('UX Jobs') && !nomes.includes('Vagas UX'));
});

test('portais internacionais leem a configuração da instalação, não a pasta do núcleo', () => {
  const fonte = readFileSync(new URL('../src/fontes/gringas.js', import.meta.url), 'utf8');
  assert.match(fonte, /const CONFIG = join\(DIR_CONFIG, 'fontes-gringas\.json'\)/);
});
