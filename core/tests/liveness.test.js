import { test } from 'node:test';
import assert from 'node:assert/strict';
import { lerStatus, estaViva, lerData, lerTitulo } from '../src/liveness.js';
import { lerRss } from '../src/fontes/vagasremotas.js';
import { limparHtml } from '../src/util.js';

test('le o campo status', () => {
  assert.equal(lerStatus('...{"id":1,"status":"published","x":2}...'), 'published');
  assert.equal(lerStatus('...{"status":"frozen"}...'), 'frozen');
  assert.equal(lerStatus('sem status nenhum'), null);
});

test('published e viva, frozen e morta', () => {
  // Medido em 2026-07-29: localiza.gupy.io/jobs/11130005 serviu "frozen",
  // gruposysmap.gupy.io serviu "published".
  assert.equal(estaViva('published'), true);
  assert.equal(estaViva('frozen'), false);
  assert.equal(estaViva('closed'), false);
});

test('status desconhecido nao e o mesmo que morto', () => {
  assert.equal(estaViva(null), null);
  assert.notEqual(estaViva(null), false);
});

test('ARMADILHA: a string "Inscricoes encerradas" aparece nas duas paginas', () => {
  // Este teste existe para impedir que alguem volte a usar a string como sinal.
  // Ela e label do bundle e vem no HTML de vaga viva TAMBEM. Usa-la descarta tudo.
  const htmlViva = '<html>...Inscrições encerradas...{"status":"published"}</html>';
  const htmlMorta = '<html>...Inscrições encerradas...{"status":"frozen"}</html>';

  assert.ok(htmlViva.includes('Inscrições encerradas'));
  assert.ok(htmlMorta.includes('Inscrições encerradas'));

  assert.equal(estaViva(lerStatus(htmlViva)), true);
  assert.equal(estaViva(lerStatus(htmlMorta)), false);
});

test('le data de publicacao do HTML', () => {
  assert.equal(lerData('{"publishedDate":"2026-04-20T10:00:00.000Z"}').slice(0, 10), '2026-04-20');
  assert.equal(lerData('{"publishedAt":"2026-07-01T10:00:00.000Z"}').slice(0, 10), '2026-07-01');
  assert.equal(lerData('sem data'), null);
});

test('le o titulo limpando o prefixo do Gupy', () => {
  assert.equal(lerTitulo('<title>Job Page | PRODUCT DESIGNER SÊNIOR | REMOTO</title>'), 'PRODUCT DESIGNER SÊNIOR | REMOTO');
  assert.equal(lerTitulo('<title>Página da Vaga | Product Designer</title>'), 'Product Designer');
});

test('parser de RSS do WP Job Manager', () => {
  const xml = `<rss><channel>
    <item>
      <title><![CDATA[Product Designer Sênior]]></title>
      <link>https://vagasremotas.com.br/vaga/product-designer-senior/</link>
      <description><![CDATA[<p>Vaga <b>remota</b> para designer.</p>]]></description>
      <pubDate>Tue, 28 Jul 2026 10:00:00 +0000</pubDate>
    </item>
    <item>
      <title>UX Designer</title>
      <link>https://vagasremotas.com.br/vaga/ux-designer/</link>
      <pubDate>Mon, 27 Jul 2026 10:00:00 +0000</pubDate>
    </item>
  </channel></rss>`;

  const itens = lerRss(xml);
  assert.equal(itens.length, 2);
  assert.equal(itens[0].titulo, 'Product Designer Sênior');
  assert.equal(itens[0].descricao, 'Vaga remota para designer.');
  assert.ok(itens[0].link.startsWith('https://'));
});

test('RSS vazio ou invalido nao estoura', () => {
  assert.deepEqual(lerRss(''), []);
  assert.deepEqual(lerRss(null), []);
  assert.deepEqual(lerRss('<rss><channel></channel></rss>'), []);
});

test('decodifica entidade nomeada do Latin-1', () => {
  assert.equal(limparHtml('concep&ccedil;&atilde;o de solu&ccedil;&otilde;es'), 'concepção de soluções');
  assert.equal(limparHtml('Product Designer S&ecirc;nior'), 'Product Designer Sênior');
  assert.equal(limparHtml('Design System que sustenta tudo &mdash; atuando'), 'Design System que sustenta tudo — atuando');
});

test('Vagas Remotas: rotulo de dolar so casa no texto limpo', async () => {
  const { pagaEmDolar } = await import('../src/fontes/vagasremotas.js');
  // No HTML cru o rotulo vem partido por tag, entao o regex falhava em silencio.
  assert.equal(pagaEmDolar('<h2>Senior Product Designer</h2><span>Vaga em</span> <b>Dólar</b>'), true);
  assert.equal(pagaEmDolar('<h2>Product Designer</h2><span>CLT</span>'), false);
});

test('tag escapada do Greenhouse não vaza como texto', () => {
  // A ordem importa: decodificar vem primeiro. A vaga da Arco chegou na fila
  // com `<div class="content-intro">` cru no meio da descrição.
  const greenhouse = '&lt;div class="content-intro"&gt;&lt;strong&gt;Arcotech&lt;/strong&gt; time de tecnologia&lt;/div&gt;';
  const limpo = limparHtml(greenhouse);
  assert.equal(limpo.includes('<div'), false, 'tag escapada tem que sumir');
  assert.equal(limpo.includes('class='), false);
  assert.match(limpo, /Arcotech.*time de tecnologia/);
});

test('InHire resolve o ID pela API de detalhe, corrige o slug e recupera a descrição', async () => {
  const { validar } = await import('../src/liveness.js');
  const id = '531a116c-4947-451a-9409-1d83a222622d';
  const r = await validar(`https://dataside.inhire.app/vagas/${id}/-`, {
    json: async (url, opts) => {
      assert.equal(url, `https://api.inhire.app/job-posts/public/pages/${id}`);
      assert.equal(opts.headers['X-Tenant'], 'dataside');
      return { jobId: id, displayName: 'Analista de Dataviz [Banco de Talentos]', status: 'published', description: '<p>Descrição completa</p>', workplaceType: 'Remote' };
    },
    texto: async () => { throw new Error('SPA não deve ser consultada'); },
  });
  assert.equal(r.validada, true);
  assert.equal(r.titulo, 'Analista de Dataviz [Banco de Talentos]');
  assert.match(r.link, /analista-de-dataviz-banco-de-talentos$/);
  assert.equal(r.descricao, 'Descrição completa');
  assert.equal(r.remoto, true);
});

test('Greenhouse e Lever recuperam dados do anúncio individual em vez do snippet', async () => {
  const { validar } = await import('../src/liveness.js');
  const gh = await validar('https://job-boards.greenhouse.io/empresa/jobs/123', {
    json: async url => {
      assert.match(url, /boards-api\.greenhouse\.io\/v1\/boards\/empresa\/jobs\/123/);
      return { id: 123, title: 'Analista Pleno', content: '<p>SQL e BI</p>', absolute_url: 'https://job-boards.greenhouse.io/empresa/jobs/123', updated_at: '2026-12-01T00:00:00Z' };
    },
  });
  assert.equal(gh.validada, true);
  assert.equal(gh.descricao, 'SQL e BI');
  assert.equal(gh.publicadaEm, null);
  const id = 'b12b8c04-0e7c-49c8-9e5e-48d8ea577201';
  const lever = await validar(`https://jobs.lever.co/empresa/${id}`, {
    json: async () => ({ id, text: 'Analista Pleno', descriptionPlain: 'Análise de dados', hostedUrl: `https://jobs.lever.co/empresa/${id}` }),
  });
  assert.equal(lever.validada, true);
  assert.equal(lever.descricao, 'Análise de dados');
});

test('casca JS, login e status desconhecido não comprovam inscrição', async () => {
  const { validar, interpretarPagina, estaViva } = await import('../src/liveness.js');
  assert.equal(estaViva('pending'), null);
  assert.equal(interpretarPagina('<html><script>{"status":"active"}</script><p>This website need Javascript.</p></html>', 'https://empresa.example/vaga/1').validada, false);
  const r = await validar('https://duxcompany.inhire.app/vagas/ce9ef7b9-a4eb-4703-b0e4-5ac2c57edb08/-', {
    json: async () => ({ jobId: 'diferente', displayName: 'Outra vaga', status: 'published' }),
    texto: async () => '<html><h1>Login</h1></html>',
  });
  assert.equal(r.validada, false);
  assert.equal(r.encerrada, false);
});

test('JobPosting individual com CTA confirma; Remotar encerrada não entra como aberta', async () => {
  const { interpretarPagina } = await import('../src/liveness.js');
  const u = 'https://empresa.example/jobs/analista';
  const job = JSON.stringify({ '@type': 'JobPosting', url: u, title: 'Analista', description: '<p>SQL e BI</p>' });
  const html = `<script type="application/ld+json">${job}</script><button>Apply now</button>`;
  assert.equal(interpretarPagina(html, u).validada, true);
  assert.equal(interpretarPagina(html.replace('<button>Apply now</button>', ''), u).validada, false);
  assert.equal(interpretarPagina('<p>Esta vaga foi encerrada</p>', 'https://remotar.com.br/job/175157/zallpy-digital/analista-de-dados-pleno').encerrada, true);
});

test('CTA desativado ou link vazio não comprova inscrição', async () => {
  const { interpretarPagina } = await import('../src/liveness.js');
  const u = 'https://empresa.example/job/analista';
  const desc = '<h1>Analista</h1><section class="job-description">Descrição da vaga com informações de análise de dados, SQL, relatórios, experiência e requisitos.</section>';
  for (const cta of ['<button disabled>Apply now</button>', '<button aria-disabled="true">Apply</button>', '<a href="#">Apply</a>', '<a href="">Apply</a>']) {
    assert.equal(interpretarPagina(desc + cta, u).validada, false);
  }
  assert.equal(interpretarPagina(desc + '<button>Apply now</button>', u).validada, true);
});

test('redirecionamento para outro anúncio ou empresa não substitui o registro', async () => {
  const { validar } = await import('../src/liveness.js');
  const r = await validar('https://aggregator.example/job/123', {
    tituloEsperado: 'Analista de Dados', empresaEsperada: 'Empresa Original',
    texto: async () => { const e = new Error('redirect'); e.status = 302; e.location = 'https://job-boards.greenhouse.io/outraempresa/jobs/456'; throw e; },
    json: async () => ({ id: 456, title: 'Analista de Dados', content: 'Outra descrição', absolute_url: 'https://job-boards.greenhouse.io/outraempresa/jobs/456' }),
  });
  assert.equal(r.validada, false);
  assert.match(r.motivo, /identidade/);
});


test('HTML alternativo de ATS após falha da API precisa confirmar a identidade', async () => {
  const { validar } = await import('../src/liveness.js');
  const r = await validar('https://example.org/jobs/a', {
    tituloEsperado: 'Design Lead', empresaEsperada: 'Acme',
    json: async () => { throw new Error('API indisponível'); },
    texto: async url => {
      if (url.includes('example.org')) {
        const e = new Error('redirect'); e.status = 302;
        e.location = 'https://job-boards.greenhouse.io/outra/jobs/123'; throw e;
      }
      return '<h1>Security Analyst</h1><div class="job-description">Descrição da vaga</div><button>Apply now</button>';
    },
  });
  assert.equal(r.validada, false);
  assert.match(r.motivo, /identidade/);
});


test('redirecionamento entre slugs no mesmo domínio exige identidade do anúncio', async () => {
  const { validar } = await import('../src/liveness.js');
  const origem = 'https://carreiras.example.com/vagas/designer';
  const descricao = '<section class="job-description">Descrição da vaga com informações de produto, experiência e requisitos, suficiente para leitura do anúncio individual.</section>';
  const redirecionar = (titulo, empresa, destino = '/vagas/outro-cargo') => async url => {
    if (url === origem) {
      const e = new Error('redirect'); e.status = 302; e.location = destino; throw e;
    }
    const job = JSON.stringify({ '@type': 'JobPosting', title: titulo, hiringOrganization: { name: empresa }, description: descricao });
    return `<script type="application/ld+json">${job}</script><button>Apply now</button>`;
  };
  const opcoes = { tituloEsperado: 'Product Designer', empresaEsperada: 'Empresa Exemplo' };
  const errada = await validar(origem, { ...opcoes, texto: redirecionar('Analista Financeiro', 'Empresa Exemplo') });
  assert.equal(errada.validada, false);
  assert.match(errada.motivo, /identidade/);
  const senior = await validar(origem, { ...opcoes, texto: redirecionar('Senior Product Designer', 'Empresa Exemplo') });
  assert.equal(senior.validada, false);
  const apenasTracking = await validar(origem, { ...opcoes, texto: redirecionar('Analista Financeiro', 'Empresa Exemplo', '/vagas/designer?utm_source=teste') });
  assert.equal(apenasTracking.validada, false);
  const mesma = await validar(origem, { ...opcoes, texto: redirecionar('Product Designer', 'Empresa Exemplo') });
  assert.equal(mesma.validada, true);
  const incerta = await validar(origem, { texto: redirecionar('Product Designer', 'Empresa Exemplo') });
  assert.equal(incerta.validada, false);
});


test('CTA de candidato com outra senioridade não substitui a requisição', async () => {
  const { validar } = await import('../src/liveness.js');
  const origem = 'https://carreiras.example.com/vagas/designer';
  const link = 'https://job-boards.greenhouse.io/empresaexemplo/jobs/456';
  const job = JSON.stringify({ '@type': 'JobPosting', title: 'Product Designer', hiringOrganization: { name: 'Empresa Exemplo' }, description: 'Descrição de produto.' });
  const r = await validar(origem, {
    tituloEsperado: 'Product Designer', empresaEsperada: 'Empresa Exemplo',
    texto: async () => `<script type="application/ld+json">${job}</script><a href="${link}">Apply now</a>`,
    json: async () => ({ id: 456, title: 'Senior Product Designer', content: '<p>Descrição completa</p>', absolute_url: link }),
  });
  assert.notEqual(r.titulo, 'Senior Product Designer');
  assert.notEqual(r.link, link);
});
