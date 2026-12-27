/**
 * Janela de troca com um Vendedor.
 *
 * Quatro colunas: o que o personagem tem, o que está vendendo, o que está
 * comprando e o que o vendedor tem (cada cesta junto de quem a entrega). Clicar num item o põe na
 * cesta (Shift leva a pilha toda); clicar na cesta devolve. Compra e venda
 * fecham num negócio só, e só a diferença troca de mãos.
 *
 * O negócio inteiro (vendedor, personagem, estoque do grupo, itens e
 * moedas) é feito pelo mestre de uma vez (operação "trocar" em
 * mercador.mjs, tudo ou nada): se ele recusar, nada muda.
 */

import { plural } from './plural.mjs';
import { MODULE_ID, abrirLojaDoMercador } from './main.js';
import {
  getShopItems, precoDisplay, moedasChips, cartaoLoja, linhaCartao, linhaPagamento,
  toCobre, getChatRecipients, atorUsaPlatina, ehRiqueza,
} from './shop-app.js';
import {
  precoNaPrateleira, mundoUsaPlatina, lojaAberta, itensDoEstoque, qtdEmEstoque, precoDaPeca, origemDaPeca, caixaEmCobre, pedirAoMercador,
} from './mercador.mjs';
import { rotuloAjuste, rolarBarganha } from './vendedor-app.js';
import { vistaPara, dadosRevelados, identificadoPara, guardadoDe, FLAG_IDENTIFICADO_POR } from './identificacao.mjs';
import { tentarIdentificarNaLoja } from './identificar-loja.mjs';
import { grupoDoAtor, itensDoGrupo, chaveDoItem } from './estoque-grupo.mjs';

const VENDAVEIS = new Set(['arma', 'equipamento', 'consumivel', 'tesouro']);
const ITENS = 't20-hayd-itens';

const ICONE_ENTRADA = { melhoria: 'fa-hammer', material: 'fa-gem', encanto: 'fa-wand-sparkles' };
const ROTULO_ENTRADA = { melhoria: 'Melhoria', material: 'Material especial', encanto: 'Encanto' };
const PATAMAR = ['', 'menor', 'médio', 'maior'];

/**
 * Melhorias, encantos e material do item, do jeito que quem olha pode ver:
 * item não identificado (T20 Hayd Itens) esconde tudo de quem não é mestre.
 */
/** Estrela de quatro pontas dos encantos (a mesma do T20 Hayd Itens). */
const ICONE_ENCANTO = '<svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 1.5c.7 5.6 4.9 9.8 10.5 10.5-5.6.7-9.8 4.9-10.5 10.5C11.3 16.9 7.1 12.7 1.5 12 7.1 11.3 11.3 7.1 12 1.5z"/></svg>';

/**
 * Selos de material, melhorias e encantos ao lado do nome, com os ícones,
 * cores e tooltip do T20 Hayd Itens (os mesmos da Ficha Hayd): diamante no
 * tom do material, martelo com o número de melhorias e estrela com o de
 * encantos; o nome do material e o que cada entrada faz ficam no tooltip.
 * Sem o T20 Hayd Itens (ou item aprimorado só pela loja), um equivalente
 * com os mesmos ícones e classes.
 */
export function selosHtml(item) {
  const esc = v => foundry.utils.escapeHTML(String(v ?? ''));
  const mod = game.modules.get(ITENS);
  const b = mod?.active ? mod.api?.badges : null;
  let mat = null, nM = 0, nE = 0, dica = '';
  const resumo = b?.resumoDoItem && item.flags?.[ITENS] ? b.resumoDoItem(item) : null;
  if (resumo && (resumo.material || resumo.nMelhorias || resumo.nEncantos)) {
    mat = resumo.material ? { nome: resumo.material.nome, estilo: b.estiloDoMaterial(resumo.material) } : null;
    nM = resumo.nMelhorias;
    nE = resumo.nEncantos;
    dica = b.tooltipHtml(resumo);
  } else {
    const ap = aprimoramentosDe(item);
    if (ap.oculto || !ap.entradas.length) return '';
    const mats = ap.entradas.filter(e => e.tipo === 'material');
    const mels = ap.entradas.filter(e => e.tipo === 'melhoria');
    const encs = ap.entradas.filter(e => e.tipo === 'encanto');
    mat = mats[0] ? { nome: mats[0].nome, estilo: '' } : null;
    nM = mels.length;
    nE = encs.length;
    const bloco = (titulo, es) => (es.length ? `<h6>${titulo}</h6><ul>${es.map(e => `<li><b>${esc(e.nome)}</b>${e.beneficio ? ` <small>${esc(e.beneficio)}</small>` : ''}</li>`).join('')}</ul>` : '');
    dica = `<div class="hbdg-tip">${bloco('Material', mats)}${bloco('Melhorias', mels)}${bloco('Encantos', encs)}</div>`;
  }
  const partes = [];
  if (mat) partes.push(`<span class="hbdg hbdg-mat hbdg-icone" style="${mat.estilo}" aria-label="Material especial: ${esc(mat.nome)}"><i class="fa-solid fa-gem" aria-hidden="true"></i></span>`);
  if (nM) partes.push(`<span class="hbdg hbdg-mel" aria-label="${plural(nM, 'melhoria', 'melhorias')}"><i class="fa-solid fa-hammer" aria-hidden="true"></i><span class="n">${nM}</span></span>`);
  if (nE) partes.push(`<span class="hbdg hbdg-enc" aria-label="${plural(nE, 'encanto', 'encantos')}">${ICONE_ENCANTO}<span class="n">${nE}</span></span>`);
  if (!partes.length) return '';
  return `<span class="hbdgs t20l-selos" tabindex="0" data-tooltip="${dica.replaceAll('"', '&quot;')}" data-tooltip-class="hbdg-tooltip" data-tooltip-direction="DOWN">${partes.join('')}</span>`;
}

export function aprimoramentosDe(item) {
  const oculto = !!item.flags?.[ITENS]?.naoIdentificado && !game.user.isGM;
  let entradas = item.getFlag(MODULE_ID, 'aprimoramentos')?.entradas ?? [];
  if (!entradas.length) {
    // Aprimorado direto pelo T20 Hayd Itens: só as chaves estão no item.
    const f = item.flags?.[ITENS] ?? {};
    const nome = k => String(k).replace(/-/g, ' ').replace(/^./, c => c.toUpperCase());
    entradas = [
      ...(f.melhorias ?? []).map(e => ({ nome: nome(e.key), tipo: 'melhoria' })),
      ...(f.materiais ?? []).map(e => ({ nome: nome(e.key), tipo: 'material' })),
      ...(f.encantos ?? []).map(e => ({ nome: nome(e.key), tipo: 'encanto' })),
    ];
  }
  const nM = entradas.filter(e => e.tipo !== 'encanto').length;
  const nE = entradas.filter(e => e.tipo === 'encanto').length;
  let tier = '', tierRotulo = '';
  if (oculto) { tier = 'oculto'; tierRotulo = 'Não identificado'; }
  else if (nE) {
    tier = 'magico';
    tierRotulo = `Mágico ${PATAMAR[Math.min(nE, 3)]}${nM ? ` · ${nM} melhoria${nM > 1 ? 's' : ''}` : ''}`;
  } else if (nM) { tier = 'superior'; tierRotulo = `Superior · ${nM} melhoria${nM > 1 ? 's' : ''}`; }
  return { oculto, entradas: oculto ? [] : entradas, nM: oculto ? 0 : nM, nE: oculto ? 0 : nE, tier, tierRotulo };
}

/** Números que interessam na hora de comprar, conforme o tipo do item. */
function estatisticasDe(item) {
  const s = item.system ?? {};
  const out = [];
  if (item.type === 'arma') {
    // Dano com o tipo (corte, perfuração...): uma parte por tipo, sem os
    // modificadores de atributo que o sistema soma na hora de rolar.
    const tipos = CONFIG.T20?.damageTypes ?? {};
    const partes = ((s.rolls ?? []).find(r => r.type === 'dano')?.parts ?? [])
      .map(([f, t]) => [String(f ?? '').replace(/\s*[+-]\s*@[\w.]+/g, '').trim(), t])
      .filter(([f]) => f && !f.startsWith('@') && /\d/.test(f)); // "padrao" (atributo padrão) não é número
    if (partes.length) {
      out.push(['Dano', partes.map(([f]) => f).join(' + '),
        partes.map(([, t]) => (t && t !== 'dano' && tipos[t]) ? game.i18n.localize(tipos[t]) : '').filter(Boolean).join(', ')]);
    }
    if (s.criticoM || s.criticoX) out.push(['Crítico', `${s.criticoM ?? 20}${s.criticoX ? `/×${s.criticoX}` : ''}`]);
    const ALCANCES = { short: 'Curto', medium: 'Médio', long: 'Longo', curto: 'Curto', medio: 'Médio', longo: 'Longo', touch: 'Toque', toque: 'Toque' };
    if (s.alcance && !['pessoal', 'self', 'none', '-', '—'].includes(String(s.alcance).trim())) out.push(['Alcance', ALCANCES[s.alcance] ?? String(s.alcance)]);
  }
  if (item.type === 'equipamento') {
    const def = Number(s.armadura?.value);
    if (def) out.push(['Defesa', `+${def}`]);
    const pen = Number(s.armadura?.penalidade);
    if (pen) out.push(['Penalidade', String(pen)]);
  }
  const esp = Number(s.espacos);
  if (Number.isFinite(esp) && s.espacos !== undefined && s.espacos !== '') out.push(['Espaços', String(esp)]);
  return out;
}

/**
 * Etiquetas do item: as propriedades da arma (Ágil, Alongada...), em
 * destaque, e a classificação (proficiência, empunhadura, uso), discreta.
 */
function etiquetasDe(item) {
  const s = item.system ?? {};
  const T = CONFIG.T20 ?? {};
  const loc = v => game.i18n.localize(v);
  const out = [];
  if (item.type === 'arma') {
    for (const [k, v] of Object.entries(s.propriedades ?? {})) {
      if (v === true && T.weaponProperties?.[k]) out.push({ rotulo: loc(T.weaponProperties[k]), destaque: true });
    }
    for (const [campo, mapa] of [['proficiencia', T.weaponTypes], ['empunhadura', T.weaponWieldingTypes], ['proposito', T.weaponPurposeTypes]]) {
      if (s[campo] && mapa?.[s[campo]]) out.push({ rotulo: loc(mapa[s[campo]]) });
    }
  }
  if (item.type === 'equipamento') {
    const TIPOS = { leve: 'Armadura leve', pesada: 'Armadura pesada', escudo: 'Escudo', esoterico: 'Esotérico', acessorio: 'Acessório', ferramenta: 'Ferramenta' };
    if (TIPOS[s.tipo]) out.push({ rotulo: TIPOS[s.tipo] });
  }
  return out;
}

const RE_BLOCO_LOJA = /<section class="t20-loja-aprimoramentos">[\s\S]*?<\/section>/;
const enriquecer = (html, item) => {
  const TE = foundry.applications?.ux?.TextEditor?.implementation ?? globalThis.TextEditor;
  return TE.enrichHTML(html, { secrets: false, relativeTo: item });
};
const normalizar = s => String(s ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
const qtdDoFregues = item => Math.max(1, Math.floor(Number(item?.system?.qtd) || 1));

const NOMES_MOEDA = { tl: 'Tibar de platina', to: 'Tibar de ouro', tp: 'Tibar de prata', tc: 'Tibar de cobre' };

/**
 * Moedas coloridas com os ícones da loja e, ao lado e mais apagado, o total
 * aproximado em tibares de prata (os preços da troca são em TP). `cobre` é
 * o que conta na conta, platina incluída (1 TL = 10 TO).
 */
function moedasComTotal(cobre, moedas, { mostrarTl = false } = {}) {
  const chips = ['tl', 'to', 'tp', 'tc'].map(k => {
    const v = Number(moedas?.[k]) || 0;
    if (!v && !(k === 'tl' && mostrarTl)) return '';
    return `<span class="t20l-coin t20l-${k} tr-moeda" data-tooltip="${NOMES_MOEDA[k]}"><i class="fa-solid fa-coins" aria-hidden="true"></i>${v}</span>`;
  }).join('');
  const total = Number((cobre / 10).toFixed(1));
  return `${chips || '<span class="t20l-coin t20l-vazio">—</span>'}<span class="tr-moedas-total" data-tooltip="Total aproximado em tibares de prata">≈ ${total} TP</span>`;
}

const CHAVE_VISTA = 't20-hayd-loja.trocaVista';
function lerVista() {
  try { return localStorage.getItem(CHAVE_VISTA) === 'grade' ? 'grade' : 'lista'; } catch { return 'lista'; }
}
function gravarVista(vista) {
  try { localStorage.setItem(CHAVE_VISTA, vista); } catch { /* sem armazenamento */ }
}

/** Divisões das listas da troca, nesta ordem. */
const GRUPOS = [
  { chave: 'arma', rotulo: 'Armas', icone: 'fa-sword' },
  { chave: 'protecao', rotulo: 'Armaduras e escudos', icone: 'fa-shield-halved' },
  { chave: 'equipamento', rotulo: 'Equipamentos', icone: 'fa-backpack' },
  { chave: 'consumivel', rotulo: 'Consumíveis', icone: 'fa-flask-round-potion' },
  { chave: 'tesouro', rotulo: 'Tesouros', icone: 'fa-gem' },
];
const ORDENS = [
  { valor: 'nome', rotulo: 'nome', icone: 'fa-arrow-down-a-z' },
  { valor: 'menor', rotulo: 'menor preço primeiro', icone: 'fa-arrow-down-1-9' },
  { valor: 'maior', rotulo: 'maior preço primeiro', icone: 'fa-arrow-down-9-1' },
];

/**
 * Subfiltros de cada categoria, como os da loja. Dentro de uma família as
 * opções se somam (Leve ou Uma mão); entre famílias, todas valem
 * (Exótica e Duas mãos).
 */
const SUBFILTROS = {
  arma: [
    { familia: 'prof', rotulo: 'Proficiência', opcoes: [['simples', 'Simples'], ['marcial', 'Marcial'], ['exotica', 'Exótica'], ['fogo', 'De fogo']] },
    { familia: 'emp', rotulo: 'Empunhadura', opcoes: [['leve', 'Leve'], ['uma', 'Uma mão'], ['duas', 'Duas mãos']] },
    { familia: 'uso', rotulo: 'Propósito', opcoes: [['cac', 'Corpo a corpo'], ['arremesso', 'Arremesso'], ['disparo', 'Disparo']] },
  ],
  protecao: [
    { familia: 'tipo', rotulo: 'Tipo', opcoes: [['leve', 'Armadura leve'], ['pesada', 'Armadura pesada'], ['escudo', 'Escudo']] },
  ],
  equipamento: [
    { familia: 'tipo', rotulo: 'Tipo', opcoes: [['acessorio', 'Acessório'], ['traje', 'Traje'], ['ferramenta', 'Ferramenta'], ['esoterico', 'Esotérico']] },
  ],
  consumivel: [
    { familia: 'tipo', rotulo: 'Tipo', opcoes: [['potion', 'Poção'], ['scroll', 'Pergaminho'], ['alchemy', 'Alquímico'], ['ammo', 'Munição'], ['food', 'Comida'], ['material', 'Material']] },
  ],
};
const TIPOS_CONSUMIVEL = ['ammo', 'scroll', 'alchemy', 'potion', 'material', 'food'];

/** Marcas de subfiltro de um item ("familia:valor"). */
function subtagsDe(item) {
  const s = item.system ?? {};
  const t = [];
  if (item.type === 'arma') {
    if (s.proficiencia) t.push(`prof:${s.proficiencia}`);
    if (s.empunhadura) t.push(`emp:${s.empunhadura}`);
    const p = String(s.proposito ?? '');
    if (p.startsWith('corpo')) t.push('uso:cac');
    if (p.endsWith('arremesso')) t.push('uso:arremesso');
    if (p === 'disparo') t.push('uso:disparo');
  } else if (item.type === 'equipamento') {
    if (s.tipo) t.push(`tipo:${s.tipo}`);
  } else if (item.type === 'consumivel') {
    const tipo = String(s.tipo ?? '').toLowerCase();
    const c = TIPOS_CONSUMIVEL.find(x => tipo.includes(x));
    if (c) t.push(`tipo:${c}`);
  }
  return t;
}

/** O item passa pelos subfiltros marcados? */
function passaSub(item, sub) {
  if (!sub.length) return true;
  const porFamilia = new Map();
  for (const tag of sub) {
    const f = tag.split(':')[0];
    if (!porFamilia.has(f)) porFamilia.set(f, []);
    porFamilia.get(f).push(tag);
  }
  return [...porFamilia.values()].every(tags => tags.some(t => item.subtags.includes(t)));
}

Handlebars.registerPartial('subfiltrosTroca', `{{#if subfiltros.length}}<div class="tr-subfiltros"><div class="tr-subfiltros-linhas">{{#each subfiltros}}<div class="tr-subfiltros-familia" role="group" aria-label="{{rotulo}}">{{#each opcoes}}<button type="button" class="tr-sub {{#if ativo}}ativo{{/if}}" data-filtro-sub="{{tag}}" aria-pressed="{{#if ativo}}true{{else}}false{{/if}}">{{rotulo}}<span class="tr-sub-n">{{n}}</span></button>{{/each}}</div>{{/each}}</div></div>{{/if}}`);

function grupoDe(item) {
  if (item.type === 'arma') return 'arma';
  if (item.type === 'equipamento') return ['leve', 'pesada', 'escudo'].includes(item.system?.tipo) ? 'protecao' : 'equipamento';
  if (item.type === 'consumivel') return 'consumivel';
  return 'tesouro';
}

/**
 * Filtra, ordena e divide uma lista da troca: cabeçalho de cada categoria
 * no meio da lista (só quando há mais de uma), e os botões de filtro com a
 * contagem de cada categoria presente.
 */
function organizar(itens, filtro, ordem) {
  const contagem = new Map();
  for (const i of itens) contagem.set(i.grupo, (contagem.get(i.grupo) ?? 0) + 1);
  const presentes = GRUPOS.filter(g => contagem.has(g.chave));
  if (filtro.grupo && !contagem.has(filtro.grupo)) filtro.grupo = '';

  // Subfiltros da categoria escolhida: só as opções que algum item tem, e
  // uma família inteira some quando não separa nada (todos iguais).
  const daCategoria = filtro.grupo ? itens.filter(i => i.grupo === filtro.grupo) : [];
  const subfiltros = [];
  for (const fam of (SUBFILTROS[filtro.grupo] ?? [])) {
    const opcoes = fam.opcoes.map(([valor, rotulo]) => {
      const tag = `${fam.familia}:${valor}`;
      return { tag, rotulo, n: daCategoria.filter(i => i.subtags.includes(tag)).length, ativo: filtro.sub.includes(tag) };
    }).filter(o => o.n > 0 || o.ativo);
    const separa = opcoes.length > 1 || opcoes.some(o => o.n < daCategoria.length);
    if (opcoes.length && (separa || opcoes.some(o => o.ativo))) subfiltros.push({ rotulo: fam.rotulo, opcoes });
  }
  const validas = new Set(subfiltros.flatMap(f => f.opcoes.map(o => o.tag)));
  filtro.sub = filtro.sub.filter(t => validas.has(t));

  const visiveis = itens.filter(i => (!filtro.grupo || i.grupo === filtro.grupo)
    && (!filtro.especiais || i.especial) && (!filtro.cabe || i.cabe !== false)
    && passaSub(i, filtro.sub));
  const porNome = (a, b) => a.nome.localeCompare(b.nome, 'pt-BR');
  const cmp = ordem === 'menor' ? (a, b) => (a.precoNum - b.precoNum) || porNome(a, b)
    : ordem === 'maior' ? (a, b) => (b.precoNum - a.precoNum) || porNome(a, b)
      : porNome;
  visiveis.sort(cmp);

  const dividir = !filtro.grupo && new Set(visiveis.map(i => i.grupo)).size > 1;
  const lista = [];
  for (const g of GRUPOS) {
    const doGrupo = visiveis.filter(i => i.grupo === g.chave);
    if (!doGrupo.length) continue;
    if (dividir) lista.push({ cabecalho: true, ...g, n: doGrupo.length });
    lista.push(...doGrupo);
  }
  return {
    itens: lista,
    filtrado: !!(filtro.grupo || filtro.especiais || filtro.cabe),
    subfiltros,
    filtros: [
      { chave: '', rotulo: 'Todas as categorias', curto: 'Tudo', ativo: !filtro.grupo },
      ...presentes.map(g => ({ ...g, n: contagem.get(g.chave), ativo: filtro.grupo === g.chave })),
    ],
    especiais: filtro.especiais,
    temEspeciais: itens.some(i => i.especial),
    cabe: filtro.cabe,
    ordem: ORDENS.find(o => o.valor === ordem) ?? ORDENS[0],
  };
}

export class TrocaApplication extends Application {
  constructor(comprador, vendedor, options = {}) {
    super(options);
    this.comprador = comprador;
    this.vendedor = vendedor;
    /** Mestre acompanhando a negociação de um jogador (ver "Negociação ao vivo"). */
    this._espectador = !!options.espectador;
    /** @type {Map<string, number>} id do item do vendedor → quantidade */
    this._compra = new Map();
    /** @type {Map<string, number>} id do item do personagem → quantidade */
    this._venda = new Map();
    this._busca = { vendedor: '', comprador: '' };
    /** Categoria e filtros de cada lista, e a ordem. */
    this._filtro = {
      vendedor: { grupo: '', sub: [], especiais: false, cabe: false },
      comprador: { grupo: '', sub: [], especiais: false, cabe: false },
    };
    this._ordem = { vendedor: 'nome', comprador: 'nome' };
    /** Exibição das duas listas: 'lista' ou 'grade' (lembrada neste navegador). */
    this._vista = lerVista();
    /** De onde vem a lista da esquerda: o personagem ou o estoque do grupo. */
    this._doGrupo = false;
    this._ocupado = false;
    this._precoDe = null;
    /** Item aberto no detalhe: { lado: 'vendedor'|'comprador', id } */
    this._inspecao = null;
    /** Barganha vencida pelo jogador: 0, 10 ou 20 (% a favor dele). */
    this._barganha = 0;
    /** Barganha só na venda, quando o jogador separa compra e venda (null = a mesma da compra). */
    this._barganhaVenda = null;
    /** Muda a cada mexida nas cestas ou na barganha (igual em quem acompanha): o Mestre não fecha a mesma versão duas vezes. */
    this._versao = foundry.utils.randomID();
    this._ligarHooks();
  }

  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      template: `modules/${MODULE_ID}/templates/troca.hbs`,
      // Grande por padrão (nome, material, melhorias e encantos à vista),
      // sem passar da tela; o CSS rearruma as colunas se ela for menor.
      width: Math.max(360, Math.min(1480, (globalThis.innerWidth || 1480) - 40)),
      height: Math.max(420, Math.min(820, (globalThis.innerHeight || 820) - 60)),
      resizable: true,
      classes: ['t20-loja-troca', 'hayd-ui', 'hayd-ui-escuro'],
      scrollY: ['.tr-lista'],
    });
  }

  get id() { return `t20-loja-troca-${this.comprador.id}-${this.vendedor.id}`; }
  get title() {
    return this._espectador
      ? `Acompanhando: ${this.comprador.name} com ${this.vendedor.name}`
      : `Negociar com ${this.vendedor.name}`;
  }

  /** A negociação (personagem + comerciante), igual em todos os clientes. */
  // Pelo uuid: tokens não vinculados do mesmo ator são personagens diferentes.
  get sessao() { return `${this.comprador.uuid}|${this.vendedor.id}`; }

  /** Manda cestas, barganha e "ocupado" para quem acompanha esta negociação. */
  _transmitir() {
    game.socket.emit(CANAL_TROCA, {
      tipo: 'troca-estado', de: game.user.id, sessao: this.sessao,
      estado: { compra: [...this._compra], venda: [...this._venda], barganha: this._barganha, barganhaVenda: this._barganhaVenda, ocupado: this._ocupado, versao: this._versao },
    });
  }

  /** Cesta ou barganha mudou: nova versão do negócio, e quem acompanha fica sabendo. */
  _mudouCesta() {
    this._versao = foundry.utils.randomID();
    this._transmitir();
  }

  /** Quem pode mexer nesta negociação: um Mestre ou um dono do personagem. */
  _podeMexer(userId) {
    const u = game.users.get(userId);
    return !!u && (u.isGM || this.comprador.testUserPermission(u, 'OWNER'));
  }

  /**
   * Animações dos seletores de uma opção só (barganha, lista/grade e
   * categorias): um indicador desliza da opção anterior até a nova, como o
   * seletor segmentado do iOS. E o campo "Venda" entra crescendo quando a
   * barganha é separada.
   */
  _animarSeletores(html) {
    const raiz = html[0] ?? html;
    if (!raiz?.querySelector) return;
    const opcao = (sel) => (el) => el.matches(sel);
    // Barganha: Não / 10% / 20% / Outro.
    this._deslizar(raiz.querySelector('.tr-barganha'), 'barganha',
      opcao('[data-barganha], .tr-barganha-outro:not(.tr-barganha-venda)'),
      (el) => el.dataset.barganha ?? 'outro');
    // Lista ou grade.
    this._deslizar(raiz.querySelector('.tr-vistas'), 'vistas',
      opcao('[data-vista]'), (el) => el.dataset.vista);
    // Categorias de cada lado.
    for (const lado of ['comprador', 'vendedor']) {
      this._deslizar(raiz.querySelector(`[data-filtros="${lado}"] .tr-filtros-grupos`), `filtros-${lado}`,
        opcao('[data-filtro-grupo]'), (el) => el.dataset.filtroGrupo);
    }
    // Campo da barganha da venda: cresce ao aparecer (só na vez em que aparece).
    const venda = raiz.querySelector('.tr-barganha-venda');
    if (venda && !this._vendaVisivel && !window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) {
      // Largura exata do campo: o espaço abre até ela (nem antes nem depois) e
      // o conteúdo só aparece, inteiro, quando o espaço já está quase aberto.
      venda.style.setProperty('--tr-largura', `${venda.offsetWidth}px`);
      venda.classList.add('tr-entrando');
      venda.addEventListener('animationend', (ev) => {
        if (ev.target !== venda) return;
        venda.classList.remove('tr-entrando');
        venda.style.removeProperty('--tr-largura');
      });
    }
    this._vendaVisivel = !!venda;
  }

  /**
   * Indicador deslizante de um grupo. A janela é redesenhada a cada clique,
   * então ele nasce sobre a opção que estava ativa e anima até a nova. Só
   * anima quando a opção muda: abrir a janela, redesenhar ou o layout andar
   * (separar compra e venda) põe o indicador direto no lugar, sem esticar.
   * Com mais de uma opção ativa (não é seletor de uma só), fica sem indicador.
   */
  _deslizar(grupo, memoria, ehOpcao, chaveDe) {
    if (!grupo) return;
    const opcoes = [...grupo.children].filter(ehOpcao);
    const ativas = opcoes.filter(el => el.classList.contains('ativo'));
    this._pills ??= {};
    if (ativas.length !== 1) { delete this._pills[memoria]; return; }
    const alvo = ativas[0];
    const chave = chaveDe(alvo);
    grupo.classList.add('tr-pill-grupo');
    alvo.classList.add('tr-pill-alvo');
    const pill = document.createElement('span');
    pill.className = 'tr-pill';
    pill.setAttribute('aria-hidden', 'true');
    pill.style.borderRadius = getComputedStyle(alvo).borderRadius;
    grupo.prepend(pill);
    const medir = (el) => ({ x: el.offsetLeft, w: el.offsetWidth, y: el.offsetTop, h: el.offsetHeight });
    const por = (p) => {
      pill.style.transform = `translate(${p.x}px, ${p.y}px)`;
      pill.style.width = `${p.w}px`;
      pill.style.height = `${p.h}px`;
    };
    const destino = medir(alvo);
    const antes = this._pills[memoria];
    const reduzir = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    // A chave pode ser "" (o "Tudo" das categorias): comparar com undefined, não por verdade.
    const velho = antes !== undefined && antes !== chave && !reduzir ? opcoes.find(el => chaveDe(el) === antes) : null;
    pill.style.transition = 'none';
    por(velho ? medir(velho) : destino);
    void pill.offsetWidth;
    pill.style.transition = '';
    if (velho) requestAnimationFrame(() => por(destino));
    this._pills[memoria] = chave;
  }

  /** Recebe o estado do outro lado (jogador ou Mestre) e redesenha. */
  _aplicarEstado(estado) {
    if (!estado) return;
    this._compra = new Map(estado.compra ?? []);
    this._venda = new Map(estado.venda ?? []);
    this._barganha = Number(estado.barganha) || 0;
    this._barganhaVenda = estado.barganhaVenda == null ? null : (Number(estado.barganhaVenda) || 0);
    if (estado.versao) this._versao = estado.versao;
    this._ocupado = !!estado.ocupado;
    // "Negociando..." de outro cliente não trava esta janela para sempre:
    // se o estado final não chegar (queda, erro), destrava sozinho.
    clearTimeout(this._destravar);
    if (this._ocupado) {
      this._destravar = setTimeout(() => {
        this._ocupado = false;
        if (this.rendered) this.render();
      }, 45000);
    }
    if (this.rendered) this.render();
  }

  /** Itens ou dinheiro de um dos dois mudaram: redesenha. */
  _ligarHooks() {
    const redesenhar = foundry.utils.debounce(() => { if (this.rendered) this.render(); }, 100);
    const ids = new Set([this.comprador.id, this.vendedor.id]);
    const nosso = doc => ids.has(doc?.parent?.id ?? doc?.id);
    this._hooks = ['createItem', 'updateItem', 'deleteItem', 'updateActor']
      .map(h => [h, Hooks.on(h, doc => { if (nosso(doc)) redesenhar(); })]);
    // O estoque do grupo mora na pasta do grupo.
    this._hooks.push(['updateFolder', Hooks.on('updateFolder', pasta => {
      if (pasta.id === grupoDoAtor(this.comprador)?.folderId) redesenhar();
    })]);
  }

  async close(options = {}) {
    // O jogador saiu: quem acompanha fica sabendo.
    if (!this._espectador) {
      game.socket.emit(CANAL_TROCA, { tipo: 'troca-fechada', de: game.user.id, sessao: this.sessao, usuario: game.user.name });
    }
    clearTimeout(this._destravar);
    for (const [h, id] of this._hooks ?? []) Hooks.off(h, id);
    this._observadorNomes?.disconnect();
    this._hooks = [];
    this._inspecao = null;
    await this._janelaInspecao?.close({ pelaTroca: true });
    this._janelaInspecao = null;
    return super.close(options);
  }

  /** Abre (ou atualiza) a janela de detalhe ao lado desta, sem cobrir as listas. */
  _abrirInspecao() {
    this._janelaInspecao ??= new InspecaoApplication(this);
    const largura = 460;
    const p = this.position;
    // Ao lado da troca se couber; senão, flutuando sobre o meio dela (as cestas).
    let left = p.left + p.width + 8;
    let top = p.top;
    if (left + largura > window.innerWidth) left = p.left - largura - 8;
    if (left < 0) { left = Math.round(p.left + (p.width - largura) / 2); top = p.top + 48; }
    const janela = this._janelaInspecao;
    if (janela.rendered) { janela.render(); janela.bringToTop(); }
    else janela.render(true, { left, top, width: largura });
  }

  /** Preço de tabela das peças do vendedor (sem preço próprio, vale o do catálogo). */
  async _carregarPrecos() {
    if (!this._precoDe) this._precoDe = precoDaPeca(await getShopItems().catch(() => []));
    return this._precoDe;
  }

  /**
   * Tudo que a janela e o "Fechar negócio" precisam, já com as cestas
   * conferidas contra o que os dois têm agora.
   */
  _calcular() {
    const cfg = lojaAberta(this.vendedor);
    const precoDe = this._precoDe ?? (() => 0);
    // Barganha (Tormenta20, p. 118): o preço muda 10 ou 20 pontos a favor de
    // quem barganhou — paga 100% vira 90%, recebe 50% vira 60%. Poderes podem
    // passar disso (valor personalizado).
    // Separada, a da venda vale só para o que o personagem vende.
    const b = this._barganha;
    const bVenda = this._barganhaVenda ?? b;
    const pctCompra = Math.max(0, (cfg?.precoCompra ?? 100) - b);
    const pctVenda = Math.max(0, (cfg?.precoVenda ?? 50) + bVenda);
    const fatorCompra = pctCompra / 100;
    const fatorVenda = pctVenda / 100;

    // Prateleira do vendedor (só peças com preço).
    // Preço de venda: o próprio deste vendedor, senão o de tabela.
    const precoAqui = item => precoNaPrateleira(item, precoDe);
    const prateleira = cfg ? itensDoEstoque(this.vendedor).filter(i => precoAqui(i) > 0) : [];
    const porId = new Map(prateleira.map(i => [i.id, i]));
    for (const [id, qty] of this._compra) {
      const item = porId.get(id);
      if (!item) { this._compra.delete(id); continue; }
      const tem = qtdEmEstoque(item);
      if (qty > tem) this._compra.set(id, tem);
    }

    // Inventário do personagem e o estoque do grupo dele (chave "grupo:<id>").
    const grupo = grupoDoAtor(this.comprador);
    const inventario = [
      ...this.comprador.items.filter(i => VENDAVEIS.has(i.type)),
      ...itensDoGrupo(grupo, this.comprador).filter(i => VENDAVEIS.has(i.type)),
    ];
    const doFregues = new Map(inventario.map(i => [chaveDoItem(i), i]));
    for (const [id, qty] of this._venda) {
      const item = doFregues.get(id);
      if (!item || !cfg?.aceitaVenda || !(Number(item.system?.preco) > 0)) { this._venda.delete(id); continue; }
      if (qty > qtdDoFregues(item)) this._venda.set(id, qtdDoFregues(item));
    }

    const unCompra = item => precoAqui(item) * fatorCompra;
    // Riqueza vende pelo valor total, e a barganha soma por cima (110%, 120%).
    const pctRiqueza = 100 + bVenda;
    const unVenda = item => (Number(item.system?.preco) || 0) * (ehRiqueza(item) ? pctRiqueza / 100 : fatorVenda);
    const compraCobre = [...this._compra].reduce((s, [id, q]) => s + Math.round(unCompra(porId.get(id)) * q * 10), 0);
    const vendaCobre = [...this._venda].reduce((s, [id, q]) => s + Math.round(unVenda(doFregues.get(id)) * q * 10), 0);
    const saldo = compraCobre - vendaCobre;

    const d = this.comprador.system?.dinheiro ?? {};
    const carteira = { to: Number(d.to) || 0, tp: Number(d.tp) || 0, tc: Number(d.tc) || 0, tl: Number(d.tl) || 0 };
    // A platina conta (1 TL = 10 TO): o Mestre a troca por ouro se faltar.
    const carteiraCobre = toCobre(carteira.to, carteira.tp, carteira.tc, carteira.tl);
    const temLinhas = this._compra.size > 0 || this._venda.size > 0;

    let motivo = '';
    if (!cfg) motivo = `${this.vendedor.name} não está negociando agora.`;
    else if (saldo > 0 && carteiraCobre < saldo) motivo = `Faltam ${precoDisplay((saldo - carteiraCobre) / 10)} para fechar.`;
    else if (saldo < 0 && !cfg.caixaIlimitado && caixaEmCobre(this.vendedor) < -saldo) {
      motivo = `${this.vendedor.name} só tem ${precoDisplay(caixaEmCobre(this.vendedor) / 10)} para pagar.`;
    }

    return {
      cfg, porId, doFregues, prateleira, inventario, grupo, unCompra, unVenda, precoAqui, precoDe,
      compraCobre, vendaCobre, saldo, carteira, temLinhas, motivo,
      pode: !!cfg && temLinhas && !motivo && !this._ocupado,
      barganha: this._barganha, barganhaVenda: bVenda, pctCompra, pctVenda, pctRiqueza,
    };
  }

  async getData() {
    await this._carregarPrecos();
    const c = this._calcular();
    const cfg = c.cfg;
    const dv = this.vendedor.system?.dinheiro ?? {};

    // O que ainda dá para pagar, contando o que já está nas cestas.
    const disponivel = toCobre(c.carteira.to, c.carteira.tp, c.carteira.tc, c.carteira.tl) + c.vendaCobre - c.compraCobre;
    // Na grade não há nome escrito: ele vai para o tooltip do ladrilho.
    const emGrade = this._vista === 'grade';
    const grade = { vendedor: emGrade, comprador: emGrade };
    const itensVendedor = c.prateleira.map(i => {
      const tem = qtdEmEstoque(i);
      const resta = tem - (this._compra.get(i.id) ?? 0);
      // Identificado só para este personagem: ele vê o item de verdade.
      const v = vistaPara(i, this.comprador);
      const ap = aprimoramentosDe(v);
      return {
        id: i.id, nome: v.name, img: v.img, busca: normalizar(v.name),
        // O Mestre vê o item de verdade, mas com a marca de escondido.
        tier: ap.tier, nM: ap.nM, nE: ap.nE, oculto: ap.oculto || (game.user.isGM && !!guardadoDe(i)), inspecionado: this._inspecao?.id === i.id, selos: selosHtml(v),
        revelado: v !== i && !game.user.isGM,
        grupo: grupoDe(i), subtags: subtagsDe(i), especial: !!(ap.nM || ap.nE || ap.oculto || selosHtml(v)),
        precoNum: c.unCompra(i), cabe: Math.round(c.unCompra(i) * 10) <= disponivel,
        caro: Math.round(c.unCompra(i) * 10) > disponivel,
        qtd: tem === Infinity ? '∞' : `×${resta}`,
        esgotado: resta <= 0,
        dica: [grade.vendedor ? v.name : '', resta <= 0 ? 'Já está tudo na cesta' : ''].filter(Boolean).join(' · '),
        preco: precoDisplay(c.unCompra(i)),
      };
    });

    // Sem grupo, volta para o personagem.
    if (!c.grupo) this._doGrupo = false;
    const itensComprador = c.inventario.filter(i => !!i._chaveGrupo === this._doGrupo).map(i => {
      const k = chaveDoItem(i);
      const qtd = qtdDoFregues(i) - (this._venda.get(k) ?? 0);
      const valor = c.unVenda(i);
      const vendivel = !!cfg?.aceitaVenda && valor > 0 && qtd > 0;
      // Sem dica no caso comum: a cesta "Vendendo" já explica o clique.
      let dica = '';
      if (!cfg?.aceitaVenda) dica = `${this.vendedor.name} não compra itens`;
      else if (!(valor > 0)) dica = 'Sem valor de venda';
      else if (qtd <= 0) dica = 'Já está tudo na cesta';
      const ap = aprimoramentosDe(i);
      return {
        id: k, nome: i.name, img: i.img, busca: normalizar(i.name),
        tier: ap.tier, nM: ap.nM, nE: ap.nE, oculto: ap.oculto, inspecionado: this._inspecao?.id === k, selos: selosHtml(i),
        qtd, vendivel, dica: [grade.comprador ? i.name : '', dica].filter(Boolean).join(' · '),
        equipado: i.system?.equipado === true,
        riqueza: ehRiqueza(i),
        preco: valor > 0 ? precoDisplay(valor) : '—',
        grupo: grupoDe(i), subtags: subtagsDe(i), especial: !!(ap.nM || ap.nE || ap.oculto || selosHtml(i)), precoNum: valor,
      };
    });
    const listaVendedor = organizar(itensVendedor, this._filtro.vendedor, this._ordem.vendedor);
    const listaComprador = organizar(itensComprador, this._filtro.comprador, this._ordem.comprador);

    // maxDe: quanto dá para pôr na cesta (o estoque, ou a pilha do personagem).
    const linhas = (cesta, docs, un, maxDe) => [...cesta].map(([id, qtd]) => {
      const real = docs.get(id);
      const item = vistaPara(real, this.comprador);
      const ap = aprimoramentosDe(item);
      const max = maxDe(real);
      return {
        id, qtd, nome: item.name, img: item.img, tier: ap.tier, nM: ap.nM, nE: ap.nE, oculto: ap.oculto, selos: selosHtml(item),
        total: precoDisplay(un(item) * qtd), max: Number.isFinite(max) ? max : null, podeMais: qtd < max,
        doGrupo: !!real._chaveGrupo,
      };
    });

    const ajuste = rotuloAjuste(c.pctCompra);
    let saldo = { tipo: 'zero', rotulo: '', texto: '' };
    if (c.saldo > 0) saldo = { tipo: 'paga', rotulo: 'Você paga', texto: precoDisplay(c.saldo / 10) };
    else if (c.saldo < 0) saldo = { tipo: 'recebe', rotulo: 'Você recebe', texto: precoDisplay(-c.saldo / 10) };
    else if (c.temLinhas) saldo = { tipo: 'zero', rotulo: 'Troca', texto: 'sem diferença' };

    return {
      fechado: !cfg,
      ocupado: this._ocupado,
      busca: this._busca,
      vendedor: {
        nome: this.vendedor.name,
        img: this.vendedor.img,
        ilimitado: !!cfg?.caixaIlimitado,
        moedas: moedasComTotal(caixaEmCobre(this.vendedor), dv, { mostrarTl: mundoUsaPlatina() }),
        ...listaVendedor,
        grade: grade.vendedor,
        vazio: listaVendedor.filtrado && itensVendedor.length ? 'Nada com esse filtro.' : `${this.vendedor.name} não tem nada à venda.`,
      },
      comprador: {
        nome: this.comprador.name,
        grupo: c.grupo?.nome ?? '',
        doGrupo: this._doGrupo,
        img: this.comprador.img,
        moedas: moedasComTotal(toCobre(c.carteira.to, c.carteira.tp, c.carteira.tc, c.carteira.tl), c.carteira, { mostrarTl: atorUsaPlatina(this.comprador) }),
        ...listaComprador,
        grade: grade.comprador,
        vazio: listaComprador.filtrado && itensComprador.length ? 'Nada com esse filtro.' : (this._doGrupo ? 'O estoque do grupo está vazio.' : 'Nada para vender.'),
      },
      compra: { linhas: linhas(this._compra, c.porId, c.unCompra, qtdEmEstoque), total: precoDisplay(c.compraCobre / 10) },
      venda: { linhas: linhas(this._venda, c.doFregues, c.unVenda, qtdDoFregues), total: precoDisplay(c.vendaCobre / 10) },
      aceitaVenda: !!cfg?.aceitaVenda,
      precoVenda: Math.round(c.pctVenda),
      precoRiqueza: Math.round(c.pctRiqueza),
      grade: emGrade,
      mestre: game.user.isGM,
      espectador: this._espectador,
      temRiquezas: c.inventario.some(ehRiqueza),
      barganha: [0, 10, 20].map(v => ({ valor: v, rotulo: v ? `${v}%` : 'Não', ativo: v === this._barganha })),
      barganhaOutro: [0, 10, 20].includes(this._barganha) ? { ativo: false, valor: '' } : { ativo: true, valor: this._barganha },
      comBarganha: this._barganha !== 0 || (this._barganhaVenda ?? 0) !== 0,
      barganhaSeparada: this._barganhaVenda !== null,
      barganhaVenda: this._barganhaVenda ?? '',

      ajuste: ajuste.tipo === 'tabela' ? { ...ajuste, rotulo: 'preço de tabela' } : ajuste,
      saldo,
      motivo: c.temLinhas ? c.motivo : (cfg ? '' : c.motivo),
      temLinhas: c.temLinhas,
      pode: c.pode,
    };
  }

  /** O detalhe do item aberto: números, aprimoramentos, descrição e preços. */
  async _dadosInspecao(c) {
    const { lado, id } = this._inspecao;
    const doVendedor = lado === 'vendedor';
    const item = doVendedor ? c.porId.get(id) : c.doFregues.get(id);
    if (!item) { this._inspecao = null; return null; }
    // Identificado só para este personagem: o detalhe mostra o item de verdade.
    const vista = doVendedor ? vistaPara(item, this.comprador, { mestre: true }) : item;
    const revelado = vista !== item && !game.user.isGM;
    const ap = aprimoramentosDe(vista);
    const bruto = String(vista.system?.description?.value ?? '').replace(RE_BLOCO_LOJA, '').trim();
    const descricao = bruto ? await enriquecer(bruto, vista) : '';

    const precos = [];
    let acao = null, acaoRotulo = '', acaoIcone = '';
    if (doVendedor) {
      const tabela = c.precoDe(item);
      const aqui = c.precoAqui(item);
      if (tabela > 0 && aqui !== tabela) precos.push({ rotulo: 'Tabela', valor: precoDisplay(tabela), classe: 'riscado' });
      precos.push({ rotulo: 'Preço', valor: precoDisplay(c.unCompra(item)), classe: 'destaque' });
      const tem = qtdEmEstoque(item);
      const resta = tem - (this._compra.get(id) ?? 0);
      precos.push({ rotulo: 'Em estoque', valor: tem === Infinity ? 'sem fim' : String(Math.max(0, resta)) });
      if (resta > 0) { acao = 'comprar'; acaoRotulo = 'Pôr na cesta'; acaoIcone = 'fa-basket-shopping'; }
    } else {
      precos.push({ rotulo: 'Valor', valor: precoDisplay(Number(item.system?.preco) || 0) });
      precos.push({ rotulo: 'Vende por', valor: precoDisplay(c.unVenda(item)), classe: 'destaque' });
      const resta = qtdDoFregues(item) - (this._venda.get(id) ?? 0);
      if (c.cfg?.aceitaVenda && c.unVenda(item) > 0 && resta > 0) { acao = 'vender'; acaoRotulo = 'Vender'; acaoIcone = 'fa-hand-holding-dollar'; }
    }
    return {
      id, nome: vista.name, img: vista.img, lado, tier: ap.tier || 'comum', tierRotulo: ap.tierRotulo || 'Item comum',
      // Não identificado: os números ficam escondidos (um encanto mudaria o
      // dano ou o crítico), mas o tipo da arma ou armadura se vê de fora.
      oculto: ap.oculto, estatisticas: ap.oculto ? [] : estatisticasDe(vista), etiquetas: etiquetasDe(vista),
      revelado, podeIdentificar: doVendedor && ap.oculto && this.comprador.isOwner,
      // Mestre: o item é o verdadeiro; o aviso diz o que os jogadores veem.
      nomeDosJogadores: game.user.isGM && guardadoDe(item) ? item.name : '',
      entradas: ap.entradas.map(e => ({ ...e, icone: ICONE_ENTRADA[e.tipo] ?? 'fa-circle', rotuloTipo: ROTULO_ENTRADA[e.tipo] ?? e.tipo })),
      descricao, precos, acao, acaoRotulo, acaoIcone,
    };
  }

  /**
   * Nome cortado (reticências): o nome inteiro aparece ao passar o mouse.
   * Só nos que não cabem; refeito quando a janela muda de tamanho.
   */
  _dicasDeNomes(html) {
    const raiz = html[0] ?? html;
    const medir = () => {
      for (const el of raiz.querySelectorAll('.tr-item-nome')) {
        if (el.scrollWidth > el.clientWidth + 1) el.dataset.tooltip = el.textContent.trim();
        else delete el.dataset.tooltip;
      }
    };
    requestAnimationFrame(medir);
    this._observadorNomes?.disconnect();
    const colunas = raiz.querySelector('.tr-colunas');
    if (colunas && globalThis.ResizeObserver) {
      this._observadorNomes = new ResizeObserver(foundry.utils.debounce(medir, 150));
      this._observadorNomes.observe(colunas);
    }
  }

  _aplicarBusca(html) {
    const raiz = html[0] ?? html;
    for (const lado of ['vendedor', 'comprador']) {
      const q = normalizar(this._busca[lado]).trim();
      const comItens = new Set();
      for (const li of raiz.querySelectorAll(`[data-lista="${lado}"] .tr-item`)) {
        li.hidden = !!q && !(li.dataset.busca ?? '').includes(q);
        if (!li.hidden) comItens.add(li.dataset.grupo);
      }
      // Cabeçalho de categoria sem nenhum item à vista some junto.
      for (const cab of raiz.querySelectorAll(`[data-lista="${lado}"] .tr-grupo`)) {
        cab.hidden = !comItens.has(cab.dataset.grupo);
      }
    }
  }

  activateListeners(html) {
    super.activateListeners(html);
    this._aplicarBusca(html);

    // Categoria, especiais, "dá para pagar" e a ordem de cada lista.
    const ladoDe = el => el.closest('[data-filtros]').dataset.filtros;
    html.find('[data-filtro-grupo]').on('click', ev => {
      const f = this._filtro[ladoDe(ev.currentTarget)];
      const g = ev.currentTarget.dataset.filtroGrupo;
      f.grupo = f.grupo === g ? '' : g;
      f.sub = [];
      this.render();
    });
    html.find('[data-filtro-sub]').on('click', ev => {
      const f = this._filtro[ladoDe(ev.currentTarget)];
      const tag = ev.currentTarget.dataset.filtroSub;
      f.sub = f.sub.includes(tag) ? f.sub.filter(t => t !== tag) : [...f.sub, tag];
      this.render();
    });
    html.find('[data-filtro-alternar]').on('click', ev => {
      const f = this._filtro[ladoDe(ev.currentTarget)];
      const chave = ev.currentTarget.dataset.filtroAlternar;
      f[chave] = !f[chave];
      this.render();
    });
    // Ordem: um botão que alterna nome, menor preço e maior preço.
    // Lista ou grade: vale para as duas listas.
    html.find('[data-vista]').on('click', ev => {
      this._vista = ev.currentTarget.dataset.vista === 'grade' ? 'grade' : 'lista';
      gravarVista(this._vista);
      this.render();
    });
    html.find('button[data-ordem]').on('click', ev => {
      const lado = ladoDe(ev.currentTarget);
      const i = ORDENS.findIndex(o => o.valor === this._ordem[lado]);
      this._ordem[lado] = ORDENS[(i + 1) % ORDENS.length].valor;
      this.render();
    });

    // Personagem ou estoque do grupo, na lista da esquerda.
    html.find('[data-fonte-grupo]').on('click', () => {
      this._doGrupo = !this._doGrupo;
      this._filtro.comprador.grupo = '';
      this.render();
    });

    html.find('[data-busca]').filter('input').on('input', ev => {
      this._busca[ev.currentTarget.dataset.busca] = ev.currentTarget.value;
      this._aplicarBusca(html);
    });

    html.find('.tr-item[data-acao]').on('click', ev => {
      if (this._ocupado) return;
      const { acao, id } = ev.currentTarget.dataset;
      this._mover(acao, id, ev.shiftKey);
    });

    // Detalhe do item: a lupa da linha ou o botão direito.
    const inspecionar = (lado, id) => {
      const igual = this._inspecao?.lado === lado && this._inspecao?.id === id;
      if (igual) return this._janelaInspecao?.close();
      this._inspecao = { lado, id };
      this._abrirInspecao();
      this.render();
    };
    html.find('.tr-inspecionar').on('click', ev => {
      ev.stopPropagation();
      const li = ev.currentTarget.closest('[data-id]');
      inspecionar(li.closest('[data-lista]').dataset.lista, li.dataset.id);
    });
    html.find('[data-lista] .tr-item').on('contextmenu', ev => {
      ev.preventDefault();
      inspecionar(ev.currentTarget.closest('[data-lista]').dataset.lista, ev.currentTarget.dataset.id);
    });
    // Na cesta também: o item comprado é do vendedor; o vendido, do personagem.
    html.find('.tr-item--cesta').on('contextmenu', ev => {
      ev.preventDefault();
      inspecionar(ev.currentTarget.dataset.origem, ev.currentTarget.dataset.id);
    });
    // Cesta: − e + mudam um, o campo diz quantos, o X tira o item.
    html.find('.tr-item--cesta [data-cesta]').on('click', ev => {
      ev.stopPropagation();
      if (this._ocupado) return;
      const { id, origem } = ev.currentTarget.closest('[data-origem]').dataset;
      const compra = origem === 'vendedor';
      const a = ev.currentTarget.dataset.cesta;
      if (a === 'mais') this._mover(compra ? 'comprar' : 'vender', id, false);
      else this._mover(compra ? 'devolver-compra' : 'devolver-venda', id, a === 'tirar');
    });
    html.find('.tr-item--cesta [data-cesta-qtd]').on('change', ev => {
      if (this._ocupado) return;
      const { id, origem } = ev.currentTarget.closest('[data-origem]').dataset;
      const cesta = origem === 'vendedor' ? this._compra : this._venda;
      const n = Math.floor(Number(ev.currentTarget.value));
      if (Number.isFinite(n) && n > 0) cesta.set(id, n); // o teto (estoque/pilha) vem do _calcular
      else cesta.delete(id);
      this.render();
      this._mudouCesta();
    }).on('keydown', ev => { if (ev.key === 'Enter') ev.currentTarget.blur(); })
      .on('click', ev => ev.stopPropagation());
    this._dicasDeNomes(html);
    // O detalhe acompanha a troca: preço (barganha) e estoque mudam lá também.
    if (this._janelaInspecao?.rendered) this._janelaInspecao.render();

    this._animarSeletores(html);
    // Barganha vencida: 10% ou 20% a favor de quem barganhou.
    html.find('[data-barganha]').on('click', ev => {
      this._barganha = Number(ev.currentTarget.dataset.barganha) || 0;
      this.render();
      this._mudouCesta();
    });
    // Valor personalizado: poderes que passam dos 20 pontos.
    html.find('[data-barganha-outro]').on('change', ev => {
      const v = Math.round(Number(ev.currentTarget.value));
      // Sem teto nem piso: quanto vale é decisão do Mestre (o chat avisa).
      this._barganha = Number.isFinite(v) ? v : 0;
      this.render();
      this._mudouCesta();
    }).on('keydown', ev => { if (ev.key === 'Enter') ev.currentTarget.blur(); });
    // Compra e venda separadas (ex.: o vendedor cobra 10% a mais, mas compra
    // pelo normal). Ligado, os botões acima valem só para a compra.
    html.find('[data-barganha-separar]').on('click', () => {
      const aplicar = () => {
        this._barganhaVenda = this._barganhaVenda === null ? this._barganha : null;
        this.render();
        this._mudouCesta();
      };
      const venda = html[0]?.querySelector?.('.tr-barganha-venda') ?? html.find('.tr-barganha-venda')[0];
      if (this._barganhaVenda === null || !venda || this._vendaSaindo
        || window.matchMedia?.('(prefers-reduced-motion: reduce)').matches) return aplicar();
      // Fechar: o conteúdo some primeiro e o espaço fecha até zero; só então redesenha.
      this._vendaSaindo = true;
      venda.style.setProperty('--tr-largura', `${venda.offsetWidth}px`);
      venda.classList.add('tr-saindo');
      let feito = false;
      const fim = () => { if (feito) return; feito = true; this._vendaSaindo = false; aplicar(); };
      venda.addEventListener('animationend', (ev) => { if (ev.target === venda) fim(); });
      setTimeout(fim, 400);
    });
    html.find('[data-barganha-venda]').on('change', ev => {
      const v = Math.round(Number(ev.currentTarget.value));
      this._barganhaVenda = Number.isFinite(v) ? v : 0;
      this.render();
      this._mudouCesta();
    }).on('keydown', ev => { if (ev.key === 'Enter') ev.currentTarget.blur(); });

    html.find('[data-acao="limpar"]').on('click', () => {
      this._compra.clear();
      this._venda.clear();
      this.render();
      this._mudouCesta();
    });
    html.find('[data-acao="fechar"]').on('click', () => this._fechar());
    // Só o Mestre: rolar a Vontade do comerciante sem sair da troca.
    html.find('[data-rolar-vontade]').on('click', () => rolarBarganha(this.vendedor));
  }

  /** Põe na cesta ou tira dela: um por clique, a pilha toda com Shift. */
  _mover(acao, id, tudo) {
    const c = this._calcular();
    if (acao === 'comprar') {
      const item = c.porId.get(id);
      if (!item) return;
      const tem = qtdEmEstoque(item);
      const ja = this._compra.get(id) ?? 0;
      const resta = tem - ja;
      if (resta <= 0) return;
      // Peça sem fim: Shift leva 10 de uma vez.
      const mais = tudo ? (tem === Infinity ? 10 : resta) : 1;
      this._compra.set(id, ja + mais);
    } else if (acao === 'vender') {
      const item = c.doFregues.get(id);
      if (!item) return;
      const ja = this._venda.get(id) ?? 0;
      const resta = qtdDoFregues(item) - ja;
      if (resta <= 0) return;
      this._venda.set(id, ja + (tudo ? resta : 1));
    } else {
      const cesta = acao === 'devolver-compra' ? this._compra : this._venda;
      const ja = cesta.get(id) ?? 0;
      const fica = tudo ? 0 : ja - 1;
      if (fica > 0) cesta.set(id, fica);
      else cesta.delete(id);
    }
    this.render();
    this._mudouCesta();
  }

  async _fechar() {
    // Quem acompanha não fecha: pede ao dono da negociação, que tem a
    // mesma cesta. Um só cliente fecha, e o Mestre ainda recusa repetição.
    if (this._espectador) {
      if (this._ocupado) return;
      game.socket.emit(CANAL_TROCA, { tipo: 'troca-fechar', de: game.user.id, sessao: this.sessao });
      ui.notifications.info(`Pedido para fechar enviado a quem negocia por ${this.comprador.name}.`);
      return;
    }
    if (this._ocupado) return;
    await this._carregarPrecos();
    const c = this._calcular();
    if (!c.pode) {
      if (c.motivo) ui.notifications.warn(c.motivo);
      return;
    }
    this._ocupado = true;
    this.render();
    this._transmitir();

    try {
      // Retrato do negócio antes de qualquer peça mudar de dono.
      const compras = [...this._compra].map(([id, qty]) => {
        const item = c.porId.get(id);
        // Identificado para este personagem: chega identificado. Para os
        // outros, segue não identificado. A lista de quem identificou fica.
        const dados = identificadoPara(item, this.comprador) ? dadosRevelados(item) : item.toObject();
        if (dados.flags?.[MODULE_ID]) delete dados.flags[MODULE_ID][FLAG_IDENTIFICADO_POR];
        // No cartão do chat, o nome que todos conhecem.
        return { item, dados, qty, nomePublico: item.name, base: this._precoDe(item), origem: origemDaPeca(item) ?? item.uuid };
      });
      const vendas = [...this._venda].map(([id, qty]) => {
        const item = c.doFregues.get(id);
        const dados = item.toObject();
        dados.system.qtd = qty;
        foundry.utils.setProperty(dados, `flags.${MODULE_ID}.sourceUuid`,
          item.getFlag(MODULE_ID, 'sourceUuid') ?? item._stats?.compendiumSource ?? (item._chaveGrupo ? null : item.uuid));
        const grupo = item._chaveGrupo ? { folderId: c.grupo.folderId, entryId: item.id } : null;
        return { item, dados, qty, grupo };
      });

      // O Mestre fecha o negócio inteiro de uma vez (vendedor, personagem,
      // estoque do grupo, itens e moedas, lidos na hora). Aqui só se mostra
      // o resultado: se a resposta atrasar, o pedido é cancelado lá e, se
      // ele já estava rodando, o resultado chega depois em `concluir`.
      const versao = this._versao;
      const concluir = async (r) => {
        if (!r?.ok) {
          if (!r?.cancelado) ui.notifications.warn(r?.erro ?? 'O negócio não foi concluído.');
          return false;
        }
        await this._cartao({ c, compras, vendas, novo: r.novo, pago: r.pago, troco: r.troco, recebido: r.recebido });
        // Só limpa as cestas se ninguém mexeu nelas enquanto isso.
        if (this._versao === versao) {
          this._compra.clear();
          this._venda.clear();
          this._versao = foundry.utils.randomID();
        }
        return true;
      };
      const r = await pedirAoMercador('trocar', {
        mercadorId: this.vendedor.id,
        compradorUuid: this.comprador.uuid,
        sessao: this.sessao,
        versao,
        linhas: compras.map(x => ({ itemId: x.item.id, qty: x.qty })),
        itensVenda: vendas.map(x => x.dados),
        vendasPersonagem: vendas.filter(x => !x.grupo).map(x => ({ itemId: x.item.id, qty: x.qty })),
        vendasGrupo: vendas.filter(x => x.grupo).map(x => ({ folderId: x.grupo.folderId, entryId: x.grupo.entryId, qty: x.qty })),
        entregas: compras.map(x => ({ dados: x.dados, origem: x.origem, qty: x.qty, base: x.base })),
        saldoCobre: c.saldo,
      }, {
        aoAtrasar: async (tarde) => {
          if (await concluir(tarde)) ui.notifications.info(`O negócio com ${this.vendedor.name} foi concluído pelo mestre.`);
          if (this.rendered) this.render();
          this._transmitir();
        },
      });
      if (r.atrasado) ui.notifications.warn(r.erro);
      else await concluir(r);
    } catch (err) {
      console.error(`${MODULE_ID} | Falha ao fechar negócio`, err);
      ui.notifications.error('O negócio não foi concluído (veja o console).');
    } finally {
      this._ocupado = false;
      if (this.rendered) this.render();
      this._transmitir();
    }
  }

  async _cartao({ c, compras, vendas, novo, pago, troco, recebido }) {
    // Com barganha, o Mestre sempre fica sabendo (pode vetar): o cartão sai
    // mesmo com as mensagens da loja desligadas, sussurrado aos mestres.
    const comBarganha = !!c.barganha || !!c.barganhaVenda;
    const sinal = (v) => `${v > 0 ? '+' : ''}${v}%`;
    const aFavor = (v) => v >= 0 ? esc(this.comprador.name) : esc(this.vendedor.name);
    const ligadas = game.settings.get(MODULE_ID, 'enableChatMessages');
    if (!ligadas && !comBarganha) return;
    const esc = foundry.utils.escapeHTML;
    const saldoTexto = c.saldo > 0 ? `${this.comprador.name} pagou ${precoDisplay(c.saldo / 10)}`
      : c.saldo < 0 ? `${this.comprador.name} recebeu ${precoDisplay(-c.saldo / 10)}` : 'sem diferença';
    const barganha = comBarganha ? [
      linhaCartao('<i class="fa-solid fa-comments-dollar"></i> Barganha',
        c.barganhaVenda === c.barganha
          ? `<b>${sinal(c.barganha)}</b> a favor de ${aFavor(c.barganha)}`
          : `compra <b>${sinal(c.barganha)}</b>, venda <b>${sinal(c.barganhaVenda)}</b>`),
      linhaCartao('Preços', `compra a ${Math.round(c.pctCompra)}%, venda a ${Math.round(c.pctVenda)}%`),
      linhaCartao('Total', `<b>${saldoTexto}</b>`),
    ].join('') : '';
    const peca = (img, nome, qty) => `<div class="t20l-item"><img src="${esc(img)}" alt="" />${esc(nome)}${qty > 1 ? ` <em>×${qty}</em>` : ''}</div>`;
    const corpo = [
      compras.length ? linhaCartao('Comprou', `<b>${precoDisplay(c.compraCobre / 10)}</b>`) : '',
      ...compras.map(x => peca(x.dados.img, x.nomePublico ?? x.dados.name, x.qty)),
      vendas.length ? linhaCartao('Vendeu', `<b>${precoDisplay(c.vendaCobre / 10)}</b>`) : '',
      ...vendas.map(x => peca(x.dados.img, x.grupo ? `${x.dados.name} (do grupo)` : x.dados.name, x.qty)),
      linhaPagamento(pago),
      troco ? linhaCartao('Troco', moedasChips(troco)) : '',
      recebido ? linhaCartao('Recebido', moedasChips(recebido)) : '',
      barganha,
    ].join('');
    const gms = game.users.filter(u => u.isGM).map(u => u.id);
    const whisper = ligadas ? getChatRecipients() : gms;
    await ChatMessage.create({
      speaker: ChatMessage.getSpeaker({ actor: this.comprador }),
      content: cartaoLoja({
        icone: 'fa-handshake',
        titulo: `negociou com ${this.vendedor.name}${comBarganha ? ' (com barganha)' : ''}`,
        ator: this.comprador.name,
        corpo,
        saldo: { tl: novo.tl ?? c.carteira.tl, to: novo.to, tp: novo.tp, tc: novo.tc },
        mostrarTl: atorUsaPlatina(this.comprador),
      }),
      whisper,
    });
  }
}

/** Abre (ou traz para a frente) a negociação do personagem com o vendedor. */
export function abrirTroca(comprador, vendedor, { espectador = false } = {}) {
  const aberta = Object.values(ui.windows).find(w => w instanceof TrocaApplication
    && w.comprador.id === comprador.id && w.vendedor.id === vendedor.id);
  if (aberta) {
    if (espectador) pedirEstado(aberta.sessao);
    return aberta.bringToTop();
  }
  const janela = new TrocaApplication(comprador, vendedor, { espectador });
  janela.render(true);
  // Quem acompanha começa do estado atual do jogador.
  if (espectador) pedirEstado(janela.sessao);
}

/* ─────────────────────────────────────────────
   Negociação ao vivo: o Mestre acompanha (e mexe) na troca de um jogador
───────────────────────────────────────────── */

// Nome fixo: MODULE_ID vem do main.js, que importa este arquivo (ciclo), e
// ainda não existe quando este arquivo é avaliado.
const CANAL_TROCA = 'module.t20-hayd-loja';
const pedirEstado = sessao => game.socket.emit(CANAL_TROCA, { tipo: 'troca-pedir-estado', de: game.user.id, sessao });
const janelasDaSessao = sessao => Object.values(ui.windows).filter(w => w instanceof TrocaApplication && w.sessao === sessao);
let coletorDeNegociacoes = null;

function receberTroca(msg) {
  if (!String(msg?.tipo ?? '').startsWith('troca-') || msg.de === game.user.id) return;
  switch (msg.tipo) {
    case 'troca-estado':
      // Só o dono do personagem ou um Mestre mexe nesta negociação.
      for (const w of janelasDaSessao(msg.sessao)) if (w._podeMexer(msg.de)) w._aplicarEstado(msg.estado);
      break;
    case 'troca-fechar':
      // Quem acompanha pediu para fechar: o dono fecha com a cesta dele.
      for (const w of janelasDaSessao(msg.sessao)) {
        if (!w._espectador && w._podeMexer(msg.de)) { w._fechar(); break; }
      }
      break;
    case 'troca-pedir-estado':
      janelasDaSessao(msg.sessao).find(w => !w._espectador)?._transmitir();
      break;
    case 'troca-quem':
      // O Mestre pergunta quem está negociando com este comerciante.
      for (const w of Object.values(ui.windows)) {
        if (!(w instanceof TrocaApplication) || w._espectador || w.vendedor.id !== msg.vendedorId) continue;
        game.socket.emit(CANAL_TROCA, {
          tipo: 'troca-estou', de: game.user.id, para: msg.de, sessao: w.sessao,
          compradorId: w.comprador.id, compradorUuid: w.comprador.uuid, compradorNome: w.comprador.name,
          compradorImg: w.comprador.img, usuario: game.user.name,
        });
      }
      break;
    case 'troca-estou':
      if (msg.para === game.user.id) coletorDeNegociacoes?.(msg);
      break;
    case 'troca-fechada': {
      const espectadores = janelasDaSessao(msg.sessao).filter(w => w._espectador && w._podeMexer(msg.de));
      for (const w of espectadores) {
        clearTimeout(w._destravar);
        w._ocupado = false;
        if (w.rendered) w.render();
      }
      if (espectadores.length) ui.notifications.info(`${msg.usuario} fechou a negociação.`);
      break;
    }
  }
}
Hooks.once('ready', () => game.socket.on(CANAL_TROCA, receberTroca));

/**
 * "Ver negociação" do Mestre: pergunta quem está com a troca deste
 * comerciante aberta. Ninguém: abre como os jogadores veem. Alguém: escolhe
 * de quem acompanhar (em tempo real, podendo mexer junto).
 */
export async function verNegociacoes(vendedor) {
  const achadas = new Map();
  coletorDeNegociacoes = msg => achadas.set(msg.sessao, msg);
  // Pergunta duas vezes (uma resposta perdida não esconde ninguém).
  const perguntar = () => game.socket.emit(CANAL_TROCA, { tipo: 'troca-quem', de: game.user.id, vendedorId: vendedor.id });
  perguntar();
  await new Promise(r => setTimeout(r, 400));
  perguntar();
  await new Promise(r => setTimeout(r, 600));
  coletorDeNegociacoes = null;
  if (!achadas.size) return abrirLojaDoMercador(vendedor);

  const esc = v => foundry.utils.escapeHTML(String(v ?? ''));
  const lista = [...achadas.values()];
  const botoes = lista.map((m, i) => `<button type="button" class="tr-ao-vivo-op" data-i="${i}" aria-label="Acompanhar ${esc(m.compradorNome)}">
      <img src="${esc(m.compradorImg)}" alt="">
      <span class="tr-ao-vivo-nome"><b>${esc(m.compradorNome)}</b><small><i class="fa-solid fa-user"></i> ${esc(m.usuario)}</small></span>
      <i class="fa-solid fa-chevron-right tr-ao-vivo-seta"></i>
    </button>`).join('');
  const escolhida = await new Promise(resolve => {
    const d = new Dialog({
      title: `Negociações com ${vendedor.name}`,
      content: `<p class="tr-ao-vivo-intro">Negociando agora:</p><div class="tr-ao-vivo">${botoes}</div>`,
      buttons: {
        vitrine: { icon: '<i class="fa-solid fa-store"></i>', label: 'Ver como os jogadores veem', callback: () => resolve('vitrine') },
      },
      close: () => resolve(null),
      render: html => {
        (html[0] ?? html).querySelectorAll('.tr-ao-vivo-op').forEach(b => b.addEventListener('click', () => {
          resolve(lista[Number(b.dataset.i)]);
          d.close();
        }));
      },
    }, { classes: ['dialog', 'hayd-ui', 'hayd-ui-escuro', 't20-loja-ao-vivo'], width: 340 });
    d.render(true);
  });
  if (!escolhida) return;
  if (escolhida === 'vitrine') return abrirLojaDoMercador(vendedor);
  const comprador = game.actors.get(escolhida.compradorId) ?? await fromUuid(escolhida.compradorUuid);
  if (!comprador) return ui.notifications.warn('Não achei o personagem dessa negociação.');
  abrirTroca(comprador, vendedor, { espectador: true });
}

/**
 * Detalhe de um item da troca, numa janela própria ao lado da troca: os
 * números do item, cada melhoria/encanto/material com o que faz, a
 * descrição e os preços. O botão põe o item na cesta da troca.
 */
class InspecaoApplication extends Application {
  constructor(troca, options = {}) {
    super(options);
    this.troca = troca;
    this._titulo = 'Item';
  }

  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      template: `modules/${MODULE_ID}/templates/inspecao.hbs`,
      width: 460,
      height: 'auto',
      resizable: true,
      classes: ['t20-loja-troca', 't20-loja-inspecao', 'hayd-ui', 'hayd-ui-escuro'],
    });
  }

  get id() { return `t20-loja-inspecao-${this.troca.comprador.id}-${this.troca.vendedor.id}`; }
  get title() { return this._titulo; }

  async getData() {
    await this.troca._carregarPrecos();
    const inspecao = this.troca._inspecao ? await this.troca._dadosInspecao(this.troca._calcular()) : null;
    if (!inspecao) {
      setTimeout(() => this.close(), 0);
      return {};
    }
    this._titulo = inspecao.nome;
    return { inspecao };
  }

  activateListeners(html) {
    super.activateListeners(html);
    // Título da janela acompanha o item mostrado.
    html.closest('.app').find('.window-title').text(this._titulo);
    html.find('[data-insp-acao]').on('click', ev => {
      if (this.troca._ocupado) return;
      this.troca._mover(ev.currentTarget.dataset.inspAcao, ev.currentTarget.dataset.id, false);
    });
    html.find('[data-insp-identificar]').on('click', async ev => {
      const botao = ev.currentTarget;
      const item = this.troca.vendedor.items.get(botao.dataset.id);
      if (!item || !guardadoDe(item)) return;
      botao.disabled = true;
      try { await tentarIdentificarNaLoja(item, this.troca.comprador); }
      finally { if (this.rendered) botao.disabled = false; }
    });
  }

  async close(options = {}) {
    // Fechada à mão: a linha da troca deixa de ficar marcada.
    if (!options.pelaTroca && this.troca._inspecao) {
      this.troca._inspecao = null;
      if (this.troca.rendered) this.troca.render();
    }
    if (this.troca._janelaInspecao === this) this.troca._janelaInspecao = null;
    return super.close(options);
  }
}
