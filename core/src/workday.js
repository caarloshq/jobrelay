const TENANT = /^([a-z0-9-]+)\.wd\d+\.myworkdayjobs\.com$/;
const REQUISICAO = /^[a-z]{1,10}-?\d{3,}$/i;

function pagina(url) {
  try {
    const u = new URL(url);
    if (u.protocol !== 'https:' || u.username || u.password || u.port) return null;
    const tenant = TENANT.exec(u.hostname)?.[1];
    if (tenant) return { tenant, partes: u.pathname.split('/').filter(Boolean) };
  } catch {}
  return null;
}

/** A publicação e suas etapas carregam o ID. A tela de sucesso genérica não carrega. */
export function requisicaoWorkday(url) {
  const p = pagina(url);
  const i = p?.partes.indexOf('job') ?? -1;
  if (i < 1) return null;
  const cauda = p.partes.slice(i + 1);
  const etapa = cauda.indexOf('apply');
  const slug = (etapa < 0 ? cauda : cauda.slice(0, etapa)).at(-1);
  const codigo = slug?.split('_').at(-1);
  if (!REQUISICAO.test(codigo ?? '')) return null;
  const id = codigo.toUpperCase();
  return { tenant: p.tenant, id, canonico: `workday:${p.tenant}:${id}` };
}

const normalizar = s => String(s ?? '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().trim();
const RECEBIDA = /^(?:candidatura (?:enviada|recebida)|application (?:submitted|received)|solicitud (?:enviada|recibida))[.!]?$/;

/** Confirma somente uma observação estruturada da requisição e do portal corretos. */
export function avaliarEvidenciaWorkday(alvo, prova) {
  const esperado = requisicaoWorkday(alvo);
  const vista = pagina(prova?.url);
  if (!esperado || vista?.tenant !== esperado.tenant) return 'identidade_incerta';
  if (requisicaoWorkday(prova?.linkVaga)?.canonico !== esperado.canonico ||
      String(prova?.requisicao ?? '').toUpperCase() !== esperado.id) return 'identidade_incerta';
  const rota = vista.partes.join('/');
  if (/(?:^|\/)userHome$/i.test(rota)) {
    return RECEBIDA.test(normalizar(prova.texto)) ? 'recebida' : 'sem_recibo';
  }
  if (/(?:^|\/)jobTasks\/completed\/application$/i.test(rota) && prova?.mesmaNavegacao === true) {
    return RECEBIDA.test(normalizar(prova.texto)) ? 'recebida' : 'sem_recibo';
  }
  if (requisicaoWorkday(prova.url)?.canonico !== esperado.canonico) return 'identidade_incerta';
  const tela = normalizar(prova.texto);
  if (prova.camposCredenciaisVisiveis === true && /(?:^|\b)(?:fazer login|sign in|iniciar sesion)(?:\b|$)/.test(tela)) {
    return 'reautenticacao';
  }
  if (prova.erroValidacaoVisivel === true) return 'erro_validacao';
  if (vista.partes.includes('apply')) return 'em_preenchimento';
  return 'sem_recibo';
}
