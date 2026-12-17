/**
 * Mercadores — atores do tipo "Mercador" (deste módulo) que são lojas.
 *
 * O estoque é o INVENTÁRIO do ator: só o que está lá (e na quantidade que
 * está) pode ser comprado. O caixa é o DINHEIRO do ator: o mercador recebe
 * o que os personagens pagam e só compra deles enquanto tiver moedas.
 *
 * Por cima disso, cada mercador pode ter um "catálogo da comunidade": itens
 * do catálogo geral da loja que ele vende sem limite de quantidade, filtrados
 * pelas regras de economia do Livro Básico (p. 271): aldeia, vila, cidade e
 * metrópole. "Gerar estoque" rola as quantidades e o caixa dessas regras.
 *
 * Quem compra quase nunca é dono do ator do mercador, então as mudanças no
 * mercador (tirar do estoque, receber, pagar) vão por socket para um mestre
 * conectado, que as executa uma por vez.
 */

import { MODULE_ID } from './main.js';
// Ciclo com shop-app.js: só usadas dentro das operações, depois de tudo carregado.
import { entregarItem, debitarCarteira, creditarCarteira } from './shop-app.js';
import { tirarDoGrupo, devolverAoGrupo, motivoDoGrupo } from './estoque-grupo.mjs';

const FLAG = 'mercador';

/** Tipo de ator dos mercadores (módulo + subtipo, como o Foundry nomeia). */
export const TIPO_MERCADOR = 't20-hayd-loja.mercador';

/**
 * Estilos de mercador, escolhidos na ficha:
 * - mercado: a loja da cidade, com catálogo da comunidade e as regras do
 *   livro, e a vitrine da loja;
 * - vendedor: estoque curto montado à mão (sem encomendas), normalmente um
 *   token no mapa, que negocia numa janela de troca.
 */
export const ESTILOS = {
  mercado: { rotulo: 'Mercado', icone: 'fa-store', resumo: 'A loja da cidade: os jogadores a abrem pelo botão Loja da ficha deles. Vende o catálogo da comunidade, com as regras do livro.' },
  vendedor: { rotulo: 'Vendedor', icone: 'fa-handshake', resumo: 'Estoque montado à mão. Fica no mapa: os jogadores negociam com dois cliques no token.' },
};

/* ─────────────────────────────────────────────
   Comunidades (Livro Básico, p. 271)
───────────────────────────────────────────── */

/**
 * O que cada tipo de comunidade oferece. `catalogo` é o que o mercador vende
 * sem limite; `gerar` é o que "Gerar estoque" coloca no inventário com
 * quantidade rolada; `caixa` é a rolagem do dinheiro disponível.
 */
export const COMUNIDADES = {
  aldeia: {
    rotulo: 'Aldeia',
    icone: 'fa-wheat-awn',
    populacao: 'Até 1.000 habitantes',
    economia: 'Um único armazém. Só itens de até T$ 50, em quantidades limitadas (1d6 de cada). Caixa de 1d4 × T$ 100.',
    interpretacao: 'Gerar estoque sorteia uma parte (variedade ajustável, 40% por padrão) dos itens de até T$ 50 e rola 1d6 de cada. Sem encomendas.',
    catalogo: { ativo: false, precoMax: 50, excluirRaros: false, magias: false },
    gerar: { precoMax: 50, comuns: '1d6', sortimento: 40, raros: null, valiosos: null },
    caixa: { formula: '1d4 * 100', ilimitado: false },
    superiores: false,
  },
  vila: {
    rotulo: 'Vila',
    icone: 'fa-house-chimney',
    populacao: 'Até 5.000 habitantes',
    economia: 'Mercado com lojas e oficinas. Itens de até T$ 1.000; os raros (armas exóticas, armas de fogo, alquímicos) existem em 2d6 exemplares ou não existem. Caixa de 1d6 × T$ 1.000.',
    interpretacao: 'Encomendas: itens comuns de até T$ 1.000, sem limite. Gerar estoque: cada item raro tem 50% de chance de existir e, se existir, vem em 2d6 unidades.',
    catalogo: { ativo: true, precoMax: 1000, excluirRaros: true, magias: false },
    gerar: { precoMax: 1000, comuns: null, sortimento: 100, raros: '2d6', chanceRaro: 50, valiosos: null },
    caixa: { formula: '1d6 * 1000', ilimitado: false },
    superiores: false,
  },
  cidade: {
    rotulo: 'Cidade',
    icone: 'fa-chess-rook',
    populacao: 'Até 25.000 habitantes',
    economia: 'Praticamente qualquer item mundano. Itens acima de T$ 10.000 podem não estar disponíveis. Caixa de 2d4 × T$ 10.000.',
    interpretacao: 'Encomendas: tudo até T$ 10.000, sem limite, mais itens superiores. Gerar estoque: 1d6 itens acima de T$ 10.000, uma unidade de cada.',
    catalogo: { ativo: true, precoMax: 10000, excluirRaros: false, magias: false },
    gerar: { precoMax: null, comuns: null, sortimento: 0, raros: null, valiosos: { quantos: '1d6', acimaDe: 10000 } },
    caixa: { formula: '2d4 * 10000', ilimitado: false },
    superiores: true,
  },
  metropole: {
    rotulo: 'Metrópole',
    icone: 'fa-crown',
    populacao: 'Por volta de 100 mil habitantes',
    economia: 'Tudo que pode ser imaginado, e o que falta nas lojas respeitáveis está no mercado clandestino. Até itens mágicos, em leilões exclusivos. Dinheiro virtualmente ilimitado.',
    interpretacao: 'Encomendas: o catálogo inteiro, sem limite, com poções, pergaminhos e itens superiores. Gerar estoque: 2d6+2 itens acima de T$ 10.000 (os leilões), uma unidade de cada.',
    catalogo: { ativo: true, precoMax: null, excluirRaros: false, magias: true },
    gerar: { precoMax: null, comuns: null, sortimento: 0, raros: null, valiosos: { quantos: '2d6+2', acimaDe: 10000 } },
    caixa: { formula: null, ilimitado: true },
    superiores: true,
  },
};

/**
 * Vontade do negociante por ND: Ameaças de Arton, Tabela 2-3 C (parâmetros
 * de criaturas especiais), coluna Resistência Forte — Vontade é a
 * resistência forte de um mercador (Livro Básico, p. 259). Bate com o Guia
 * de NPCs: Mercador ND 1/2 tem Von +5, Mercante ND 4 tem Von +14.
 */
export const VONTADE_POR_ND = {
  '1/4': 3, '1/2': 6, '1': 11, '2': 13, '3': 15, '4': 16, '5': 17, '6': 18, '7': 20, '8': 21, '9': 21, '10': 22,
  '11': 24, '12': 26, '13': 26, '14': 28, '15': 28, '16': 30, '17': 30, '18': 32, '19': 32, '20': 34, 'S': 36, 'S+': 38,
};

/** Vontade do ND do vendedor (sem o bônus). */
export function vontadeDoNd(cfg) {
  return VONTADE_POR_ND[cfg?.nd] ?? VONTADE_POR_ND['1/2'];
}

/** Bônus do vendedor contra barganha (ex.: Duro de Enrolar, +5). */
export function bonusBarganha(cfg) {
  return Math.round(Number(cfg?.bonusBarganha) || 0);
}

/** Vontade do vendedor na barganha: a do ND mais o bônus. */
export function vontadeDo(cfg) {
  return vontadeDoNd(cfg) + bonusBarganha(cfg);
}

/** Algum personagem de jogador usa a regra opcional da Tibar de Platina? */
export function mundoUsaPlatina() {
  return game.actors?.some(a => a.hasPlayerOwner && a.getFlag?.('tormenta20', 'sheet.mostrarPlatina')) ?? false;
}

/** Configuração inicial de um mercador recém-criado. */
export function configPadrao(comunidade = 'vila') {
  const c = COMUNIDADES[comunidade] ?? COMUNIDADES.vila;
  return {
    ativo: true,
    comunidade,
    sempreAMostra: false, // aparece no seletor da loja mesmo fora da cena
    catalogo: { ...c.catalogo },
    caixaIlimitado: c.caixa.ilimitado,
    precoCompra: 100,   // % do preço que o jogador paga
    precoVenda: 50,     // % do valor que o mercador paga pelo item do jogador
    aceitaVenda: true,
    superiores: c.superiores,
    estilo: 'mercado',
    nd: '1/2',       // vendedor: ND do negociante (dá a Vontade da barganha)
    bonusBarganha: 0, // vendedor: bônus de Vontade contra barganha, somado ao do ND
    caixaReposicao: '', // vendedor: T$ (número ou rolagem) que o caixa recebe ao repor o estoque
  };
}

export function ehMercador(ator) {
  return ator?.type === TIPO_MERCADOR;
}

/* ─────────────────────────────────────────────
   O estoque não age sobre o Comércio
───────────────────────────────────────────── */

/**
 * Efeito que vem de um item DO PRÓPRIO ator (transferido dele, ou criado no
 * ator por causa dele)? Condições lançadas por outros (a magia de um
 * personagem no vendedor) têm origem no item de quem lançou e continuam.
 */
function efeitoDeItem(ef, ator) {
  if (ef.parent?.documentName === 'Item') return true;
  // O T20 Hayd Itens só cria efeito "de ator" no dono do item.
  if (ef.flags?.['t20-hayd-itens']?.itemId) return true;
  const origem = String(ef.origin ?? '');
  return !!ator && origem.startsWith(`${ator.uuid}.Item.`);
}

/**
 * O que um Comércio tem na prateleira é mercadoria, não equipamento: os
 * efeitos das armas, armaduras e poções do estoque (transferidos pelo
 * Foundry, ou criados no ator pelo T20 Hayd Itens) não valem para ele, nem
 * aparecem no token. Os itens continuam com os efeitos e quem compra os
 * recebe normalmente. Chamada no setup (o sistema já definiu a classe).
 */
export function isolarEfeitosDoEstoque() {
  const proto = CONFIG.Actor.documentClass?.prototype;
  const original = proto?.allApplicableEffects;
  if (typeof original !== 'function' || original._t20LojaEstoque) return;
  const isolado = function* allApplicableEffects() {
    if (this.type !== TIPO_MERCADOR) {
      yield* original.call(this);
      return;
    }
    for (const ef of original.call(this)) if (!efeitoDeItem(ef, this)) yield ef;
  };
  isolado._t20LojaEstoque = true;
  proto.allApplicableEffects = isolado;

  // Nem chega a criar no Comércio os efeitos "de ator" dos itens do estoque.
  Hooks.on('preCreateActiveEffect', (ef) => {
    if (ef.parent?.documentName === 'Actor' && ef.parent.type === TIPO_MERCADOR && efeitoDeItem(ef, ef.parent)) return false;
  });
}

/** Apaga dos Comércios os efeitos de item que ficaram de antes (só o mestre ativo). */
export async function limparEfeitosDoEstoque() {
  if (!game.users.activeGM?.isSelf) return;
  for (const ator of game.actors.filter(a => a.type === TIPO_MERCADOR)) {
    const ids = ator.effects.filter(e => efeitoDeItem(e, ator)).map(e => e.id);
    if (ids.length) await ator.deleteEmbeddedDocuments('ActiveEffect', ids).catch(() => {});
  }
}

/** Mercador no estilo Vendedor (negocia na janela de troca)? */
export function ehVendedor(ator) {
  return ehMercador(ator) && ator.getFlag(MODULE_ID, FLAG)?.estilo === 'vendedor';
}

/**
 * Configuração do mercador (gravada no ator, completada com o padrão), ou
 * null se o ator não for um Mercador. Vale também com a loja fechada.
 */
export function configMercador(ator) {
  if (!ehMercador(ator)) return null;
  const bruto = ator.getFlag(MODULE_ID, FLAG) ?? {};
  const base = configPadrao(bruto.comunidade in COMUNIDADES ? bruto.comunidade : 'vila');
  const cfg = foundry.utils.mergeObject(base, bruto, { inplace: false });
  if (cfg.estilo === 'vendedor') {
    // O vendedor só tem o que está na prateleira. O catálogo gravado fica
    // como está, para valer de novo se o mestre voltar ao estilo Mercado.
    cfg.catalogo = { ...cfg.catalogo, ativo: false };
    cfg.superiores = false;
  }
  return cfg;
}

/** Configuração do mercador só se a loja dele estiver aberta. */
export function lojaAberta(ator) {
  const cfg = configMercador(ator);
  return cfg?.ativo ? cfg : null;
}

/** Ids dos atores com token na cena que o usuário vê e na cena ativa. */
function atoresNasCenas() {
  const ids = new Set();
  for (const cena of new Set([canvas?.scene, game.scenes?.active].filter(Boolean))) {
    for (const t of cena.tokens) if (t.actorId) ids.add(t.actorId);
  }
  return ids;
}

/**
 * Mercadores que aparecem no seletor da loja: os com token na cena (a
 * que o usuário vê ou a ativa) e os marcados "Loja sempre à mostra". O
 * mestre vê todos os de loja aberta. Os da cena vêm primeiro.
 * Vendedores ficam de fora: com eles se negocia pelo token no mapa.
 */
export function mercadoresDisponiveis() {
  const naCena = atoresNasCenas();
  return game.actors
    .filter(a => {
      const cfg = lojaAberta(a);
      return cfg && cfg.estilo !== 'vendedor' && (game.user.isGM || cfg.sempreAMostra || naCena.has(a.id));
    })
    .map(a => ({ ator: a, naCena: naCena.has(a.id), sempreAMostra: !!configMercador(a).sempreAMostra }))
    .sort((x, y) => (y.naCena - x.naCena) || x.ator.name.localeCompare(y.ator.name, 'pt-BR'));
}

/** Mercador do token que o usuário está mirando (atalho para abrir a loja nele). */
export function mercadorMirado() {
  for (const t of game.user?.targets ?? []) {
    const ator = t.actor?.isToken ? game.actors.get(t.document.actorId) : t.actor;
    if (lojaAberta(ator)) return ator;
  }
  return null;
}

/* ─────────────────────────────────────────────
   Estoque
───────────────────────────────────────────── */

/** Tipos de item que um mercador vende (os mesmos que um personagem vende). */
export const TIPOS_ESTOQUE = new Set(['arma', 'equipamento', 'consumivel', 'tesouro']);

export function itemIlimitado(item) {
  return !!item?.getFlag?.(MODULE_ID, 'ilimitado');
}

/**
 * Quantidade para a qual a peça volta quando o vendedor repõe o estoque:
 * um número ("3") ou uma rolagem ("1d6"). Vazio: a peça não é reposta (é
 * o caso do que ele comprou dos personagens).
 */
export function reposicaoDe(item) {
  const r = item?.getFlag?.(MODULE_ID, 'reposicao');
  return r === undefined || r === null ? '' : String(r).trim();
}

/** Texto de reposição válido: inteiro >= 0 ou fórmula de dados do Foundry. */
export function reposicaoValida(texto) {
  const t = String(texto ?? '').trim();
  if (!t) return true;
  if (/^\d+$/.test(t)) return true;
  try { return Roll.validate(t); } catch { return false; }
}

/** Quantas peças há na prateleira. Item sem campo de quantidade conta como 1. */
export function qtdEmEstoque(item) {
  if (itemIlimitado(item)) return Infinity;
  const q = item?.system?.qtd;
  if (q === undefined || q === null || q === '') return 1;
  return Math.max(0, Math.floor(Number(q) || 0));
}

const normalizar = s => String(s ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase().trim();

/** Fonte original de uma peça (compêndio/mundo de onde ela veio). */
export function origemDaPeca(item) {
  return item.getFlag?.(MODULE_ID, 'sourceUuid') ?? item._stats?.compendiumSource ?? item.flags?.core?.sourceId ?? null;
}

/**
 * Devolve uma função que dá o preço de tabela de uma peça do estoque.
 * Uma peça sem preço (por exemplo, um item do mundo criado sem preço e
 * arrastado para o mercador) usa o preço da mesma peça no catálogo da
 * loja: pela origem, senão pelo nome. Sem isso, a peça sumia da vitrine
 * sem aviso nenhum.
 * @param {object[]} catalogo  itens da loja (formatItem de shop-app)
 */
export function precoDaPeca(catalogo = []) {
  const porUuid = new Map(), porNome = new Map();
  for (const c of catalogo) {
    if (c.isSpell || !(c.preco > 0)) continue;
    porUuid.set(c.uuid, c.preco);
    const n = normalizar(c.name);
    if (!porNome.has(n)) porNome.set(n, c.preco);
  }
  return item => {
    const proprio = Number(item.system?.preco);
    if (proprio > 0) return proprio;
    return porUuid.get(origemDaPeca(item)) ?? porNome.get(normalizar(item.name)) ?? 0;
  };
}

/**
 * Preço próprio desta peça neste comércio (ex.: a essência de mana custa
 * T$ 30 aqui, e não 50), ou null. É só o preço de venda dele: o item
 * entregue ao personagem mantém o preço de tabela.
 */
export function precoProprio(item) {
  const p = item?.getFlag?.(MODULE_ID, 'precoProprio');
  return p === undefined || p === null || p === '' || !Number.isFinite(Number(p)) ? null : Math.max(0, Number(p));
}

/** Preço da peça na prateleira: o próprio do comércio ou o de tabela. */
export function precoNaPrateleira(item, precoDe) {
  return precoProprio(item) ?? precoDe(item);
}

/** Itens do inventário do mercador com pelo menos uma peça. */
export function itensDoEstoque(ator) {
  return ator.items.filter(i => TIPOS_ESTOQUE.has(i.type) && qtdEmEstoque(i) > 0);
}

/** Item raro pelas regras da vila: armas exóticas e de fogo, itens alquímicos. */
export function ehRaro(filterTags = []) {
  return filterTags.some(t => t === 'prof:exotica' || t === 'prof:fogo' || t === 'cons:alchemy');
}

/** O item do catálogo geral entra no catálogo deste mercador? */
export function noCatalogo(cfg, shopItem) {
  const cat = cfg?.catalogo;
  if (!cat?.ativo) return false;
  if (shopItem.isSpell) return !!cat.magias;
  const teto = Number(cat.precoMax);
  if (cat.precoMax !== null && cat.precoMax !== '' && Number.isFinite(teto) && teto > 0 && shopItem.preco > teto) return false;
  if (cat.excluirRaros && ehRaro(shopItem.filterTags)) return false;
  return true;
}

/**
 * Moedas do ator em cobre (1 TL = 1.000, 1 TO = 100, 1 TP = 10, 1 TC = 1).
 * A Tibar de Platina é regra opcional: quem não a usa tem sempre 0 TL.
 */
export function caixaEmCobre(ator) {
  const d = ator?.system?.dinheiro ?? {};
  return Math.round((Number(d.tl) || 0) * 1000 + (Number(d.to) || 0) * 100 + (Number(d.tp) || 0) * 10 + (Number(d.tc) || 0));
}

/** Chave para empilhar itens iguais no inventário do mercador. */
export function mesmaPeca(item, dados) {
  if (item.type !== dados.type || item.name !== dados.name) return false;
  // Aprimorado (loja ou T20 Hayd Itens) não empilha: cada peça tem as suas melhorias.
  const aprimorado = d => {
    const f = d?.flags ?? {};
    const i = f['t20-hayd-itens'] ?? {};
    return !!(f[MODULE_ID]?.aprimoramentos || i.melhorias?.length || i.encantos?.length || i.materiais?.length);
  };
  if (aprimorado(item) || aprimorado(dados)) return false;
  // Não identificados (T20 Hayd Itens) só empilham com o mesmo item por trás.
  const ga = item.flags?.['t20-hayd-itens']?.naoIdentificado;
  const gb = dados.flags?.['t20-hayd-itens']?.naoIdentificado;
  if (ga || gb) return !!ga && !!gb && ga.nome === gb.nome;
  return true;
}

/* ─────────────────────────────────────────────
   Operações no mercador (rodam no mestre)
───────────────────────────────────────────── */

/** Dinheiro do mercador depois de somar/subtrair `deltaCobre`, sem reorganizar o resto. */
function moedasComDelta(ator, deltaCobre) {
  const d = ator.system?.dinheiro ?? {};
  let tl = Number(d.tl) || 0, to = Number(d.to) || 0, tp = Number(d.tp) || 0, tc = Number(d.tc) || 0;
  if (deltaCobre >= 0) {
    // Recebe em espécie: ouro do que fecha centena, o resto em prata e cobre.
    to += Math.floor(deltaCobre / 100);
    const resto = deltaCobre % 100;
    tp += Math.floor(resto / 10);
    tc += resto % 10;
    return { tl, to, tp, tc };
  }
  // Paga: o ouro, a prata e o cobre caem e são redistribuídos no mínimo de
  // peças. A platina só é trocada se o resto não bastar.
  const semTl = to * 100 + tp * 10 + tc;
  let total = semTl + deltaCobre;
  if (total < 0) {
    total = Math.max(0, tl * 1000 + total);
    tl = Math.floor(total / 1000);
    total %= 1000;
  }
  return { tl, to: Math.floor(total / 100), tp: Math.floor((total % 100) / 10), tc: total % 10 };
}

/**
 * Troca de moedas de verdade entre duas bolsas: quem paga entrega moedas
 * que tem, quem recebe devolve o troco com moedas que tem. `valorCobre` > 0
 * é o que o pagador deve. Devolve o saldo por moeda que vai do pagador para
 * o recebedor ({ to, tp, tc }; negativo = troco que volta), escolhendo a
 * combinação com menos moedas trocando de mão, ou null se não houver troco
 * exato com as moedas das duas bolsas. A platina não entra.
 */
export function trocaDeMoedas(pagador, recebedor, valorCobre) {
  const n = (b, k) => Math.max(0, Math.floor(Number(b?.[k]) || 0));
  const P = { to: n(pagador, 'to'), tp: n(pagador, 'tp'), tc: n(pagador, 'tc') };
  const R = { to: n(recebedor, 'to'), tp: n(recebedor, 'tp'), tc: n(recebedor, 'tc') };
  const A = Math.round(valorCobre);
  if (!(A > 0) || P.to * 100 + P.tp * 10 + P.tc < A) return null;
  let melhor = null;
  for (let dTo = -R.to; dTo <= P.to; dTo++) {
    const A1 = A - dTo * 100;
    // Prata: o cobre que sobra (A1 - 10·prata) tem de caber nas duas bolsas.
    const lo = Math.max(-R.tp, Math.ceil((A1 - P.tc) / 10));
    const hi = Math.min(P.tp, Math.floor((A1 + R.tc) / 10));
    if (lo > hi) continue;
    const prende = v => Math.min(hi, Math.max(lo, v));
    for (const dTp of new Set([lo, hi, prende(Math.floor(A1 / 10)), prende(Math.ceil(A1 / 10)), prende(0)])) {
      const dTc = A1 - dTp * 10;
      const custo = Math.abs(dTo) + Math.abs(dTp) + Math.abs(dTc);
      if (!melhor || custo < melhor.custo) melhor = { to: dTo, tp: dTp, tc: dTc, custo };
    }
  }
  return melhor ? { to: melhor.to, tp: melhor.tp, tc: melhor.tc } : null;
}

/** Grava as moedas de moedasComDelta no ator. */
function gravarMoedas(ator, m) {
  return ator.update({
    'system.dinheiro.tl': m.tl, 'system.dinheiro.to': m.to, 'system.dinheiro.tp': m.tp, 'system.dinheiro.tc': m.tc,
  }, { t20lojaInterno: true });
}

const OPERACOES = {
  /**
   * O personagem compra: tira `linhas` do estoque e o mercador recebe `cobre`.
   * Tudo ou nada: se faltar uma peça, nada muda.
   */
  async vender({ mercadorId, linhas = [], cobre = 0 }) {
    const ator = game.actors.get(mercadorId);
    const cfg = configMercador(ator);
    if (!cfg) return { ok: false, erro: 'Este mercador não está mais aberto.' };

    const updates = [], apagar = [];
    for (const { itemId, qty } of linhas) {
      const item = ator.items.get(itemId);
      if (!item) return { ok: false, erro: 'Um dos itens já não está no estoque do mercador.' };
      if (itemIlimitado(item)) continue;
      const tem = qtdEmEstoque(item);
      if (!Number.isInteger(qty) || qty < 1) return { ok: false, erro: 'Quantidade inválida.' };
      if (tem < qty) {
        return { ok: false, erro: `${ator.name} só tem ${tem} × ${item.name}.` };
      }
      // Peça com reposição fica na prateleira, esgotada, até o mestre repor.
      if (tem === qty && !reposicaoDe(item)) apagar.push(item.id);
      else updates.push({ _id: item.id, 'system.qtd': tem - qty });
    }
    if (updates.length) await ator.updateEmbeddedDocuments('Item', updates);
    if (apagar.length) await ator.deleteEmbeddedDocuments('Item', apagar);
    if (cobre > 0 && !cfg.caixaIlimitado) {
      const m = moedasComDelta(ator, cobre);
      await gravarMoedas(ator, m);
    }
    return { ok: true };
  },

  /**
   * Negócio da janela de troca, inteiro e tudo ou nada, aqui no mestre: o
   * vendedor entrega `linhas` e recebe `itensVenda`; o personagem
   * (`compradorUuid`) perde `vendasPersonagem`, o estoque do grupo perde
   * `vendasGrupo`, o personagem recebe `entregas`, e as moedas dos dois
   * mudam em `saldoCobre` (positivo: o personagem paga; negativo: o
   * vendedor paga), sempre a partir do que cada um tem agora. O cliente só
   * mostra o resultado: se ele desistir de esperar, nada fica pela metade.
   */
  async trocar({
    mercadorId, compradorUuid, linhas = [], itensVenda = [], vendasPersonagem = [], vendasGrupo = [],
    entregas = [], saldoCobre = 0,
  }) {
    const ator = game.actors.get(mercadorId);
    const cfg = configMercador(ator);
    if (!cfg?.ativo) return { ok: false, erro: 'Este vendedor não está mais negociando.' };
    const comprador = compradorUuid ? fromUuidSync(compradorUuid) : null;
    if (!comprador) return { ok: false, erro: 'O personagem desta negociação não foi encontrado.' };
    if (itensVenda.length && !cfg.aceitaVenda) return { ok: false, erro: `${ator.name} não compra itens.` };
    if (saldoCobre < 0 && !cfg.caixaIlimitado && caixaEmCobre(ator) < -saldoCobre) {
      return { ok: false, erro: `${ator.name} não tem dinheiro para pagar a diferença.` };
    }

    // Carteira do personagem lida agora (não a que o cliente viu).
    const dc = comprador.system?.dinheiro ?? {};
    let carteira = { tl: Number(dc.tl) || 0, to: Number(dc.to) || 0, tp: Number(dc.tp) || 0, tc: Number(dc.tc) || 0 };
    if (saldoCobre > 0) {
      if (caixaEmCobre(comprador) < saldoCobre) return { ok: false, erro: `${comprador.name} não tem dinheiro para fechar o negócio.` };
      // Platina (1 TL = 10 TO) só é trocada se ouro, prata e cobre não bastarem.
      const falta = saldoCobre - (carteira.to * 100 + carteira.tp * 10 + carteira.tc);
      if (falta > 0) {
        const n = Math.min(carteira.tl, Math.ceil(falta / 1000));
        carteira = { ...carteira, tl: carteira.tl - n, to: carteira.to + n * 10 };
      }
    }

    // O que o personagem vende tem de estar com ele, na quantidade.
    const updPersonagem = [], apagarPersonagem = [];
    for (const { itemId, qty } of vendasPersonagem) {
      const item = comprador.items.get(itemId);
      if (!Number.isInteger(qty) || qty < 1) return { ok: false, erro: 'Quantidade inválida.' };
      const tem = Math.max(1, Math.floor(Number(item?.system?.qtd) || 1));
      if (!item || tem < qty) return { ok: false, erro: `${comprador.name} não tem mais ${item?.name ?? 'um dos itens'} para vender.` };
      if (qty >= tem) apagarPersonagem.push(item.id);
      else updPersonagem.push({ _id: item.id, 'system.qtd': tem - qty });
    }

    // Confere tudo antes de mexer em qualquer coisa.
    const updates = [], apagar = [];
    for (const { itemId, qty } of linhas) {
      const item = ator.items.get(itemId);
      if (!item) return { ok: false, erro: 'Um dos itens já não está com o vendedor.' };
      if (!Number.isInteger(qty) || qty < 1) return { ok: false, erro: 'Quantidade inválida.' };
      if (itemIlimitado(item)) continue;
      const tem = qtdEmEstoque(item);
      if (tem < qty) return { ok: false, erro: `${ator.name} só tem ${tem} × ${item.name}.` };
      if (tem === qty && !reposicaoDe(item)) apagar.push(item.id);
      else updates.push({ _id: item.id, 'system.qtd': tem - qty });
    }

    // Do estoque do grupo: sai primeiro (se alguém já pegou, nada muda).
    const tirados = [];
    for (const g of vendasGrupo) {
      const t = await tirarDoGrupo(g.folderId, g.entryId, g.qty);
      if (!t?.ok) {
        for (const x of tirados) await devolverAoGrupo(x.folderId, x.dados, x.qty);
        return { ok: false, erro: motivoDoGrupo(t?.reason) };
      }
      tirados.push({ folderId: g.folderId, dados: t.item, qty: g.qty });
    }

    if (updates.length) await ator.updateEmbeddedDocuments('Item', updates);
    if (apagar.length) await ator.deleteEmbeddedDocuments('Item', apagar);

    // O que o personagem vendeu vai para a prateleira, sem reposição.
    const criar = [];
    for (const dados of itensVenda) {
      const qty = Number(dados?.system?.qtd) || 1;
      // Peça com reposição tem quantidade fixa: o "Repor estoque" apagaria o
      // que veio do personagem. Ele fica numa pilha à parte, sem reposição.
      const igual = ator.items.find(i => mesmaPeca(i, dados) && !reposicaoDe(i));
      if (igual) {
        if (!itemIlimitado(igual)) await igual.update({ 'system.qtd': qtdEmEstoque(igual) + qty });
        continue;
      }
      const novo = foundry.utils.deepClone(dados);
      delete novo._id;
      if (novo.system && 'equipado' in novo.system && typeof novo.system.equipado !== 'object') novo.system.equipado = false;
      if (novo.flags?.[MODULE_ID]) {
        delete novo.flags[MODULE_ID].reposicao;
        delete novo.flags[MODULE_ID].ilimitado;
        delete novo.flags[MODULE_ID].precoProprio;
      }
      criar.push(novo);
    }
    if (criar.length) await ator.createEmbeddedDocuments('Item', criar);

    // As moedas trocam de mão de verdade: cada lado paga com o que tem e
    // recebe o troco que o outro tem. Caixa sem fim tem de tudo. Sem troco
    // exato possível (ou sem a carteira), o valor é ajustado como antes.
    let moedas = null;
    if (saldoCobre !== 0) {
      const d = ator.system?.dinheiro ?? {};
      const caixa = cfg.caixaIlimitado
        ? { to: Math.ceil(Math.abs(saldoCobre) / 100) + 10, tp: Math.ceil(Math.abs(saldoCobre) / 10) + 10, tc: Math.abs(saldoCobre) + 10 }
        : { to: d.to, tp: d.tp, tc: d.tc };
      const troca = saldoCobre > 0 ? trocaDeMoedas(carteira, caixa, saldoCobre) : trocaDeMoedas(caixa, carteira, -saldoCobre);
      if (troca) {
        // Do ponto de vista do personagem: + recebe, − entrega.
        moedas = saldoCobre > 0
          ? { to: -troca.to, tp: -troca.tp, tc: -troca.tc }
          : { to: troca.to, tp: troca.tp, tc: troca.tc };
        if (!cfg.caixaIlimitado) {
          await gravarMoedas(ator, {
            tl: Number(d.tl) || 0,
            to: (Number(d.to) || 0) - moedas.to, tp: (Number(d.tp) || 0) - moedas.tp, tc: (Number(d.tc) || 0) - moedas.tc,
          });
        }
      }
    }
    if (saldoCobre !== 0 && !moedas && !cfg.caixaIlimitado) {
      const m = moedasComDelta(ator, saldoCobre);
      await gravarMoedas(ator, m);
    }

    // Lado do personagem: entrega o que vendeu, recebe o que comprou.
    if (updPersonagem.length) await comprador.updateEmbeddedDocuments('Item', updPersonagem);
    if (apagarPersonagem.length) await comprador.deleteEmbeddedDocuments('Item', apagarPersonagem);
    for (const x of entregas) await entregarItem(comprador, x.dados, x.origem, x.qty, x.base);

    // Moedas do personagem, sobre a carteira lida aqui.
    const vazio = x => !x.to && !x.tp && !x.tc;
    let novo = null, pago = null, troco = null, recebido = null;
    if (moedas) {
      // Troca de verdade: + o que recebeu, − o que entregou, por moeda.
      novo = { tl: carteira.tl, to: carteira.to + moedas.to, tp: carteira.tp + moedas.tp, tc: carteira.tc + moedas.tc };
      const so = sinal => ({ to: Math.max(0, sinal * moedas.to), tp: Math.max(0, sinal * moedas.tp), tc: Math.max(0, sinal * moedas.tc) });
      if (saldoCobre > 0) {
        pago = so(-1);
        troco = vazio(so(1)) ? null : so(1);
      } else {
        recebido = moedas;
      }
    } else if (saldoCobre > 0) {
      ({ pago, troco, ...novo } = debitarCarteira(carteira, saldoCobre));
    } else if (saldoCobre < 0) {
      novo = creditarCarteira(carteira, -saldoCobre);
      recebido = { to: novo.to - carteira.to, tp: novo.tp - carteira.tp, tc: novo.tc - carteira.tc };
    }
    if (novo) {
      await comprador.update({
        'system.dinheiro.tl': novo.tl, 'system.dinheiro.to': novo.to, 'system.dinheiro.tp': novo.tp, 'system.dinheiro.tc': novo.tc,
      }, { t20lojaInterno: true });
    }
    return { ok: true, moedas, novo: novo ?? carteira, pago, troco, recebido };
  },

  /** O personagem vende: o mercador paga `cobre` e guarda `itemData` no estoque. */
  async comprar({ mercadorId, itemData, cobre = 0 }) {
    const ator = game.actors.get(mercadorId);
    const cfg = configMercador(ator);
    if (!cfg) return { ok: false, erro: 'Este mercador não está mais aberto.' };
    if (!cfg.aceitaVenda) return { ok: false, erro: `${ator.name} não compra itens.` };
    if (!cfg.caixaIlimitado && caixaEmCobre(ator) < cobre) {
      return { ok: false, erro: `${ator.name} não tem dinheiro para pagar por isso.` };
    }

    const qty = Number(itemData?.system?.qtd) || 1;
    // Peça com reposição tem quantidade fixa: o que vem do personagem fica numa pilha à parte.
    const igual = ator.items.find(i => mesmaPeca(i, itemData) && !reposicaoDe(i));
    if (igual) {
      if (!itemIlimitado(igual)) await igual.update({ 'system.qtd': (Number(igual.system.qtd) || 0) + qty });
    } else if (itemData) {
      const dados = foundry.utils.deepClone(itemData);
      delete dados._id;
      // Equipado na ficha do personagem não faz sentido na prateleira.
      if (dados.system && 'equipado' in dados.system && typeof dados.system.equipado !== 'object') dados.system.equipado = false;
      await ator.createEmbeddedDocuments('Item', [dados]);
    }
    if (cobre > 0 && !cfg.caixaIlimitado) {
      const m = moedasComDelta(ator, -cobre);
      await gravarMoedas(ator, m);
    }
    return { ok: true };
  },
};

/* Fila: duas compras simultâneas do mesmo item não podem ler o mesmo estoque. */
let fila = Promise.resolve();
/** Pedidos que o cliente desistiu de esperar: se ainda não começaram, não rodam. */
const cancelados = new Set();
/** Negociações (sessões da troca) com um "trocar" na fila ou rodando. */
const sessoesEmCurso = new Set();
/** Cestas já fechadas ("sessão:versão"): o mesmo negócio não fecha duas vezes. */
const negociosFeitos = new Set();

function executar(op, dados, pedidoId = null) {
  const fn = OPERACOES[op];
  if (!fn) return Promise.resolve({ ok: false, erro: `Operação desconhecida: ${op}` });
  // Troca: uma por negociação. O Mestre e o jogador clicando Fechar juntos
  // (ou um clique repetido) não executam o mesmo negócio duas vezes.
  const sessao = op === 'trocar' ? dados?.sessao : null;
  const chave = sessao && dados?.versao ? `${sessao}:${dados.versao}` : null;
  if (sessao) {
    if (sessoesEmCurso.has(sessao)) return Promise.resolve({ ok: false, erro: 'Este negócio já está sendo fechado.' });
    if (chave && negociosFeitos.has(chave)) return Promise.resolve({ ok: false, erro: 'Este negócio já foi fechado.', repetido: true });
    sessoesEmCurso.add(sessao);
  }
  const proxima = fila.then(async () => {
    if (pedidoId && cancelados.delete(pedidoId)) return { ok: false, erro: 'O pedido foi cancelado antes de o mestre o executar.', cancelado: true };
    const r = await fn(dados);
    if (r?.ok && chave) negociosFeitos.add(chave);
    return r;
  }).catch(err => {
    console.error(`${MODULE_ID} | Falha na operação de mercador "${op}"`, err);
    return { ok: false, erro: 'O mestre não conseguiu concluir o negócio (veja o console).' };
  }).finally(() => { if (sessao) sessoesEmCurso.delete(sessao); });
  fila = proxima.then(() => {}, () => {});
  return proxima;
}

// Função, não constante: main.js ainda não terminou de carregar quando este arquivo é avaliado.
const canal = () => `module.${MODULE_ID}`;
const pendentes = new Map();

/** Liga o socket. Chamado no ready. */
export function registrarSocketMercador() {
  game.socket.on(canal(), async msg => {
    if (msg?.tipo === 'resposta') {
      if (msg.para !== game.user.id) return;
      pendentes.get(msg.id)?.(msg.resultado);
      return;
    }
    // Só um mestre responde: o "ativo" que o próprio Foundry elege.
    if (game.users.activeGM?.id !== game.user.id) return;
    if (msg?.tipo === 'cancelar') {
      cancelados.add(msg.id);
      setTimeout(() => cancelados.delete(msg.id), 10 * 60 * 1000);
      return;
    }
    if (msg?.tipo !== 'pedido') return;
    const resultado = await executar(msg.op, msg.dados, msg.id);
    game.socket.emit(canal(), { tipo: 'resposta', id: msg.id, para: msg.de, resultado });
  });
}

/**
 * Pede uma operação no mercador. Quem pode editar o ator (o mestre) executa
 * direto; os outros pedem ao mestre ativo e esperam a resposta.
 *
 * Sem resposta em 30 s, o pedido é cancelado no mestre (se ainda não
 * começou, não roda) e a promessa resolve com `atrasado: true`. Com
 * `aoAtrasar`, a resposta que chegar depois (concluído, cancelado ou
 * recusado) ainda é entregue a ela, para o cliente ficar coerente com o
 * que o mestre fez de fato.
 * @returns {Promise<{ok:boolean, erro?:string, atrasado?:boolean}>}
 */
export function pedirAoMercador(op, dados, { aoAtrasar = null } = {}) {
  const gm = game.users.activeGM;
  // Uma fila só, no mestre ativo: duas compras ao mesmo tempo (de jogadores,
  // ou de dois mestres) nunca leem o mesmo estoque.
  if (gm?.isSelf) return executar(op, dados);
  if (!gm) {
    const ator = game.actors.get(dados.mercadorId);
    if (ator?.isOwner) return executar(op, dados);
    return Promise.resolve({ ok: false, erro: 'Nenhum mestre conectado: o mercador só negocia com o mestre na mesa.' });
  }
  return new Promise(resolve => {
    const id = foundry.utils.randomID();
    const limite = setTimeout(() => {
      game.socket.emit(canal(), { tipo: 'cancelar', id, de: game.user.id });
      if (aoAtrasar) {
        // A resposta ainda pode vir (o mestre já estava executando).
        pendentes.set(id, resultado => {
          pendentes.delete(id);
          clearTimeout(esquecer);
          aoAtrasar(resultado ?? { ok: false, erro: 'Resposta vazia do mestre.' });
        });
        const esquecer = setTimeout(() => pendentes.delete(id), 10 * 60 * 1000);
        resolve({ ok: false, atrasado: true, erro: 'O mestre ainda não respondeu. O negócio foi cancelado; se ele já estava sendo fechado, o resultado aparece aqui quando o mestre responder.' });
        return;
      }
      pendentes.delete(id);
      resolve({ ok: false, atrasado: true, erro: 'O mestre não respondeu a tempo. Tente de novo.' });
    }, 30000);
    pendentes.set(id, resultado => {
      clearTimeout(limite);
      pendentes.delete(id);
      resolve(resultado ?? { ok: false, erro: 'Resposta vazia do mestre.' });
    });
    game.socket.emit(canal(), { tipo: 'pedido', id, de: game.user.id, op, dados });
  });
}

/* ─────────────────────────────────────────────
   Geração de estoque (Livro Básico, p. 271)
───────────────────────────────────────────── */

async function rolar(formula) {
  const r = await new Roll(formula).evaluate();
  return { total: Math.max(0, Math.floor(r.total)), texto: `${formula} = ${r.total}`, roll: r };
}

function sortear(lista, n) {
  const copia = [...lista];
  for (let i = copia.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copia[i], copia[j]] = [copia[j], copia[i]];
  }
  return copia.slice(0, n);
}

/**
 * Rola estoque e caixa conforme a comunidade e grava no ator.
 * @param {Actor} ator
 * @param {object[]} catalogoGeral  itens da loja (formatItem de shop-app)
 * @param {{substituir:boolean, comunidade:string, sortimento?:number, rolarCaixa:boolean}} opcoes
 * @returns {Promise<{adicionados:number, linhas:string[], caixa:string|null}>}
 */
export async function gerarEstoque(ator, catalogoGeral, { substituir = true, comunidade, sortimento, rolarCaixa = true } = {}) {
  const def = COMUNIDADES[comunidade];
  if (!def) throw new Error(`Comunidade desconhecida: ${comunidade}`);
  const regra = def.gerar;
  const fisicos = catalogoGeral.filter(i => !i.isSpell && i.preco > 0);
  const resumo = [];
  const escolhidos = []; // { shopItem, qtd, rotulo }

  // Comuns com quantidade limitada (aldeia): parte do catálogo até o teto.
  if (regra.comuns) {
    const elegiveis = fisicos.filter(i => i.preco <= regra.precoMax);
    const pct = Math.min(100, Math.max(1, Number(sortimento ?? regra.sortimento) || regra.sortimento));
    const n = Math.max(1, Math.round(elegiveis.length * pct / 100));
    for (const shopItem of sortear(elegiveis, n)) {
      const { total } = await rolar(regra.comuns);
      if (total > 0) escolhidos.push({ shopItem, qtd: total });
    }
    resumo.push(`${escolhidos.length} itens de até T$ ${regra.precoMax}, ${regra.comuns} de cada`);
  }

  // Raros (vila): cada um existe em 2d6 exemplares... ou não existe.
  if (regra.raros) {
    const raros = fisicos.filter(i => i.preco <= regra.precoMax && ehRaro(i.filterTags));
    let presentes = 0;
    for (const shopItem of raros) {
      if (Math.random() * 100 >= regra.chanceRaro) continue;
      const { total } = await rolar(regra.raros);
      if (total > 0) { escolhidos.push({ shopItem, qtd: total }); presentes++; }
    }
    resumo.push(`${presentes} de ${raros.length} itens raros, ${regra.raros} de cada`);
  }

  // Valiosos (cidade, metrópole): poucas peças únicas acima do teto.
  if (regra.valiosos) {
    const caros = fisicos.filter(i => i.preco > regra.valiosos.acimaDe);
    const { total, texto } = await rolar(regra.valiosos.quantos);
    const pegos = sortear(caros, total);
    for (const shopItem of pegos) escolhidos.push({ shopItem, qtd: 1 });
    resumo.push(`${pegos.length} peça(s) acima de T$ ${regra.valiosos.acimaDe.toLocaleString('pt-BR')} (${texto})`);
  }

  // Monta os dados dos itens a partir das fontes originais.
  const docs = await Promise.all(escolhidos.map(e => fromUuid(e.shopItem.uuid).catch(() => null)));
  const novos = [];
  docs.forEach((doc, i) => {
    if (!doc) return;
    const dados = doc.toObject();
    delete dados._id;
    dados.system.qtd = escolhidos[i].qtd;
    foundry.utils.setProperty(dados, `flags.${MODULE_ID}.sourceUuid`, doc.uuid);
    novos.push(dados);
  });

  if (substituir) {
    const velhos = ator.items.filter(i => TIPOS_ESTOQUE.has(i.type)).map(i => i.id);
    if (velhos.length) await ator.deleteEmbeddedDocuments('Item', velhos);
  }
  if (novos.length) await ator.createEmbeddedDocuments('Item', novos);

  let caixa = null;
  if (rolarCaixa) {
    if (def.caixa.ilimitado) {
      caixa = 'ilimitado';
    } else {
      const { total, texto } = await rolar(def.caixa.formula);
      // O caixa vem em T$; guardamos em ouro + prata para não virar uma pilha de prata.
      await ator.update({
        'system.dinheiro.to': Math.floor(total / 10),
        'system.dinheiro.tp': total % 10,
        'system.dinheiro.tc': 0,
        'system.dinheiro.tl': 0,
      }, { t20lojaInterno: true });
      caixa = `T$ ${total.toLocaleString('pt-BR')} (${texto})`;
    }
  }

  return { adicionados: novos.length, linhas: resumo, caixa };
}

/* ─────────────────────────────────────────────
   Reposição do vendedor
───────────────────────────────────────────── */

/**
 * Devolve cada peça do vendedor à quantidade de reposição dela (rolando as
 * fórmulas) e, se pedido, tira as peças sem reposição e repõe o caixa.
 * @returns {Promise<{repostos:number, tirados:number, caixa:string|null, linhas:string[]}>}
 */
export async function reporEstoque(ator, { tirarSemReposicao = false, reporCaixa = true } = {}) {
  const updates = [], apagar = [], linhas = [];
  for (const item of ator.items.filter(i => TIPOS_ESTOQUE.has(i.type))) {
    if (itemIlimitado(item)) continue;
    const r = reposicaoDe(item);
    if (!r) {
      if (tirarSemReposicao) apagar.push(item.id);
      continue;
    }
    if (!reposicaoValida(r)) continue;
    let qtd;
    if (/^\d+$/.test(r)) qtd = Number(r);
    else {
      const { total } = await rolar(r);
      qtd = total;
      linhas.push(`${item.name}: ${r} = ${total}`);
    }
    updates.push({ _id: item.id, 'system.qtd': qtd });
  }
  if (updates.length) await ator.updateEmbeddedDocuments('Item', updates);
  if (apagar.length) await ator.deleteEmbeddedDocuments('Item', apagar);

  let caixa = null;
  const cfg = configMercador(ator);
  const formula = String(cfg?.caixaReposicao ?? '').trim();
  if (reporCaixa && formula && !cfg.caixaIlimitado && reposicaoValida(formula)) {
    const { total, texto } = /^\d+$/.test(formula) ? { total: Number(formula), texto: null } : await rolar(formula);
    await ator.update({
      'system.dinheiro.to': Math.floor(total / 10),
      'system.dinheiro.tp': total % 10,
      'system.dinheiro.tc': 0,
      'system.dinheiro.tl': 0,
    }, { t20lojaInterno: true });
    caixa = `T$ ${total.toLocaleString('pt-BR')}${texto ? ` (${texto})` : ''}`;
  }
  return { repostos: updates.length, tirados: apagar.length, caixa, linhas };
}
