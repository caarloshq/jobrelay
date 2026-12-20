// Estado de cada fonte depois da coleta: o que foi lido, o que falhou e o que a pessoa precisa saber.
export const SEM_VAGAS = 'sem_vagas_para_os_termos';
const VAZIA = 'nenhum item lido; conferir se a fonte mudou';
const NOMES = { 'Gringas (career-ops)': 'Portais internacionais', 'ATS internacional': 'Páginas de vagas das empresas' };

// Ate 10% de consultas perdidas e oscilacao normal em fonte com centenas de paginas.
const TOLERANCIA = 0.1;

/**
 * `falhasConsulta` conta listas que nao abriram; `falhasDetalhe`, anuncios perdidos.
 * Descricao que nao abriu nao entra: a vaga fica e segue com leitura pendente.
 * Lista inteira vazia e suspeita. Busca por cargo vazia e resposta valida: a
 * propria fonte acusa formato inesperado e marca `buscaPorTermo`.
 * Quadro de empresa valido e vazio so diz que nao ha vaga aberta (`quadrosPorEmpresa`).
 * Grupo com `porFonte` ja foi conferido portal a portal.
 */
export function conferirLeitura({ vagas = [], contador: c, porFonte } = {}) {
  if (!c || porFonte || c.erro || c.status || !(c.consultadas > 0)) return;
  const { falhasConsulta = 0, detalhes = 0, falhasDetalhe = 0 } = c;
  if (falhasConsulta / c.consultadas > TOLERANCIA) {
    c.erro = `${falhasConsulta} de ${c.consultadas} consultas falharam`;
    c.parcial = falhasConsulta < c.consultadas;
    return;
  }
  if (detalhes && falhasDetalhe / detalhes > TOLERANCIA) {
    c.erro = `${falhasDetalhe} de ${detalhes} anuncios nao abriram`;
    c.parcial = true;
    return;
  }
  if (c.brutas || vagas.length) return;
  if (c.quadrosPorEmpresa) c.estado = 'sem_vagas_abertas';
  else if (c.buscaPorTermo && !c.falhas) c.estado = SEM_VAGAS;
  else c.erro = VAZIA;
}

const linha = (fonte, x) => ({
  fonte, lidas: x.brutas ?? 0,
  estado: x.erro ? (x.brutas || x.parcial ? 'parcial' : 'falhou') : x.estado || x.status || 'lida',
  ...(x.erro ? { erro: String(x.erro) } : {}), ...(x.aviso ? { aviso: x.aviso } : {}),
});

export function estadosDaFonte(nome, { contador, porFonte } = {}) {
  if (porFonte) return Object.entries(porFonte).map(([fonte, x]) => linha(fonte, x));
  if (contador?.fontes?.length) return contador.fontes.map(x => linha(x.fonte || x.nome || nome, x));
  return [linha(nome, contador || {})];
}

/** Frases prontas para o fechamento. O erro tecnico continua no registro da rodada. */
export function avisosDasFontes(estados) {
  return estados.filter(e => e.erro).map(e => {
    const nome = NOMES[e.fonte] || e.fonte;
    if (e.estado === 'parcial') return `${nome}: só parte da fonte foi lida nesta rodada.`;
    if (e.erro.startsWith('TLS:')) return `${nome}: não foi possível ler as vagas porque a conexão segura falhou.`;
    if (e.erro === VAZIA) return `${nome}: o site respondeu sem nenhuma vaga e pode ter mudado.`;
    return `${nome}: não foi possível ler as vagas nesta rodada.`;
  });
}
