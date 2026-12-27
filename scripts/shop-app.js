/**
 * ShopApplication — Janela principal da loja Tormenta20.
 *
 * Carrega itens de:
 *   • Itens do mundo (se habilitado)
 *   • Compêndios do sistema (se habilitado)
 *   • Compêndios configurados pelo usuário
 *   • Itens individuais por UUID
 *
 * Moedas: TC (cobre) = 0,1 TP | TP (prata, base) | TO (ouro) = 10 TP
 * Internamente tudo é convertido para cobre inteiro para evitar float.
 *   1 TC = 1 cobre | 1 TP = 10 cobre | 1 TO = 100 cobre
 */

import { MODULE_ID, aplicarTemaLoja, botoesCabecalhoComTema, pisoDaJanela, observarLargura, lampiaoLigado } from './main.js';
import { AprimorarApplication } from './aprimorar-app.js';
import { ConstrucaoApplication } from './construcao-app.js';
import { agitarLamparina } from './lamparina.mjs';
import { ehV14 } from './versao.mjs';
import { grupoDoAtor, itensDoGrupo, chaveDoItem, tirarDoGrupo, devolverAoGrupo, motivoDoGrupo, PREFIXO_GRUPO } from './estoque-grupo.mjs';
import {
  configMercador, lojaAberta, itensDoEstoque, itemIlimitado, noCatalogo, pedirAoMercador, caixaEmCobre,
  mercadoresDisponiveis, qtdEmEstoque, precoDaPeca, origemDaPeca, ehVendedor,
} from './mercador.mjs';

/* ── Mapa de tipos para labels legíveis ─────── */
const TYPE_LABELS = {
  weapon     : 'Arma',
  armor      : 'Armadura',
  equipment  : 'Equipamento',
  consumable : 'Consumível',
  consumivel : 'Consumível',
  tool       : 'Ferramenta',
  loot       : 'Espólio',
  backpack   : 'Bolsa / Contêiner',
  spell      : 'Magia',
  feat       : 'Habilidade',
  class      : 'Classe',
  subclass   : 'Subclasse',
  race       : 'Raça',
  background : 'Origem',
  arma       : 'Arma',
  armadura   : 'Armadura',
  item       : 'Item',
  poder      : 'Poder',
  magia      : 'Magia',
  tormenta20weapon : 'Arma',
  tesouro    : 'Tesouro',
  equipamento: 'Equipamento',
};

const WEAPON_PROPERTIES = ['propriedades.ada', 'propriedades.agi', 'propriedades.alo', 'propriedades.des', 'propriedades.dupla', 'propriedades.ver', 'propriedades.hib'];
const WEAPON_PURPOSES = ['corpo-a-corpo', 'corpo-a-corpo-arremesso', 'disparo', 'arremesso'];
const WEAPON_GRIPS = ['leve', 'uma', 'duas'];
const WEAPON_PROFICIENCY = ['marcial', 'simples', 'exotica', 'fogo'];

const EQUIPMENT_TYPES = ['escudo', 'leve', 'pesada', 'acessorio', 'ferramenta', 'esoterico'];
const EQUIPMENT_USAGE = ['equipado2.hand', 'equipado2.body', 'equipado2.both'];

const CONSUMABLE_TYPES = ['ammo', 'scroll', 'alchemy', 'potion', 'material', 'food'];

const SPELL_SCHOOLS = ['abj', 'adv', 'con', 'enc', 'evo', 'ilu', 'nec', 'tra'];
const SPELL_TYPE_CODES = ['arc', 'div', 'uni', 'eng', 'sim'];
const SPELL_CIRCLES = [1, 2, 3, 4, 5];

/* Magias (item.type "magia" — "spell" é mantido por compatibilidade com
 * eventuais compêndios de outros sistemas/traduções). Pergaminhos e poções
 * seguem a mesma fórmula que o próprio Tormenta20 usa para criá-los a
 * partir de uma magia: T$ 30 × (custo em PM)², com o custo em PM nunca
 * menor que 1 (cobre truques de 0 PM). */
const SPELL_TYPES = ['magia', 'spell'];

function isSpellType(type) {
  return SPELL_TYPES.includes(type);
}

function typeLabel(type) {
  return TYPE_LABELS[type] ?? type ?? 'Item';
}

/**
 * Família de cada tipo de item, usada SÓ para a cor da etiqueta "Tipo"
 * na vitrine (ver .type-badge[data-tipo] em styles/tenda.css). Agrupa os
 * sinônimos do sistema — weapon/arma, consumable/consumivel,
 * spell/magia — para não existir uma cor por grafia. Tipo desconhecido
 * cai em 'outro', que tem cor neutra: nenhum item fica sem etiqueta.
 */
const TYPE_FAMILIES = {
  weapon: 'arma', arma: 'arma', tormenta20weapon: 'arma',
  armor: 'protecao', armadura: 'protecao',
  equipment: 'equipamento', tool: 'equipamento', backpack: 'equipamento',
  consumable: 'consumivel', consumivel: 'consumivel',
  loot: 'tesouro', tesouro: 'tesouro',
  spell: 'magia', magia: 'magia',
  feat: 'poder', poder: 'poder',
};

function typeKey(type) {
  return TYPE_FAMILIES[type] ?? 'outro';
}

/** Preço (em TP) de um pergaminho/poção-base para `custoPM` PM investidos. */
export function spellConsumablePrice(custoPM) {
  return 30 * Math.max(1, Number(custoPM) || 0) ** 2;
}

/**
 * Descreve, em HTML, quais aprimoramentos estruturados foram marcados no
 * diálogo de conjuração (com quantas aplicações cada, para os que podem
 * ser aplicados mais de uma vez) e o ajuste manual de custo em PM, se
 * houver. Usado para deixar isso registrado na descrição da poção.
 */
/** v14: o que um efeito de uso faz — a descrição (sem HTML) ou, sem ela, o título. */
function textoDoEfeito(effect) {
  const div = document.createElement('div');
  div.innerHTML = effect?.description ?? '';
  const texto = div.textContent.replace(/\s+/g, ' ').trim();
  return texto || effect?.name || '';
}

function describeAprimoramentosHtml(tempItem, configuration) {
  const aprs = configuration?.aprs ?? {};
  const linhas = [];

  // v14 (Tormenta20 1.6): a janela mostra `applicableOnUseEffects` (item,
  // outros itens e ator), o "aumenta" mora em system.abilityUse e o título
  // do efeito é curto (o nome da magia) — o que ele faz está na descrição.
  // v13 (Tormenta20 1.5): `validOnUseEffects`, flag "aumenta" e o próprio
  // título já descreve o aprimoramento.
  const v14 = ehV14();
  const effects = (v14 ? tempItem?.applicableOnUseEffects : tempItem?.validOnUseEffects) ?? [];
  const aumenta = effect => (v14 ? effect.system?.abilityUse?.aumenta : effect.getFlag('tormenta20', 'aumenta'));
  const texto = effect => (v14 ? foundry.utils.escapeHTML(textoDoEfeito(effect)) : effect.name);

  for (const [id, entry] of Object.entries(aprs)) {
    if (!entry) continue;
    const effect = effects.find(ef => ef.id === id);
    if (!effect) continue;
    if (aumenta(effect)) {
      const qty = Number(entry.aplica) || 0;
      if (qty <= 0) continue;
      linhas.push(`${texto(effect)}${qty > 1 ? ` ×${qty}` : ''}`);
    } else if (entry.aplica) {
      linhas.push(texto(effect));
    }
  }

  const ajuste = Number(configuration?.ajustecusto);
  if (Number.isFinite(ajuste) && ajuste !== 0) {
    linhas.push(`Ajuste manual de custo: ${ajuste > 0 ? '+' : ''}${ajuste} PM`);
  }

  if (!linhas.length) return '';
  const itens = linhas.map(l => `<li>${l}</li>`).join('');
  return `<p><strong>Aprimoramentos aplicados (comprados na loja):</strong></p><ul>${itens}</ul><hr>`;
}

/**
 * Monta os dados de um item consumível (pergaminho/poção) a partir do
 * documento da magia de origem — mesma nomenclatura e ícone que o próprio
 * Tormenta20 usa ao "Fabricar poção"/"Criar pergaminho": magias de área
 * viram "Granada de X", magias de alvo em objeto viram "Óleo de X", as
 * demais viram "Poção de X"; pergaminhos são sempre "Pergaminho de X".
 *
 * `contentDoc`, quando informado, é o item (temporário, já processado
 * pelo diálogo de conjuração) de onde vêm as rolagens — os aprimoramentos
 * escolhidos já ficam GRAVADOS no item criado (dano maior, etc.).
 * `resolvedEffects`, quando informado, é `configuration.effects` do MESMO
 * diálogo: os efeitos passivos/temporários que a magia normalmente aplica
 * ao ser conjurada (ex.: uma condição, um bônus), já reconstruídos com as
 * mudanças dos aprimoramentos marcados — exatamente o que o próprio botão
 * "Fabricar Poção" do sistema copia para a poção (`options.effects.map(e
 * => e[0])`). Sem isso, a poção perderia os efeitos que a magia deveria
 * causar ao ser usada. `sourceDoc` continua sendo a magia original, usada
 * para nome/UUID.
 */
export function buildSpellConsumableData(sourceDoc, {
  forma, pm, qty, contentDoc = null, resolvedEffects = null, aprimoramentosHtml = '', configSignature = '',
}) {
  const doc = contentDoc ?? sourceDoc;
  const isPergaminho = forma === 'pergaminho';
  let subtipo = 'Pergaminho';
  let icon = 'pergaminho';
  if (!isPergaminho) {
    if (doc.system?.area) {
      subtipo = 'Granada';
      icon = 'pocao-granada';
    } else if (/objeto/i.test(doc.system?.alvo ?? '')) {
      subtipo = 'Óleo';
      icon = 'pocao-oleo';
    } else {
      subtipo = 'Poção';
      icon = 'pocao';
    }
  }

  const unitPreco = spellConsumablePrice(pm);
  const itemData = doc.toObject();
  delete itemData._id;
  delete itemData.stats;
  // `toObject()` devolve os dados de ORIGEM: as rolagens voltariam sem os
  // aprimoramentos (o dano original). O sistema resolve isso no "Fabricar
  // Poção" copiando as rolagens já preparadas (`rolls.map(m => m.toObject(false))`);
  // fazemos o mesmo, junto com os campos que os aprimoramentos alteram.
  if (contentDoc) {
    itemData.system.rolls = (contentDoc.system.rolls ?? []).map(r => (r.toObject ? r.toObject(false) : r));
    for (const campo of ['area', 'alvo', 'alcance', 'duracao', 'criticoM', 'criticoX', 'resistencia']) {
      const valor = contentDoc.system?.[campo];
      if (valor !== undefined) itemData.system[campo] = foundry.utils.deepClone(valor);
    }
  }
  itemData.type = 'consumivel';
  itemData.name = `${subtipo} de ${sourceDoc.name}`;
  itemData.img = `systems/tormenta20/icons/itens/itens-magicos/${icon}.webp`;
  itemData.system.qtd = qty;
  itemData.system.espacos = 0.5;
  itemData.system.preco = unitPreco;
  itemData.system.ativacao.custo = 0;
  itemData.system.tipo = isPergaminho ? 'scroll' : 'potion';
  // Os efeitos crus do item (as escolhas de aprimoramento em si) não fazem
  // sentido num consumível pronto — trocamos pelos efeitos JÁ RESOLVIDOS
  // (passivos/temporários da magia, com os aprimoramentos aplicados), do
  // mesmo jeito que o "Fabricar Poção" nativo do sistema faz.
  if (resolvedEffects) itemData.effects = resolvedEffects.map(efs => efs[0]);
  if (aprimoramentosHtml) {
    itemData.system.description ??= {};
    itemData.system.description.value = `${aprimoramentosHtml}${itemData.system.description.value ?? ''}`;
  }

  const dedupeKey = `${sourceDoc.uuid}::${itemData.system.tipo}::${configSignature || pm}`;
  return { itemData, unitPreco, dedupeKey, subtipo };
}

function isConsumableType(type, system = {}) {
  const label = (typeLabel(type) || '').toLowerCase();
  if (label === 'consumível') return true;
  const systemType = normalizeText(system.tipo?.value ?? system.tipo);
  return CONSUMABLE_TYPES.some(code => systemType.includes(code));
}

function normalizeCodes(value) {
  if (!value) return [];
  if (Array.isArray(value)) {
    return value.flatMap(normalizeCodes);
  }
  if (typeof value === 'object') {
    return normalizeCodes(value.value ?? value.id ?? value.key ?? value.codigo ?? value.slug ?? '');
  }
  if (typeof value !== 'string') return [];
  return value
    .split(/[,;|]/)
    .flatMap(part => part.trim().toLowerCase().split(/\s+/))
    .map(part => part.replace(/[^a-z0-9-]/g, ''))
    .filter(Boolean);
}

/* Collator compartilhado: localeCompare avulso reinicializa a máquina de
 * locale a cada comparação (~5-10x mais lento num sort de milhares). */
const COLLATOR = new Intl.Collator();

function normalizeText(value) {
  if (!value) return '';
  if (typeof value === 'string') {
    return value
      .normalize('NFD')
      .replace(/\p{Diacritic}/gu, '')
      .toLowerCase();
  }
  if (typeof value === 'object') return normalizeText(value.value ?? value.label ?? value.name ?? '');
  return String(value)
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase();
}

function getMainCategoryTag(itemType) {
  if (isSpellType(itemType)) return 'cat:magia';
  const label = (typeLabel(itemType) || '').toLowerCase();
  if (label === 'arma') return 'cat:arma';
  if (label === 'consumível') return 'cat:consumivel';
  if (label === 'espólio' || itemType === 'loot' || itemType === 'tesouro') return 'cat:tesouro';
  if (['equipamento', 'armadura', 'ferramenta', 'bolsa / contêiner'].includes(label)) {
    return 'cat:equipamento';
  }
  return null;
}

function mapWeaponPurpose(value) {
  const text = normalizeText(value);
  if (!text) return null;
  if (text.includes('corpo') && text.includes('arremesso')) return 'corpo-a-corpo-arremesso';
  if (text.includes('corpo')) return 'corpo-a-corpo';
  if (text.includes('disparo')) return 'disparo';
  if (text.includes('arremesso')) return 'arremesso';
  return WEAPON_PURPOSES.find(code => text.includes(code)) ?? null;
}

function mapEquipmentType(value) {
  const text = normalizeText(value);
  if (!text) return null;
  if (text.includes('escudo')) return 'escudo';
  if (text.includes('leve')) return 'leve';
  if (text.includes('pesada')) return 'pesada';
  if (text.includes('acess')) return 'acessorio';
  if (text.includes('ferrament')) return 'ferramenta';
  if (text.includes('esot')) return 'esoterico';
  return EQUIPMENT_TYPES.find(code => text.includes(code)) ?? null;
}

function buildFilterTags(doc) {
  const tags = new Set();
  const system = doc.system ?? {};
  const mainTag = getMainCategoryTag(doc.type);
  if (mainTag) tags.add(mainTag);

  if (mainTag === 'cat:arma') {
    const propsRaw = system.propriedades?.value ?? system.propriedades ?? system.properties?.value ?? system.properties ?? [];
    const propCodes = normalizeCodes(propsRaw).filter(code => WEAPON_PROPERTIES.includes(code));
    propCodes.forEach(code => tags.add(`prop:${code.split('.').pop()}`));

    if (system.propriedades && typeof system.propriedades === 'object') {
      WEAPON_PROPERTIES.forEach(code => {
        const key = code.split('.').pop();
        if (system.propriedades?.[key]) {
          tags.add(`prop:${key}`);
        }
      });
    }

    const purpose = mapWeaponPurpose(system.proposito?.value ?? system.proposito);
    if (purpose) tags.add(`purpose:${purpose}`);

    const gripCodes = normalizeCodes(system.empunhadura?.value ?? system.empunhadura).filter(code => WEAPON_GRIPS.includes(code));
    gripCodes.forEach(code => tags.add(`grip:${code}`));

    const profCodes = normalizeCodes(system.proficiencia?.value ?? system.proficiencia).filter(code => WEAPON_PROFICIENCY.includes(code));
    profCodes.forEach(code => tags.add(`prof:${code}`));
  }

  if (mainTag === 'cat:equipamento') {
    const equipType = mapEquipmentType(system.tipo?.value ?? system.tipo);
    if (equipType) tags.add(`equip:${equipType}`);

    const usageType = normalizeText(system.equipado2?.type ?? system.equipado?.type ?? system.equipado);
    if (['hand', 'body', 'both'].includes(usageType)) {
      tags.add(`usage:${usageType}`);
    } else {
      const usage = normalizeText(system.equipado2?.type ?? system.equipado2 ?? system.equipado?.value ?? system.equipado);
      const usageCode = EQUIPMENT_USAGE.find(code => usage.includes(code));
      if (usageCode) tags.add(`usage:${usageCode.split('.').pop()}`);
    }
  }

  if (mainTag === 'cat:consumivel') {
    const consumableType = normalizeText(system.tipo?.value ?? system.tipo);
    const consumableCode = CONSUMABLE_TYPES.find(code => consumableType.includes(code));
    if (consumableCode) tags.add(`cons:${consumableCode}`);
  }

  if (mainTag === 'cat:magia') {
    const circulo = Number(system.circulo) || 0;
    if (SPELL_CIRCLES.includes(circulo)) tags.add(`circulo:${circulo}`);

    const escola = normalizeCodes(system.escola?.value ?? system.escola)[0];
    if (escola && SPELL_SCHOOLS.includes(escola)) tags.add(`escola:${escola}`);

    const spellType = normalizeCodes(system.tipo?.value ?? system.tipo)[0];
    if (spellType && SPELL_TYPE_CODES.includes(spellType)) tags.add(`stipo:${spellType}`);
  }

  return Array.from(tags);
}

export function getChatRecipients() {
  if (!game.settings.get(MODULE_ID, 'whisperChatMessages')) return null;
  return game.users.filter(user => user.isGM).map(user => user.id);
}

function calculateCartTotals(items, percent = 100) {
  const multiplier = percent / 100;
  const lines = items.map(item => {
    const unit = item.preco;
    const total = unit * item.qty * multiplier;
    return {
      ...item,
      lineTotal: total,
      lineDisplay: precoDisplay(total),
      unitDisplay: precoDisplay(unit),
    };
  });
  const total = lines.reduce((sum, item) => sum + item.lineTotal, 0);
  return { lines, total, totalDisplay: precoDisplay(total) };
}

/* ── Helpers de moeda ───────────────────────── */

/** Converte (TO, TP, TC) → inteiro em cobre (base 1). */
export function toCobre(to = 0, tp = 0, tc = 0, tl = 0) {
  return Math.round(((Number(tl) || 0) * 1000) + (to * 100) + (tp * 10) + tc);
}

/**
 * Tibar de platina (1 TL = 10 TO): se ouro, prata e cobre não pagam
 * `costCopper`, troca por ouro só as platinas que faltam. Devolve uma
 * carteira nova, sempre com `tl`.
 */
function quebrarPlatina(wealth, costCopper) {
  const tl = Number(wealth.tl) || 0;
  const falta = costCopper - toCobre(wealth.to, wealth.tp, wealth.tc);
  if (falta <= 0 || tl <= 0) return { ...wealth, tl };
  const n = Math.min(tl, Math.ceil(falta / 1000));
  return { ...wealth, tl: tl - n, to: (Number(wealth.to) || 0) + n * 10 };
}

/** Converte inteiro de cobre de volta para (TO, TP, TC). */
function fromCobre(cobre) {
  const to = Math.floor(cobre / 100);
  const remainder = cobre % 100;
  const tp = Math.floor(remainder / 10);
  const tc = remainder % 10;
  return { to, tp, tc };
}

/* ── Troco realista ─────────────────────────────────────────────
   Com a opção "Troco realista" ligada, a loja deixa de normalizar a
   carteira e segue a economia de Arton: o dia a dia é em prata.
     - negócio abaixo do limiar do mestre (padrão 1000 TP): paga com
       prata e cobre; ouro só entra se faltar prata. Troco em TP + TC;
     - negócio a partir do limiar: paga com ouro primeiro, completando
       com prata e cobre. Troco em TO + TP + TC.
   O troco (e o que se recebe numa venda) sai sempre com o menor
   número de moedas permitido. Os valores cobrados/recebidos são os
   mesmos do modo clássico; só muda quais moedas trocam de mão.
   Desligada, vale o comportamento clássico (redistribuição ótima). */

function trocoRealistaAtivo() {
  try { return game.settings.get(MODULE_ID, 'trocoRealista'); }
  catch { return false; }
}

function limiarTrocoTOCobre() {
  try { return Math.max(0, Number(game.settings.get(MODULE_ID, 'limiarTrocoTO')) || 1000) * 10; }
  catch { return 10000; }
}

/** Distribui um valor em moedas conforme o porte da transação. */
export function distribuirMoedasRealista(valorCobre, transacaoCobre) {
  if (valorCobre <= 0) return { to: 0, tp: 0, tc: 0 };
  if (transacaoCobre >= limiarTrocoTOCobre()) return fromCobre(valorCobre);
  const tp = Math.floor(valorCobre / 10);
  return { to: 0, tp, tc: valorCobre - tp * 10 };
}

/**
 * Debita um custo da carteira. Retorna { to, tp, tc, troco, pago } —
 * `troco` é null quando não houve (pagamento exato ou modo clássico).
 * Pré-condição: o chamador já validou saldo suficiente.
 */
export function debitarCarteira(wealth, costCopper) {
  wealth = quebrarPlatina(wealth, costCopper);
  const tl = wealth.tl;
  if (!trocoRealistaAtivo()) {
    const r = fromCobre(toCobre(wealth.to, wealth.tp, wealth.tc) - costCopper);
    return { ...r, tl, troco: null, pago: null };
  }

  const { to, tp, tc } = wealth;
  const grande = costCopper >= limiarTrocoTOCobre();

  /* Candidatos de ouro: abaixo do limiar, só o mínimo inevitável (o que a
   * prata e o cobre não cobrem); a partir dele, piso/teto do custo em TO. */
  const minimoTo = Math.min(to, Math.max(0, Math.ceil((costCopper - tp * 10 - tc) / 100)));
  const candidatosTo = grande
    ? new Set([minimoTo, Math.min(to, Math.floor(costCopper / 100)), Math.min(to, Math.ceil(costCopper / 100))])
    : new Set([minimoTo]);

  /* Entre os candidatos, o de menor troco. No empate: acima do limiar,
   * o que usa mais ouro; abaixo, o que usa menos prata (mais cobre). */
  let melhor = null;
  const considerar = (usaTo, usaTp, usaTc, sobra) => {
    const trocoCobre = -sobra;
    if (melhor) {
      if (trocoCobre > melhor.trocoCobre) return;
      if (trocoCobre === melhor.trocoCobre) {
        if (grande ? usaTo < melhor.usaTo : usaTo > melhor.usaTo) return;
        if (usaTo === melhor.usaTo && usaTp >= melhor.usaTp) return;
      }
    }
    melhor = { usaTo, usaTp, usaTc, trocoCobre };
  };

  for (const usaTo of candidatosTo) {
    const r1 = costCopper - usaTo * 100;
    if (r1 <= 0) { considerar(usaTo, 0, 0, r1); continue; }
    for (const usaTp of new Set([
      Math.min(tp, Math.floor(r1 / 10)),
      Math.min(tp, Math.ceil(r1 / 10))
    ])) {
      const r2 = r1 - usaTp * 10;
      if (r2 <= 0) { considerar(usaTo, usaTp, 0, r2); continue; }
      const usaTc = Math.min(tc, r2);
      if (r2 - usaTc <= 0) considerar(usaTo, usaTp, usaTc, r2 - usaTc);
    }
  }

  // Rede de segurança (não deve ocorrer com saldo suficiente)
  if (!melhor) {
    let resto = costCopper;
    const usaTc = Math.min(tc, resto); resto -= usaTc;
    const usaTp = Math.min(tp, Math.ceil(Math.max(0, resto) / 10)); resto -= usaTp * 10;
    let usaTo = 0;
    if (resto > 0) { usaTo = Math.min(to, Math.ceil(resto / 100)); resto -= usaTo * 100; }
    melhor = { usaTo, usaTp, usaTc, trocoCobre: Math.max(0, -resto) };
  }

  const troco = distribuirMoedasRealista(melhor.trocoCobre, costCopper);
  return {
    tl,
    to: to - melhor.usaTo + troco.to,
    tp: tp - melhor.usaTp + troco.tp,
    tc: tc - melhor.usaTc + troco.tc,
    troco: melhor.trocoCobre > 0 ? troco : null,
    // Moedas efetivamente entregues ao mercador (para o card do chat)
    pago: { to: melhor.usaTo, tp: melhor.usaTp, tc: melhor.usaTc }
  };
}

/** Linha "Pago" dos cards: as moedas entregues, como deltas negativos. */
export function linhaPagamento(pago) {
  if (!pago || (pago.to === 0 && pago.tp === 0 && pago.tc === 0)) return '';
  return linhaCartao('Pago', moedasChips({ to: -pago.to, tp: -pago.tp, tc: -pago.tc }, { delta: true }));
}

/** Credita um ganho (venda) na carteira, em espécie no modo realista. */
export function creditarCarteira(wealth, ganhoCobre) {
  const tl = Number(wealth.tl) || 0;
  if (!trocoRealistaAtivo()) {
    return { ...fromCobre(toCobre(wealth.to, wealth.tp, wealth.tc) + ganhoCobre), tl };
  }
  const pago = distribuirMoedasRealista(ganhoCobre, ganhoCobre);
  return { tl, to: wealth.to + pago.to, tp: wealth.tp + pago.tp, tc: wealth.tc + pago.tc };
}

/* ── Cartões de chat (visual premium) ───────────────────────────
   HTML puro + CSS — custo idêntico às mensagens antigas. A classe
   t20-loja-message é preservada: o t20-hayd-management a usa para
   suprimir estes cartões durante transferências de party. */

/**
 * Chips de moedas: [12 TO] [3 TP] [5 TC].
 * Com delta, o chip mantém o FUNDO da moeda e o texto fica verde
 * (aumento) ou vermelho (diminuição).
 * TL (platina) só aparece quando a regra opcional está habilitada para o
 * ator (`mostrarTl`) — ou quando o delta de TL é diferente de zero.
 */
export function moedasChips(moedas, { delta = false, ocultarZeros = true, mostrarTl = false } = {}) {
  const defs = [['tl', 'TL'], ['to', 'TO'], ['tp', 'TP'], ['tc', 'TC']];
  const chips = [];
  for (const [k, rotulo] of defs) {
    const v = Number(moedas?.[k]) || 0;
    if (k === 'tl' && !mostrarTl && v === 0) continue;
    if (v === 0 && (ocultarZeros || delta)) continue;
    const sinal = delta ? (v > 0 ? 'pos' : 'neg') : '';
    const texto = delta && v > 0 ? `+${v}` : `${v}`;
    chips.push(`<span class="t20l-coin t20l-${k} ${sinal ? `t20l-${sinal}` : ''}">${texto}<i>${rotulo}</i></span>`);
  }
  return chips.length ? chips.join('') : `<span class="t20l-coin t20l-vazio">—</span>`;
}

/** Cartão padrão da loja para o chat. */
export function cartaoLoja({ icone, titulo, ator, corpo, saldo, mostrarTl = false }) {
  return `
    <div class="t20-loja-message t20l-card">
      <div class="t20l-head">
        <i class="fas ${icone}"></i>
        <div><strong>${ator}</strong><span>${titulo}</span></div>
      </div>
      <div class="t20l-body">${corpo}</div>
      ${saldo ? `<div class="t20l-saldo"><span>Saldo</span>${moedasChips(saldo, { ocultarZeros: false, mostrarTl })}</div>` : ''}
    </div>`;
}

/** A regra opcional de Tibar de Platina está ativa para este ator? */
export function atorUsaPlatina(actor) {
  return !!actor?.getFlag?.('tormenta20', 'sheet.mostrarPlatina');
}

/** Linha rótulo/valor do corpo do cartão. */
export function linhaCartao(rotulo, valorHtml) {
  return `<div class="t20l-row"><span>${rotulo}</span><div>${valorHtml}</div></div>`;
}

/**
 * O item é uma peça única: tem melhorias, encantos ou material (loja ou T20
 * Hayd Itens), ou está quebrado? Então não vira pilha com outro de mesmo nome.
 */
export function temAprimoramentos(d) {
  const f = d?.flags ?? {};
  const i = f['t20-hayd-itens'] ?? {};
  return !!(f[MODULE_ID]?.aprimoramentos || i.melhorias?.length || i.encantos?.length || i.materiais?.length || i.condicao);
}

/**
 * Riqueza (gema, joia, obra de arte...): só serve para vender e é vendida
 * pelo valor total, sem o desconto de revenda. Vale a marca do gerador de
 * tesouros do T20 Hayd GMTools ou a etiqueta [Riqueza] na descrição (o
 * Mestre pode escrevê-la à mão). O tipo "Tesouro" sozinho não basta: o
 * sistema grava muito item comum (ábaco, espelho...) como tesouro.
 */
export function ehRiqueza(item) {
  if (item?.flags?.['t20-hayd-gmtools']?.riqueza) return true;
  return /\[\s*riqueza\s*\]/i.test(String(item?.system?.description?.value ?? ''));
}

/**
 * Dois itens só empilham se forem ambos identificados, ou ambos não
 * identificados (T20 Hayd Itens) com o mesmo item por trás: duas "Poção não
 * identificada" diferentes têm o mesmo nome e não podem virar uma pilha só.
 */
export function mesmoSegredo(a, b) {
  const ga = a?.flags?.['t20-hayd-itens']?.naoIdentificado;
  const gb = b?.flags?.['t20-hayd-itens']?.naoIdentificado;
  if (!ga && !gb) return true;
  return !!ga && !!gb && ga.nome === gb.nome;
}

/**
 * Põe `qty` unidades de uma peça (`itemData`, dados crus do item) no
 * inventário de `actor`, empilhando com um item igual que ele já tenha.
 * `origemUuid` é a fonte original (compêndio), também quando a peça vem
 * da prateleira de um mercador.
 */
export async function entregarItem(actor, itemData, origemUuid, qty, preco = 0) {
  const existing = actor.items.find(i => {
    if (temAprimoramentos(i) || temAprimoramentos(itemData)) return false;
    if (!mesmoSegredo(i, itemData)) return false;
    const flag = i.getFlag(MODULE_ID, 'sourceUuid');
    return flag === origemUuid || i.name === itemData.name;
  });

  if (existing && existing.system?.qtd !== undefined) {
    await existing.update({ 'system.qtd': (existing.system.qtd ?? 0) + qty });
    return;
  }
  const dados = foundry.utils.deepClone(itemData);
  delete dados._id;
  dados.system.qtd = qty;
  // Peça da prateleira sem preço próprio leva o preço de tabela que se pagou.
  if (!(Number(dados.system.preco) > 0) && preco > 0) dados.system.preco = preco;
  // Marcas de prateleira não viajam com a peça.
  if (dados.flags?.[MODULE_ID]) {
    delete dados.flags[MODULE_ID].ilimitado;
    delete dados.flags[MODULE_ID].reposicao;
    delete dados.flags[MODULE_ID].precoProprio;
    delete dados.flags[MODULE_ID].abastecido;
  }
  foundry.utils.setProperty(dados, `flags.${MODULE_ID}.sourceUuid`, origemUuid);
  await actor.createEmbeddedDocuments('Item', [dados]);
}

/** Retorna texto legível para um preço em prata (TP). */
export function precoDisplay(silverPrice) {
  if (silverPrice === 0) return 'Grátis';
  // Formata para ter no máximo 1 casa decimal, se necessário.
  const formattedPrice = Number(silverPrice.toFixed(1));
  return `${formattedPrice} TP`;
}

/* ─────────────────────────────────────────────────────────────
   Cache compartilhado de itens
   ─────────────────────────────────────────────────────────────
   Carregar os compêndios (pack.getDocuments) é a operação cara.
   Em vez de refazer isso a cada abertura da loja, formatamos os
   itens uma única vez e reutilizamos o resultado em todas as
   janelas. O cache é pré-aquecido no boot do Foundry (hook ready)
   e invalidado automaticamente quando as fontes mudam.
───────────────────────────────────────────────────────────── */
const ItemCache = {
  /** @type {ShopItem[]|null} Itens já formatados (null = não carregado) */
  items      : null,
  /** Fingerprint das settings que definem o conteúdo da loja */
  fingerprint: null,
  /** @type {Promise<ShopItem[]>|null} Build em andamento */
  building   : null,
};

/** Identifica as configurações que afetam o conteúdo da loja. */
function shopSettingsFingerprint() {
  return JSON.stringify({
    world : game.settings.get(MODULE_ID, 'includeWorldItems'),
    system: game.settings.get(MODULE_ID, 'includeSystemPacks'),
    packs : game.settings.get(MODULE_ID, 'extraCompendiums') || [],
    items : game.settings.get(MODULE_ID, 'extraItems') || [],
  });
}

/** Indica se há um cache válido pronto para uso imediato. */
export function shopItemsCacheReady() {
  return !!ItemCache.items && ItemCache.fingerprint === shopSettingsFingerprint();
}

/** Texto e tom do estoque de uma linha da vitrine (sem estoque: nada). */
function estoqueDaLinha(estoque) {
  if (estoque === undefined || estoque === Infinity) return { estoqueDisplay: null, estoqueClasse: '' };
  if (estoque <= 1) return { estoqueDisplay: 'última peça', estoqueClasse: 'ultima' };
  return { estoqueDisplay: `${estoque} em estoque`, estoqueClasse: estoque <= 3 ? 'pouco' : '' };
}

/** Formata um documento Item para o formato interno da loja. */
function formatItem(doc) {
  const isSpell = isSpellType(doc.type);
  const espacosBase = Number(doc.system?.espacos) || 0;
  const qtd = Number(doc.system?.qtd) || 1;
  const espacos = espacosBase * qtd;
  const filterTags = buildFilterTags(doc);
  const label = typeLabel(doc.type);

  let preco, precoDisplayText, spellCirculo = null, spellCustoPM = null;
  if (isSpell) {
    spellCirculo = Number(doc.system?.circulo) || 0;
    spellCustoPM = Math.max(1, Number(doc.system?.ativacao?.custo) || 0);
    preco = spellConsumablePrice(spellCustoPM);
    precoDisplayText = `A partir de ${precoDisplay(preco)}`;
  } else {
    preco = Number(doc.system?.preco) || 0;
    precoDisplayText = precoDisplay(preco);
  }

  return {
    uuid        : doc.uuid,
    name        : doc.name,
    img         : doc.img ?? 'icons/svg/item-bag.svg',
    type        : doc.type,
    typeLabel   : label,
    typeKey     : typeKey(doc.type),
    preco,
    precoDisplay: precoDisplayText,
    espacos,
    filterTags,
    source      : doc.system?.source ?? '',
    isSpell,
    spellCirculo,
    spellCustoPM,
    // Busca pré-normalizada UMA vez na construção do cache — antes o
    // NFD+regex rodava sobre milhares de nomes a cada tecla digitada
    searchName  : normalizeText(doc.name),
    searchType  : normalizeText(label),
  };
}

/** Carrega e formata todos os itens das fontes configuradas. */
async function buildShopItems() {
  const items = [];
  const seen  = new Set();   // evita duplicatas por UUID

  const addItem = (doc) => {
    if (!doc) return;
    if (!isSpellType(doc.type)) {
      const preco = doc.system?.preco;
      if (preco === undefined || preco === null || preco === '' || Number(preco) <= 0) return;
    }
    const uuid = doc.uuid ?? doc.id;
    if (seen.has(uuid)) return;
    seen.add(uuid);
    items.push(formatItem(doc));
  };

  // 1. Itens do mundo (já estão em memória)
  if (game.settings.get(MODULE_ID, 'includeWorldItems')) {
    for (const item of game.items) addItem(item);
  }

  // 2 + 3. Compêndios do sistema e configurados — carregados em paralelo
  const packs = [];
  if (game.settings.get(MODULE_ID, 'includeSystemPacks')) {
    for (const pack of game.packs) {
      if (pack.documentName === 'Item' &&
          (pack.metadata.packageType === 'system' || pack.metadata.packageName === game.system.id)) {
        packs.push(pack);
      }
    }
  }
  const extraPacks = game.settings.get(MODULE_ID, 'extraCompendiums') || [];
  for (const packId of extraPacks) {
    const pack = game.packs.get(packId);
    if (!pack || pack.documentName !== 'Item') {
      console.warn(`${MODULE_ID} | Compêndio inválido ou não é de Itens: ${packId}`);
      continue;
    }
    if (!packs.includes(pack)) packs.push(pack);
  }

  const packResults = await Promise.all(packs.map(async pack => {
    try {
      return await pack.getDocuments();
    } catch (e) {
      console.warn(`${MODULE_ID} | Erro ao carregar compêndio ${pack.collection}`, e);
      return [];
    }
  }));
  for (const docs of packResults) {
    for (const doc of docs) addItem(doc);
  }

  // 4. Itens individuais por UUID — também em paralelo
  const extraItems = game.settings.get(MODULE_ID, 'extraItems') || [];
  const extraDocs = await Promise.all(extraItems.map(async uuid => {
    try {
      return await fromUuid(uuid);
    } catch (e) {
      console.warn(`${MODULE_ID} | UUID inválido: ${uuid}`, e);
      return null;
    }
  }));
  for (const doc of extraDocs) addItem(doc);

  return items;
}

/**
 * Retorna os itens da loja, usando o cache quando possível.
 * @param {{force?: boolean}} [opts]
 * @returns {Promise<ShopItem[]>}
 */
export async function getShopItems({ force = false } = {}) {
  const fingerprint = shopSettingsFingerprint();

  if (!force && ItemCache.items && ItemCache.fingerprint === fingerprint) {
    return ItemCache.items;
  }
  if (ItemCache.building) return ItemCache.building;

  ItemCache.building = (async () => {
    try {
      const items = await buildShopItems();
      ItemCache.items       = items;
      ItemCache.fingerprint = fingerprint;
      return items;
    } finally {
      ItemCache.building = null;
    }
  })();

  return ItemCache.building;
}

/** Invalida o cache, forçando recarga na próxima requisição. */
export function invalidateShopItemsCache() {
  ItemCache.items       = null;
  ItemCache.fingerprint = null;
}

/**
 * Pré-aquece o cache (chamado no boot e após mudanças de fonte) para
 * que a primeira abertura da loja seja instantânea.
 */
export async function warmShopItemsCache() {
  try {
    await getShopItems({ force: true });
  } catch (e) {
    console.warn(`${MODULE_ID} | Falha ao pré-carregar itens da loja`, e);
  }
}

/* ─────────────────────────────────────────────────────────────
   ShopApplication
───────────────────────────────────────────────────────────── */
export class ShopApplication extends Application {
  constructor(actor, options = {}) {
    super(options);
    this.actor   = actor;
    /** @type {ShopItem[]} Todos os itens disponíveis (carregados uma vez por sessão de janela) */
    this._allItems   = [];
    /** @type {boolean} Indica se itens já foram carregados */
    this._loaded     = false;
    /** @type {boolean} Está carregando */
    this._loading    = false;
    /** Estado de filtros */
    this._search     = '';
  this._searchFocused = false;
    this._typeFilter = 'all';
    this._sortBy     = 'name';
    this._mode       = 'buy';
    this._sellPercent = 50;
    /** Modo vender: do inventário do personagem ou do estoque do grupo. */
    this._vendaDoGrupo = false;
    this._buyPercent = 100;
    this._affordableOnly = true;
    this._hideSpells = false;
    this._filterTags = new Set();
    this._filterMatch = 'any';
    this._openFilterGroups = new Set();
    this._sideFilterScroll = 0;
    this._cartItems = new Map();
    this._cartApp = null;
    /** @type {boolean} "Planejar construção": o martelo manda para a lista */
    this._modoConstrucao = false;
    this._construcaoApp = null;
    /** @type {boolean} Construindo: só as magias que o ator conhece */
    this._soMinhasMagias = false;
    /** Quantas linhas são desenhadas por página de rolagem */
    this._pageSize = 30;
    /** Quantas linhas estão desenhadas agora */
    this._visibleCount = 30;
    /** Assinatura dos filtros do último render (ver _filterSignature) */
    this._lastFilterSignature = null;
    /** @type {boolean} Há uma página sendo injetada no tbody */
    this._appending = false;
    /** @type {number|null} Timer de debounce da busca */
    this._searchTimer = null;

    /** @type {string|null} Mercador da vitrine (null = loja geral) */
    this._mercadorId = null;
    this._hooksMercador = [];
    const mercadorInicial = options.mercadorId
      ?? (this._lojaGeralLiberada() ? null : mercadoresDisponiveis().find(m => !ehVendedor(m.ator))?.ator.id);
    if (mercadorInicial) this._escolherMercador(mercadorInicial);

    this._actorUpdateHook = Hooks.on('updateActor', (updatedActor, data) => {
      if (!this.rendered) return;
      if (updatedActor?.id !== this.actor?.id) return;
      if (!data?.system?.dinheiro) return;
      this.render();
      this._construcaoApp?.atualizarSaldo();
    });
  }

  async close(options = {}) {
    await this._construcaoApp?.close({ pelaLoja: true });
    this._construcaoApp = null;
    this._observadorLargura?.disconnect();
    this._observadorLargura = null;
    if (this._actorUpdateHook) {
      Hooks.off('updateActor', this._actorUpdateHook);
      this._actorUpdateHook = null;
    }
    this._lamparina?.destroy();
    this._lamparina = null;
    for (const [h, id] of this._hooksMercador ?? []) Hooks.off(h, id);
    this._hooksMercador = [];
    if (this._searchTimer) {
      clearTimeout(this._searchTimer);
      this._searchTimer = null;
    }
    return super.close(options);
  }

  /** Agenda um re-render da busca, agrupando teclas digitadas em sequência. */
  _scheduleSearchRender() {
    if (this._searchTimer) clearTimeout(this._searchTimer);
    this._searchTimer = setTimeout(() => {
      this._searchTimer = null;
      this.render();
    }, 180);
  }

  /* ── defaultOptions ─────────────────────────── */
  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      id        : `t20-loja-${foundry.utils.randomID(4)}`,
      title     : 'Loja',
      template: `modules/t20-hayd-loja/templates/shop.hbs`,
  width     : 900,
      height    : 620,
      resizable : true,
      classes   : ['t20-loja-window'],
      scrollY   : ['.shop-items-list'],
    });
  }

  /** Piso mínimo do redimensionamento (ver pisoDaJanela em main.js). */
  static PISO = { width: 620, height: 420 };

  setPosition(posicao = {}) {
    return pisoDaJanela(this, super.setPosition, posicao, ShopApplication.PISO);
  }

  /** Atalho "Alterar tema" ao lado do fechar (só para o mestre). */
  _getHeaderButtons() {
    return botoesCabecalhoComTema(super._getHeaderButtons());
  }

  /* ── getData ────────────────────────────────── */
  async getData() {
    // Carrega itens na primeira vez (ou se ainda não carregou)
    if (!this._loaded && !this._loading) {
      await this._loadAllItems();
    }

    /* Pipeline do modo ATIVO (filtro + ordenação). Só a PRIMEIRA PÁGINA é
     * clonada e desenhada — desenhar as ~2 mil linhas de uma vez era o
     * custo dominante de cada render (abertura, tecla de busca, compra).
     * O resto entra conforme o scroll, em _carregarMaisItens. */
    const { wealth, list, totalItems, decorate } = this._listaVisivel();

    /* Mudança de filtro/ordem/modo recomeça a paginação do topo; nos outros
     * re-renders (compra, venda, dinheiro) o número de linhas é mantido,
     * senão a lista encurtaria embaixo do usuário. */
    const assinatura = this._filterSignature();
    if (assinatura !== this._lastFilterSignature) {
      this._lastFilterSignature = assinatura;
      this._visibleCount = this._pageSize;
    }

    const items = list.slice(0, this._visibleCount).map(decorate);

    // Coleta tipos únicos para o filtro
    const types = [...new Set(this._allItems.map(i => i.type))]
      .sort()
      .map(t => ({ value: t, label: typeLabel(t) }));

    return {
      actor      : this.actor,
      items,
      types,
      search     : this._search,
      typeFilter : this._typeFilter,
      sortBy     : this._sortBy,
      wealth,
      loading    : this._loading,
      totalItems,
      mode       : this._mode,
      sellPercent: this._sellPercent,
      grupoNome: grupoDoAtor(this.actor)?.nome ?? '',
      vendaDoGrupo: this._vendaDoGrupo && !!grupoDoAtor(this.actor),
      buyPercent : this._buyPercent,
      affordableOnly: this._affordableOnly,
      hideSpells : this._hideSpells,
      filterMatch: this._filterMatch,
      hasMore    : list.length > items.length,
      construcao : this._modoConstrucao,
      soMinhasMagias: this._soMinhasMagias,
      ...this._dadosMercador(),
    };
  }

  /** O que o template precisa sobre o mercador da vitrine. */
  _dadosMercador() {
    const ator = this.mercador;
    const cfg = lojaAberta(ator);
    const geral = this._lojaGeralLiberada();
    if (!cfg) {
      return {
        lojaGeral: geral, semLoja: !geral,
        // Na loja geral não há balcão: só com um mercador (ou sem loja nenhuma).
        mostraBalcao: !geral,
        // Sem mercador, a loja geral oferece superiores como sempre.
        mostraSuperiores: geral, travaPrecos: false, naoCompra: geral ? null : 'Não há mercador para comprar isto.',
      };
    }
    const d = ator.system?.dinheiro ?? {};
    return {
      lojaGeral: geral,
      semLoja: false,
      mostraBalcao: true,
      vazioMercador: this._mode === 'buy',
      podeConfigurar: ator.isOwner,
      naoCompra: cfg.aceitaVenda ? null : `${ator.name} não compra itens.`,
      mercador: {
        id: ator.id,
        nome: ator.name,
        img: ator.img,
        caixaIlimitado: cfg.caixaIlimitado,
        caixa: moedasChips({ to: d.to, tp: d.tp, tc: d.tc }, { ocultarZeros: false }),
        aceitaVenda: cfg.aceitaVenda,
      },
      mostraSuperiores: !!cfg.superiores,
      // O mercador dita o preço: o jogador não mexe no percentual.
      travaPrecos: !game.user.isGM,
    };
  }

  /* ── Paginação da lista ─────────────────────── */

  /** Estado que, ao mudar, devolve a lista para a primeira página. */
  _filterSignature() {
    return JSON.stringify([
      this._mode, this._search, this._typeFilter, this._sortBy,
      this._hideSpells, this._affordableOnly, this._buyPercent, this._sellPercent,
      this._filterMatch, Array.from(this._filterTags).sort(), this._modoConstrucao, this._soMinhasMagias,
      this._mercadorId, this._vendaDoGrupo,
    ]);
  }

  /**
   * Lista filtrada/ordenada do modo ativo SEM clonar os itens: `decorate`
   * monta o objeto de exibição só para as linhas que serão desenhadas.
   */
  _listaVisivel() {
    const wealth = this._wealthInfo();
    const totalCopper = toCobre(wealth.to, wealth.tp, wealth.tc, wealth.tl);

    if (this._mode === 'sell') {
      const filtered = this._applyFilters(this._getSellItems());
      return {
        wealth,
        list      : this._applySort(filtered),
        totalItems: filtered.length,
        decorate  : item => ({ ...item, sellPriceDisplay: precoDisplay(item.sellPrice) }),
      };
    }

    // Lista pré-ordenada + filtro (ordem preservada) = mesmo resultado.
    // Com mercador, a vitrine é só o que ele vende; sem loja liberada, nada.
    const fonte = this.mercador
      ? this._itensDoMercador()
      : (this._lojaGeralLiberada() ? this._getSortedAll() : []);
    let filtered = this._applyFilters(fonte);
    if (this._hideSpells) filtered = filtered.filter(item => !item.isSpell);
    // O contador sempre reflete o filtro de busca/tipo/tags/magias (como
    // antes, sem considerar o "posso pagar")
    const totalItems = filtered.length;

    // Construindo, nada é comprado: mostra o preço de tabela (é sobre ele que
    // a fração incide) e não esconde nem apaga item por falta de dinheiro.
    if (this._modoConstrucao) {
      if (this._soMinhasMagias) {
        const conhecidas = new Set(this.actor.items.filter(i => isSpellType(i.type)).map(i => normalizeText(i.name)));
        filtered = filtered.filter(item => !item.isSpell || conhecidas.has(item.searchName));
      }
      return { wealth, list: filtered, totalItems: filtered.length, decorate: item => ({ ...item, canAfford: true }) };
    }

    // Percentual de preço do modo compra (desconto/acréscimo do mestre)
    const fator = this._buyPercent / 100;
    const custoCobre = item => Math.round(item.preco * fator * 10);
    const list = this._affordableOnly
      ? filtered.filter(item => totalCopper >= custoCobre(item))
      : filtered;

    return {
      wealth, list, totalItems,
      decorate: item => ({
        ...item,
        canAfford : totalCopper >= custoCobre(item),
        // Estoque: só o número que importa. Sem fim não precisa de aviso.
        ...estoqueDaLinha(item.estoque),
        ...(fator !== 1 && !item.isSpell ? { precoDisplay: precoDisplay(item.preco * fator) } : {}),
      }),
    };
  }

  /** Injeta a próxima página de linhas no tbody, sem re-render da janela. */
  async _carregarMaisItens() {
    if (this._appending || !this.rendered) return;
    const tbody = this.element?.find?.('.shop-table tbody');
    if (!tbody || !tbody.length) return;

    const { list, decorate } = this._listaVisivel();
    const inicio = this._visibleCount;
    if (inicio >= list.length) {
      this._marcarTemMais(false);
      return;
    }

    this._appending = true;
    try {
      const fatia = list.slice(inicio, inicio + this._pageSize).map(decorate);
      const render = foundry.applications?.handlebars?.renderTemplate ?? renderTemplate;
      const html = await render(`modules/${MODULE_ID}/templates/shop-rows.hbs`, {
        items: fatia,
        mode : this._mode,
        construcao: this._modoConstrucao,
        naoCompra: this._dadosMercador().naoCompra,
      });
      tbody.append(html);
      this._visibleCount = inicio + fatia.length;
      /* A assinatura é regravada para o próximo getData não achar que os
       * filtros mudaram e jogar a lista de volta para 30 itens. */
      this._lastFilterSignature = this._filterSignature();
      this._marcarTemMais(this._visibleCount < list.length);
    } finally {
      this._appending = false;
    }
  }

  /** Mostra/esconde o aviso de "role para carregar mais". */
  _marcarTemMais(temMais) {
    const aviso = this.element?.find?.('.shop-more-indicator');
    if (aviso && aviso.length) aviso.attr('hidden', temMais ? null : 'hidden');
  }

  /**
   * Em janelas altas 30 linhas podem não gerar barra de rolagem — sem ela o
   * usuário não teria como pedir o resto. Completa até dar para rolar.
   */
  async _preencherAteRolar(tentativas = 6) {
    for (let i = 0; i < tentativas; i++) {
      const el = this.element?.find?.('.shop-items-list')?.[0];
      if (!el) return;
      if (el.scrollHeight > el.clientHeight + 40) return;
      const antes = this._visibleCount;
      await this._carregarMaisItens();
      if (this._visibleCount === antes) return;
    }
  }
  /* ── Carregamento de itens ──────────────────── */
  async _loadAllItems() {
    this._loading = true;
    this._loaded  = false;

    // Só mostra o spinner se o cache ainda não estiver pronto; com o cache
    // aquecido (pré-carregado no boot) a abertura é instantânea.
    const cacheQuente = shopItemsCacheReady();
    if (!cacheQuente) this.render();

    try {
      this._allItems = await getShopItems();
    } catch (e) {
      console.error(`${MODULE_ID} | Falha ao carregar itens da loja`, e);
      this._allItems = [];
    }

    this._loaded   = true;
    this._loading  = false;
    /* Com cache quente, quem chamou foi o getData do PRIMEIRO render, que
     * continua e desenha com os dados — o render extra daqui dobrava o
     * custo de abertura. No caminho do spinner o render final é preciso. */
    if (!cacheQuente) this.render();
  }

  _getSellItems() {
    const percent = this._sellPercent / 100;
    // Só itens físicos de inventário são vendáveis — poderes, magias,
    // classes e raças ficam de fora (na compra o filtro de preço > 0 já
    // os exclui naturalmente).
    const VENDAVEIS = new Set(['arma', 'equipamento', 'consumivel', 'tesouro']);
    // Do estoque do grupo (Ficha do Grupo do GMTools) ou do personagem.
    const grupo = this._vendaDoGrupo ? grupoDoAtor(this.actor) : null;
    const fonte = grupo ? itensDoGrupo(grupo, this.actor) : this.actor.items;
    return fonte.filter(item => VENDAVEIS.has(item.type)).map(item => {
      const preco = Number(item.system?.preco) || 0;
      const qtd = Number(item.system?.qtd) || 1;
      const espacosBase = Number(item.system?.espacos) || 0;
      const espacos = espacosBase * qtd;
      // Riqueza: valor total, qualquer que seja a porcentagem de venda.
      const sellPrice = preco * qtd * (ehRiqueza(item) ? 1 : percent);
  const filterTags = buildFilterTags(item);
      return {
        itemId     : chaveDoItem(item),
        uuid       : item._chaveGrupo ? '' : item.uuid,
        name       : item.name,
        img        : item.img ?? 'icons/svg/item-bag.svg',
        type       : item.type,
        typeLabel  : typeLabel(item.type),
        typeKey    : typeKey(item.type),
        preco,
        qtd,
        sellPrice,
        espacos,
        filterTags,
        source     : item.system?.source ?? '',
        searchName : normalizeText(item.name),
        searchType : normalizeText(typeLabel(item.type)),
      };
    });
  }

  async _promptQuantity({ title, unitPrice, max = 999, percent = 1, label }) {
    return new Promise(resolve => {
      const content = `
        <div class="t20-loja-qty">
          <p>${label}</p>
          <div class="qty-row">
            <label>Quantidade</label>
            <input type="number" name="qty" min="1" max="${max}" value="1" />
          </div>
          <p class="qty-preview">Total: <strong>${precoDisplay(unitPrice * percent)}</strong></p>
        </div>
      `;

      const dialog = new Dialog({
        title,
        content,
        // Herda o tema da Loja: um diálogo cinza sobre a janela de
        // pergaminho é a mesma loja parecendo dois programas diferentes.
        buttons: {
          confirm: {
            icon: '<i class="fas fa-check"></i>',
            label: 'Confirmar',
            callback: html => {
              const value = Number(html.find('input[name="qty"]').val()) || 1;
              resolve(Math.min(max, Math.max(1, value)));
            },
          },
          cancel: {
            icon: '<i class="fas fa-times"></i>',
            label: 'Cancelar',
            callback: () => resolve(null),
          },
        },
        default: 'confirm',
        close: () => resolve(null),
        render: html => {
          const input = html.find('input[name="qty"]');
          const preview = html.find('.qty-preview strong');
          input.on('input', ev => {
            const value = Number(ev.currentTarget.value) || 1;
            const clamped = Math.min(max, Math.max(1, value));
            ev.currentTarget.value = clamped;
            preview.text(precoDisplay(unitPrice * clamped * percent));
          });
        },
      });

      dialog.render(true);
    });
  }

  /** Escolha inicial: pergaminho (versão padrão) ou poção (com aprimoramentos). */
  async _promptSpellForm(shopItem) {
    return new Promise(resolve => {
      new Dialog({
        title: `${this._modoConstrucao ? 'Construir' : 'Comprar'} ${shopItem.name}`,
        content: `
          <div class="t20-loja-spell-dialog">
            <p class="spell-dialog-hint">Magia de ${shopItem.spellCirculo}º círculo — custo base ${shopItem.spellCustoPM} PM.</p>
            <p>Pergaminho: versão padrão. Poção: permite escolher aprimoramentos.</p>
          </div>
        `,
        buttons: {
          pocao: {
            icon: '<i class="fas fa-flask"></i>',
            label: 'Poção',
            callback: () => resolve('pocao'),
          },
          pergaminho: {
            icon: '<i class="fas fa-scroll"></i>',
            label: 'Pergaminho',
            callback: () => resolve('pergaminho'),
          },
        },
        default: 'pocao',
        close: () => resolve(null),
      }).render(true);
    });
  }

  /**
   * Abre o MESMO diálogo que o sistema Tormenta20 usa para conjurar a magia
   * (`AbilityUseDialog`), sobre uma cópia temporária e não persistida do
   * item pertencente ao ator comprador — assim os aprimoramentos
   * estruturados (efeitos "ao usar") e os efeitos do próprio personagem
   * aparecem exatamente como apareceriam ao lançar a magia de verdade.
   * `applyOnUseEffects` (chamado pelo próprio diálogo) já grava os
   * aprimoramentos marcados diretamente nas rolagens do item temporário —
   * é esse item (já com tudo aplicado) que vira a poção, então usá-la
   * depois não pergunta os aprimoramentos de novo, só rola com tudo já
   * incluso.
   * @returns {Promise<{tempItem:Item, configuration:object, pm:number}|null>} null se cancelado.
   */
  async _resolveSpellAprimoramentos(sourceDoc) {
    const baseCusto = Number(sourceDoc.system?.ativacao?.custo) || 0;
    const AbilityUseDialogCls = game.tormenta20?.applications?.AbilityUseDialog;
    if (!AbilityUseDialogCls) {
      console.warn(`${MODULE_ID} | AbilityUseDialog do Tormenta20 não encontrado; usando custo base da magia.`);
      return { tempItem: null, configuration: null, pm: Math.max(1, baseCusto) };
    }

    const itemData = sourceDoc.toObject();
    delete itemData._id;
    const tempItem = new CONFIG.Item.documentClass(itemData, { parent: this.actor });
    // v14 (Tormenta20 1.6): a janela não procura os aprimoramentos sozinha,
    // lê a lista que ItemT20#roll prepara antes de abri-la. No v13 ela mesma
    // monta a lista.
    if (ehV14()) {
      tempItem.prepareFinalAttributes();
      tempItem.applicableOnUseEffects = tempItem._allApplicableOnUseEffects();
    }

    const configuration = await AbilityUseDialogCls.create(tempItem);
    if (!configuration) return null;

    // O ajuste manual de custo (campo de texto livre, usado para
    // aprimoramentos apenas descritos no texto da magia) não é aplicado
    // pelo sistema — somamos aqui só para a precificação.
    const custoConfigurado = Number(tempItem.system?.ativacao?.custo);
    const ajuste = Number(configuration.ajustecusto);
    const total = (Number.isFinite(custoConfigurado) ? custoConfigurado : baseCusto)
      + (Number.isFinite(ajuste) ? ajuste : 0);
    return { tempItem, configuration, pm: Math.max(1, total) };
  }

  /**
   * Resolve forma (poção/pergaminho) e, no caso de poção, os
   * aprimoramentos escolhidos via `AbilityUseDialog` — a parte do fluxo
   * de compra/fabricação de magias que independe de preço/quantidade.
   * Compartilhado por `_configureSpellPurchase` (compra) e
   * `_configureSpellCraft` (fabricação).
   * @returns {Promise<{forma:string, sourceDoc:Item, pm:number, contentDoc:Item|null, resolvedEffects:any, aprimoramentosHtml:string, configSignature:string}|null>}
   */
  async _resolveSpellBase(shopItem) {
    const forma = await this._promptSpellForm(shopItem);
    if (!forma) return null;

    let sourceDoc;
    try {
      sourceDoc = await fromUuid(shopItem.uuid);
    } catch (e) {
      ui.notifications.error(`Não foi possível carregar a magia: ${shopItem.uuid}`);
      return null;
    }
    if (!sourceDoc) {
      ui.notifications.error('Magia não encontrada no compêndio.');
      return null;
    }

    let pm = shopItem.spellCustoPM;
    let contentDoc = null;
    let resolvedEffects = null;
    let aprimoramentosHtml = '';
    let configSignature = '';

    if (forma === 'pocao') {
      const resolved = await this._resolveSpellAprimoramentos(sourceDoc);
      if (!resolved) return null;
      pm = resolved.pm;
      if (resolved.tempItem) {
        contentDoc = resolved.tempItem;
        // Efeitos passivos/temporários que a magia normalmente aplica ao
        // ser conjurada (condições, bônus...), já reconstruídos com os
        // aprimoramentos marcados — mesma fonte que o "Fabricar Poção"
        // nativo do sistema usa.
        resolvedEffects = resolved.configuration?.effects ?? [];
        aprimoramentosHtml = describeAprimoramentosHtml(resolved.tempItem, resolved.configuration);
        configSignature = JSON.stringify({
          aprs: resolved.configuration?.aprs ?? {},
          ajuste: resolved.configuration?.ajustecusto ?? '',
        });
      }
    }

    return { forma, sourceDoc, pm, contentDoc, resolvedEffects, aprimoramentosHtml, configSignature };
  }

  /**
   * Fluxo completo de configuração de compra de uma magia: forma
   * (poção/pergaminho), aprimoramentos (só poção) e quantidade. Usado
   * tanto pela compra direta quanto por "adicionar ao carrinho". Já
   * devolve o `itemData` pronto para criar no ator — com os
   * aprimoramentos gravados nas rolagens (poção) e anotados na descrição.
   * @returns {Promise<{forma:string, pm:number, qty:number, unitPrice:number, itemData:object, dedupeKey:string, subtipo:string}|null>}
   */
  async _configureSpellPurchase(shopItem, { cart = false } = {}) {
    const base = await this._resolveSpellBase(shopItem);
    if (!base) return null;
    const { forma, sourceDoc, pm, contentDoc, resolvedEffects, aprimoramentosHtml, configSignature } = base;

    const unitPrice = spellConsumablePrice(pm);
    const qty = await this._promptQuantity({
      title: cart ? `Adicionar ${shopItem.name} ao carrinho` : `Comprar ${shopItem.name}`,
      unitPrice,
      max: 999,
      percent: 1,
      label: forma === 'pocao'
        ? `Selecione a quantidade de poções (${pm} PM investidos no total).`
        : 'Selecione a quantidade de pergaminhos (versão padrão da magia).',
    });
    if (!qty) return null;

    const { itemData, dedupeKey, subtipo } = buildSpellConsumableData(sourceDoc, {
      forma, pm, qty, contentDoc, resolvedEffects, aprimoramentosHtml, configSignature,
    });

    return { forma, pm, qty, unitPrice, itemData, dedupeKey, subtipo };
  }

  /**
   * Fluxo completo de FABRICAÇÃO de uma magia como poção/pergaminho: mesma
   * escolha de forma/aprimoramentos de `_configureSpellPurchase`, mas a
   * quantidade e o preço usam o diálogo de fabricação (`_promptCraft`) —
   * fração do preço base + desconto por matéria-prima —, igual ao que
   * `_craftItem` já faz para itens normais.
   * @returns {Promise<{forma:string, pm:number, qty:number, unitPrice:number, fraction:number, fractionLabel:string, materialDiscount:number, itemData:object, dedupeKey:string, subtipo:string}|null>}
   */
  async _configureSpellCraft(shopItem) {
    const base = await this._resolveSpellBase(shopItem);
    if (!base) return null;
    const { forma, sourceDoc, pm, contentDoc, resolvedEffects, aprimoramentosHtml, configSignature } = base;

    const unitPrice = spellConsumablePrice(pm);
    const craftData = await this._promptCraft({
      title: `Construir ${shopItem.name}`,
      unitPrice,
    });
    if (!craftData) return null;
    const { qty, fraction, fractionLabel, materialDiscount } = craftData;

    const { itemData, dedupeKey, subtipo } = buildSpellConsumableData(sourceDoc, {
      forma, pm, qty, contentDoc, resolvedEffects, aprimoramentosHtml, configSignature,
    });

    return { forma, pm, qty, unitPrice, fraction, fractionLabel, materialDiscount, itemData, dedupeKey, subtipo };
  }

  async _promptCraft({ title, unitPrice }) {
    return new Promise(resolve => {
      const fractions = [
        { label: '1/2', value: 1 / 2 },
        { label: '1/3', value: 1 / 3 },
        { label: '1/4', value: 1 / 4 },
        { label: '1/5', value: 1 / 5 },
      ];
      const defaultFraction = 1 / 3;
      const formatCraftCost = costCopper => {
        if (costCopper <= 0) return 'Grátis';
        if (costCopper < 10) return `${costCopper} TC`;
        return precoDisplay(costCopper / 10);
      };
      const dialog = new Dialog({
        title,
        content: `
          <div class="t20-loja-craft-dialog">
            <div class="craft-row">
              <label>Fração do preço</label>
              <select name="fraction" class="craft-fraction">
                ${fractions
                  .map(option => {
                    const selected = option.value === defaultFraction ? 'selected' : '';
                    return `<option value="${option.value}" ${selected}>${option.label}</option>`;
                  })
                  .join('')}
              </select>
            </div>
            <div class="craft-row">
              <label>Quantidade</label>
              <input type="number" name="qty" min="1" max="999" value="1" />
            </div>
            <div class="craft-row">
              <label>Desconto por matéria prima (TP)</label>
              <input type="number" name="materialDiscount" min="0" step="0.1" value="0" />
            </div>
            <div class="craft-preview">
              <div><strong>Custo por item:</strong> <span class="craft-unit-cost">${formatCraftCost(Math.max(1, Math.floor(unitPrice * defaultFraction * 10)))}</span></div>
              <div><strong>Total estimado:</strong> <span class="craft-total-cost">${formatCraftCost(Math.max(1, Math.floor(unitPrice * defaultFraction * 10)))}</span></div>
            </div>
          </div>
        `,
        buttons: {
          confirm: {
            icon: '<i class="fas fa-hammer"></i>',
            label: 'Construir',
            callback: html => {
              const qtyInput = html.find('input[name="qty"]');
              const fractionInput = html.find('select[name="fraction"]');
              const discountInput = html.find('input[name="materialDiscount"]');
              const qty = Math.min(999, Math.max(1, Number(qtyInput.val()) || 1));
              const fraction = Number(fractionInput.val()) || defaultFraction;
              const materialDiscount = Math.max(0, Number(discountInput.val()) || 0);
              const fractionLabel = fractionInput.find('option:selected').text() || '1/3';
              resolve({ qty, fraction, fractionLabel, materialDiscount });
            },
          },
          cancel: {
            icon: '<i class="fas fa-times"></i>',
            label: 'Cancelar',
            callback: () => resolve(null),
          },
        },
        default: 'confirm',
        close: () => resolve(null),
        render: html => {
          const qtyInput = html.find('input[name="qty"]');
          const fractionInput = html.find('select[name="fraction"]');
          const discountInput = html.find('input[name="materialDiscount"]');
          const unitCostEl = html.find('.craft-unit-cost');
          const totalCostEl = html.find('.craft-total-cost');
          const updatePreview = () => {
            const qty = Math.min(999, Math.max(1, Number(qtyInput.val()) || 1));
            const fraction = Number(fractionInput.val()) || defaultFraction;
            const materialDiscount = Math.max(0, Number(discountInput.val()) || 0);
            const unitCostCopper = Math.max(1, Math.floor(unitPrice * fraction * 10));
            const totalCostCopper = Math.max(0, (unitCostCopper * qty) - Math.round(materialDiscount * 10));
            qtyInput.val(qty);
            discountInput.val(materialDiscount);
            unitCostEl.text(formatCraftCost(unitCostCopper));
            totalCostEl.text(formatCraftCost(totalCostCopper));
          };
          qtyInput.on('input', updatePreview);
          fractionInput.on('change', updatePreview);
          discountInput.on('input', updatePreview);
        },
      });

      dialog.render(true);
    });
  }

  /* ── Filtros e ordenação ────────────────────── */
  _applyFilters(items) {
    let list = items;
    if (this._search) {
      const q = normalizeText(this._search);
      list = list.filter(i =>
        (i.searchName ?? normalizeText(i.name)).includes(q) ||
        (i.searchType ?? normalizeText(i.typeLabel)).includes(q)
      );
    }
    if (this._typeFilter !== 'all') {
      list = list.filter(i => i.type === this._typeFilter);
    }

    if (this._filterTags.size > 0) {
      const selected = Array.from(this._filterTags);
      const matchAll = this._filterMatch === 'all';
      list = list.filter(item => {
        const tags = item.filterTags ?? [];
        if (matchAll) {
          return selected.every(tag => tags.includes(tag));
        }
        return selected.some(tag => tags.includes(tag));
      });
    }
    return list;
  }

  _comparador() {
    switch (this._sortBy) {
      case 'price-asc'  : return (a, b) => a.preco - b.preco;
      case 'price-desc' : return (a, b) => b.preco - a.preco;
      case 'type'       : return (a, b) => COLLATOR.compare(a.typeLabel, b.typeLabel) || COLLATOR.compare(a.name, b.name);
      default           : return (a, b) => COLLATOR.compare(a.name, b.name);
    }
  }

  _applySort(items) {
    return [...items].sort(this._comparador());
  }

  /* ── Mercador ───────────────────────────────── */

  /** Ator do mercador escolhido, se ainda for mercador. */
  get mercador() {
    const ator = this._mercadorId ? game.actors.get(this._mercadorId) : null;
    return lojaAberta(ator) ? ator : null;
  }

  /** A loja geral (catálogo inteiro, sem estoque) está liberada para este usuário? */
  _lojaGeralLiberada() {
    if (game.user.isGM) return true;
    try { return game.settings.get(MODULE_ID, 'lojaGeral') !== false; }
    catch { return true; }
  }

  /** Troca o mercador da vitrine e aplica os preços dele. */
  _escolherMercador(id) {
    const ator = id ? game.actors.get(id) : null;
    const cfg = lojaAberta(ator);
    this._mercadorId = cfg ? ator.id : null;
    if (cfg) {
      this._buyPercent = cfg.precoCompra;
      this._sellPercent = Math.max(1, cfg.precoVenda);
    } else {
      this._buyPercent = 100;
      this._sellPercent = 50;
    }
    this._cartItems.clear();
    this._contarCarrinho();
    if (this._cartApp) {
      this._cartApp._discountPercent = cfg ? this._buyPercent : 100;
      if (this._cartApp.rendered) this._cartApp.render();
    }
    this._ligarHooksMercador();
  }

  /** Estoque mudou (outra compra, o mestre mexeu): redesenha a vitrine. */
  _ligarHooksMercador() {
    for (const [h, id] of this._hooksMercador ?? []) Hooks.off(h, id);
    this._hooksMercador = [];
    if (!this._mercadorId) return;
    const redesenhar = foundry.utils.debounce(() => { if (this.rendered) this.render(); }, 120);
    const doMercador = doc => (doc?.parent?.id ?? doc?.id) === this._mercadorId;
    for (const h of ['createItem', 'updateItem', 'deleteItem', 'updateActor']) {
      this._hooksMercador.push([h, Hooks.on(h, doc => { if (doMercador(doc)) redesenhar(); })]);
    }
  }

  /** Linha da vitrine para um item do inventário do mercador. */
  _linhaDoEstoque(item, precoDe) {
    const linha = formatItem(item);
    linha.mercadorItemId = item.id;
    linha.estoque = qtdEmEstoque(item);
    // Peça sem preço próprio usa o do catálogo (ver precoDaPeca).
    linha.preco = precoDe(item);
    linha.precoDisplay = precoDisplay(linha.preco);
    // Uma peça da pilha: o peso é o da unidade.
    linha.espacos = Number(item.system?.espacos) || 0;
    linha.origemUuid = origemDaPeca(item) ?? item.uuid;
    return linha;
  }

  /** Preço de tabela das peças, montado uma vez por catálogo carregado. */
  _precoDe() {
    if (this._precoDeCache?.fonte !== this._allItems) {
      this._precoDeCache = { fonte: this._allItems, fn: precoDaPeca(this._allItems ?? []) };
    }
    return this._precoDeCache.fn;
  }

  /**
   * O que o mercador vende: o inventário (com estoque) e, se ligado, o
   * catálogo da comunidade (sem limite). Um item que está no inventário não
   * se repete pelo catálogo: o do inventário é o que manda.
   */
  _itensDoMercador() {
    const ator = this.mercador;
    const cfg = lojaAberta(ator);
    if (!cfg) return [];
    const precoDe = this._precoDe();
    // Peça sem preço nenhum (nem no catálogo) não tem como ser vendida.
    const doEstoque = this._applySort(itensDoEstoque(ator)
      .map(i => this._linhaDoEstoque(i, precoDe))
      .filter(l => l.preco > 0));
    if (!cfg.catalogo?.ativo) return doEstoque;

    const nomes = new Set(doEstoque.map(i => i.searchName));
    const origens = new Set(doEstoque.map(i => i.origemUuid));
    const doCatalogo = this._getSortedAll().filter(i =>
      !origens.has(i.uuid) && !nomes.has(i.searchName) && noCatalogo(cfg, i));

    // As duas listas já estão ordenadas: intercala sem reordenar milhares de itens.
    const cmp = this._comparador();
    const saida = [];
    let a = 0, b = 0;
    while (a < doEstoque.length || b < doCatalogo.length) {
      if (b >= doCatalogo.length || (a < doEstoque.length && cmp(doEstoque[a], doCatalogo[b]) <= 0)) saida.push(doEstoque[a++]);
      else saida.push(doCatalogo[b++]);
    }
    return saida;
  }

  /** "na loja" ou "com <mercador>", para os cartões do chat. */
  _onde() {
    return this.mercador ? `com ${this.mercador.name}` : 'na loja';
  }

  /** Item da vitrine pelo uuid da linha. Com mercador, só o que ele vende. */
  _itemDaVitrine(uuid) {
    if (this.mercador) return this._itensDoMercador().find(i => i.uuid === uuid) ?? null;
    return this._allItems.find(i => i.uuid === uuid);
  }

  /**
   * Fecha o lado do mercador ANTES de mexer no personagem: tira as peças do
   * estoque e entrega o pagamento. Se o mercador recusar, nada acontece.
   * @param {{itemId?:string, qty:number}[]} linhas
   * @returns {Promise<boolean>}
   */
  async _negociarCompra(linhas, cobre) {
    const ator = this.mercador;
    if (!ator) return true;
    const r = await pedirAoMercador('vender', {
      mercadorId: ator.id,
      linhas: linhas.filter(l => l.itemId).map(l => ({ itemId: l.itemId, qty: l.qty })),
      cobre,
    });
    if (!r.ok) ui.notifications.warn(r.erro);
    return r.ok;
  }

  /**
   * Lista completa já ordenada, cacheada por (fonte, critério). Como o
   * filtro preserva a ordem, filtrar a lista pré-ordenada equivale a
   * ordenar o resultado filtrado — sem re-ordenar milhares de itens a
   * cada tecla digitada.
   */
  _getSortedAll() {
    const c = this._sortedCache;
    if (c && c.source === this._allItems && c.key === this._sortBy) return c.items;
    const items = this._applySort(this._allItems);
    this._sortedCache = { source: this._allItems, key: this._sortBy, items };
    return items;
  }

  /* ── Riqueza do ator ─────────────────────────── */
  _wealthInfo() {
    const d = this.actor.system?.dinheiro ?? {};
    const to = Number(d.to) || 0;
    const tp = Number(d.tp) || 0;
    const tc = Number(d.tc) || 0;
    const tl = Number(d.tl) || 0;
    const totalSilver = (tl * 100) + (to * 10) + tp + (tc * 0.1);
    return { to, tp, tc, tl, totalSilver: parseFloat(totalSilver.toFixed(2)) };
  }

  /**
   * Põe `qty` unidades de `sourceDoc` no inventário do comprador, empilhando
   * com um item igual que ele já tenha. `origemUuid` é a fonte original
   * (compêndio), também quando a peça vem da prateleira de um mercador.
   */
  async _entregarItem(sourceDoc, origemUuid, qty, preco = 0) {
    return entregarItem(this.actor, sourceDoc.toObject(), origemUuid, qty, preco);
  }

  /* ── Compra ──────────────────────────────────── */
  async _purchaseItem(uuid) {
    const shopItem = this._itemDaVitrine(uuid);
    if (!shopItem) return ui.notifications.error('Item não encontrado na loja.');
    const estoque = shopItem.estoque ?? Infinity;
    if (estoque <= 0) return ui.notifications.warn(`${shopItem.name} esgotou.`);

    let qty = 1;
    if (isConsumableType(shopItem.type, shopItem.system ?? {})) {
      const chosen = await this._promptQuantity({
        title: `Comprar ${shopItem.name}`,
        unitPrice: shopItem.preco,
        max: Math.min(999, estoque),
        percent: 1,
        label: 'Selecione a quantidade para compra.',
      });
      if (!chosen) return;
      qty = chosen;
    }

    const wealth      = this._wealthInfo();
    const totalCopper = toCobre(wealth.to, wealth.tp, wealth.tc, wealth.tl);
    const fatorPreco  = this._buyPercent / 100;
    const costCopper  = Math.round(shopItem.preco * qty * fatorPreco * 10);

    if (totalCopper < costCopper) {
      return ui.notifications.warn(
        `${this.actor.name} não tem moedas suficientes para comprar "${shopItem.name}"!`
      );
    }

    // Calcula novo saldo (troco realista quando ativado)
    const { to: newTo, tp: newTp, tc: newTc, tl: newTl, troco, pago } = debitarCarteira(wealth, costCopper);

    // Busca documento original para copiar dados
    let sourceDoc;
    try {
      sourceDoc = await fromUuid(uuid);
    } catch (e) {
      return ui.notifications.error(`Não foi possível carregar o item: ${uuid}`);
    }

    if (!sourceDoc) return ui.notifications.error('Item não encontrado no compêndio.');

    // O mercador entrega a peça e recebe o pagamento antes de tudo.
    if (!(await this._negociarCompra([{ itemId: shopItem.mercadorItemId, qty }], costCopper))) return;

    await this._entregarItem(sourceDoc, shopItem.origemUuid ?? uuid, qty, shopItem.preco);

    // Atualiza dinheiro
    await this.actor.update({
      'system.dinheiro.to': newTo,
      'system.dinheiro.tp': newTp,
      'system.dinheiro.tc': newTc,
      'system.dinheiro.tl': newTl,
    }, { t20lojaInterno: true });

    const messageContent = cartaoLoja({
      icone: 'fa-shopping-bag',
      titulo: this._buyPercent === 100
        ? `comprou ${this._onde()}`
        : `comprou ${this._onde()} (${this._buyPercent}% do preço)`,
      ator: this.actor.name,
      corpo: `
        <div class="t20l-item"><img src="${shopItem.img}" alt="" />${shopItem.name}${qty > 1 ? ` <em>×${qty}</em>` : ''}</div>
        ${linhaCartao('Preço', `<b>${precoDisplay(shopItem.preco * fatorPreco)}</b>${qty > 1 ? ` <small>cada</small>` : ''}`)}
        ${linhaPagamento(pago)}
        ${troco ? linhaCartao('Troco', moedasChips(troco)) : ''}`,
      saldo: { tl: newTl, to: newTo, tp: newTp, tc: newTc },
      mostrarTl: atorUsaPlatina(this.actor)
    });

    if (game.settings.get(MODULE_ID, 'enableChatMessages')) {
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: this.actor }),
        content: messageContent,
        whisper: getChatRecipients(),
      });
    }

    this.render();
  }

  /**
   * Compra uma magia como item consumível: o comprador escolhe pergaminho
   * (versão padrão) ou poção (com aprimoramentos escolhidos no próprio
   * diálogo de conjuração do sistema), depois a quantidade — e a compra é
   * concluída como qualquer outra.
   */
  async _purchaseSpell(uuid) {
    const shopItem = this._itemDaVitrine(uuid);
    if (!shopItem) return ui.notifications.error('Item não encontrado na loja.');

    const config = await this._configureSpellPurchase(shopItem);
    if (!config) return;
    const { forma, pm, qty, unitPrice, itemData, dedupeKey, subtipo } = config;
    const isPergaminho = forma === 'pergaminho';

    const fatorPreco = this._buyPercent / 100;
    const costCopper = Math.round(unitPrice * qty * fatorPreco * 10);

    const wealth = this._wealthInfo();
    const totalCopper = toCobre(wealth.to, wealth.tp, wealth.tc, wealth.tl);

    if (totalCopper < costCopper) {
      return ui.notifications.warn(
        `${this.actor.name} não tem moedas suficientes para comprar "${shopItem.name}"!`
      );
    }

    const { to: newTo, tp: newTp, tc: newTc, tl: newTl, troco, pago } = debitarCarteira(wealth, costCopper);

    // Magia vem do catálogo (sem estoque): o mercador só recebe o pagamento.
    if (!(await this._negociarCompra([], costCopper))) return;

    // Dedup: só empilha com um item já comprado com a MESMA configuração
    // (forma + aprimoramentos escolhidos) — uma poção com aprimoramentos
    // diferentes é um item diferente, mesmo vindo da mesma magia.
    const existing = this.actor.items.find(i => i.getFlag(MODULE_ID, 'spellDedupeKey') === dedupeKey);

    if (existing && existing.system?.qtd !== undefined) {
      await existing.update({ 'system.qtd': (existing.system.qtd ?? 0) + qty });
    } else {
      const [created] = await this.actor.createEmbeddedDocuments('Item', [itemData]);
      if (created) {
        await created.setFlag(MODULE_ID, 'sourceUuid', uuid);
        await created.setFlag(MODULE_ID, 'spellDedupeKey', dedupeKey);
      }
    }

    await this.actor.update({
      'system.dinheiro.to': newTo,
      'system.dinheiro.tp': newTp,
      'system.dinheiro.tc': newTc,
      'system.dinheiro.tl': newTl,
    }, { t20lojaInterno: true });

    const messageContent = cartaoLoja({
      icone: isPergaminho ? 'fa-scroll' : 'fa-flask',
      titulo: this._buyPercent === 100
        ? `comprou ${subtipo.toLowerCase()} de magia ${this._onde()}`
        : `comprou ${subtipo.toLowerCase()} de magia ${this._onde()} (${this._buyPercent}% do preço)`,
      ator: this.actor.name,
      corpo: `
        <div class="t20l-item"><img src="${itemData.img}" alt="" />${itemData.name}${qty > 1 ? ` <em>×${qty}</em>` : ''}</div>
        ${!isPergaminho ? linhaCartao('PM investido', `<b>${pm} PM</b>`) : ''}
        ${linhaCartao('Preço', `<b>${precoDisplay(unitPrice * fatorPreco)}</b>${qty > 1 ? ` <small>cada</small>` : ''}`)}
        ${linhaPagamento(pago)}
        ${troco ? linhaCartao('Troco', moedasChips(troco)) : ''}`,
      saldo: { tl: newTl, to: newTo, tp: newTp, tc: newTc },
      mostrarTl: atorUsaPlatina(this.actor)
    });

    if (game.settings.get(MODULE_ID, 'enableChatMessages')) {
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: this.actor }),
        content: messageContent,
        whisper: getChatRecipients(),
      });
    }

    this.render();
  }

  async _sellItem(itemId) {
    // Do estoque do grupo: o item sai de lá (pelo Mestre) e o dinheiro vem
    // para o personagem.
    const doGrupo = String(itemId).startsWith(PREFIXO_GRUPO);
    const grupo = doGrupo ? grupoDoAtor(this.actor) : null;
    const item = doGrupo
      ? itensDoGrupo(grupo, this.actor).find(i => chaveDoItem(i) === itemId)
      : this.actor.items.get(itemId);
    if (!item) return ui.notifications.error(doGrupo ? 'O item não está mais no estoque do grupo.' : 'Item não encontrado no inventário.');
    let tirado = null;
    const tirarDoEstoque = async () => {
      if (!doGrupo) return true;
      const t = await tirarDoGrupo(grupo.folderId, item.id, sellQty);
      if (!t?.ok) { ui.notifications.warn(motivoDoGrupo(t?.reason)); return false; }
      tirado = t;
      return true;
    };

    const preco = Number(item.system?.preco) || 0;
    const qtd = Number(item.system?.qtd) || 1;
    // Riqueza: valor total, qualquer que seja a porcentagem de venda.
    const riqueza = ehRiqueza(item);
    const percent = riqueza ? 1 : this._sellPercent / 100;

    let sellQty = qtd;
    if (qtd > 1) {
      const chosen = await this._promptQuantity({
        title: `Vender ${item.name}`,
        unitPrice: preco,
        max: qtd,
        percent,
        label: 'Selecione a quantidade para venda.',
      });
      if (!chosen) return;
      sellQty = chosen;
    }

    const sellCopper = Math.round(preco * sellQty * percent * 10);

    const wealth = this._wealthInfo();
    // Modo realista: recebe as moedas em espécie, sem normalizar a carteira
    const { to: newTo, tp: newTp, tc: newTc, tl: newTl } = creditarCarteira(wealth, sellCopper);

    // O mercador paga do caixa dele e põe a peça na prateleira.
    const mercador = this.mercador;
    if (!mercador && !this._lojaGeralLiberada()) return ui.notifications.warn('Não há mercador para comprar isto.');
    if (mercador) {
      const cfg = lojaAberta(mercador);
      if (!cfg.aceitaVenda) return ui.notifications.warn(`${mercador.name} não compra itens.`);
      if (!cfg.caixaIlimitado && caixaEmCobre(mercador) < sellCopper) {
        return ui.notifications.warn(`${mercador.name} só tem ${precoDisplay(caixaEmCobre(mercador) / 10)} em caixa: não paga ${precoDisplay(sellCopper / 10)}.`);
      }
      const itemData = item.toObject();
      itemData.system.qtd = sellQty;
      foundry.utils.setProperty(itemData, `flags.${MODULE_ID}.sourceUuid`,
        item.getFlag(MODULE_ID, 'sourceUuid') ?? item._stats?.compendiumSource ?? (doGrupo ? null : item.uuid));
      if (!(await tirarDoEstoque())) return;
      const r = await pedirAoMercador('comprar', { mercadorId: mercador.id, itemData, cobre: sellCopper });
      if (!r.ok) {
        if (tirado) await devolverAoGrupo(grupo.folderId, tirado.item, sellQty);
        return ui.notifications.warn(r.erro);
      }
    } else if (!(await tirarDoEstoque())) return;

    if (!doGrupo) {
      if (sellQty >= qtd) await item.delete();
      else await item.update({ 'system.qtd': qtd - sellQty });
    }

    await this.actor.update({
      'system.dinheiro.to': newTo,
      'system.dinheiro.tp': newTp,
      'system.dinheiro.tc': newTc,
      'system.dinheiro.tl': newTl,
    }, { t20lojaInterno: true });

    const recebidoMoedas = trocoRealistaAtivo()
      ? distribuirMoedasRealista(sellCopper, sellCopper)
      : null;
    const messageContent = cartaoLoja({
      icone: 'fa-hand-holding-usd',
      titulo: `vendeu${this.mercador ? ` para ${this.mercador.name}` : ''} (${Math.round(percent * 100)}% do valor${riqueza ? ', riqueza' : ''})`,
      ator: this.actor.name,
      corpo: `
        <div class="t20l-item"><img src="${item.img}" alt="" />${item.name}${doGrupo ? ' (do grupo)' : ''}${sellQty > 1 ? ` <em>×${sellQty}</em>` : ''}</div>
        ${linhaCartao('Recebido', recebidoMoedas
          ? moedasChips(recebidoMoedas)
          : `<b>${precoDisplay(preco * sellQty * percent)}</b>`)}`,
      saldo: { tl: newTl, to: newTo, tp: newTp, tc: newTc },
      mostrarTl: atorUsaPlatina(this.actor)
    });

    if (game.settings.get(MODULE_ID, 'enableChatMessages')) {
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: this.actor }),
        content: messageContent,
        whisper: getChatRecipients(),
      });
    }

    this.render();
  }

  async _addToCart(uuid) {
    const shopItem = this._itemDaVitrine(uuid);
    if (!shopItem) return ui.notifications.error('Item não encontrado na loja.');
    if (shopItem.isSpell) return this._addSpellToCart(uuid);
    const estoque = shopItem.estoque ?? Infinity;
    const noCarrinho = this._cartItems.get(uuid)?.qty ?? 0;
    if (estoque - noCarrinho <= 0) {
      return ui.notifications.warn(estoque > 0 ? `Todo o estoque de ${shopItem.name} já está no carrinho.` : `${shopItem.name} esgotou.`);
    }

    let qty = 1;
    if (isConsumableType(shopItem.type, shopItem.system ?? {})) {
      const chosen = await this._promptQuantity({
        title: `Adicionar ${shopItem.name} ao carrinho`,
        unitPrice: shopItem.preco,
        max: Math.min(999, estoque - noCarrinho),
        percent: 1,
        label: 'Selecione a quantidade para o carrinho.',
      });
      if (!chosen) return;
      qty = chosen;
    }

    const existing = this._cartItems.get(uuid);
    if (existing) {
      existing.qty += qty;
    } else {
      this._cartItems.set(uuid, {
        key: uuid,
        uuid,
        name: shopItem.name,
        img: shopItem.img,
        preco: shopItem.preco,
        qty,
        mercadorItemId: shopItem.mercadorItemId,
        origemUuid: shopItem.origemUuid,
        estoque,
      });
    }

    this._openCart(true);
  }

  /** Adiciona uma magia (poção/pergaminho já configurados) ao carrinho. */
  async _addSpellToCart(uuid) {
    const shopItem = this._itemDaVitrine(uuid);
    if (!shopItem) return ui.notifications.error('Item não encontrado na loja.');

    const config = await this._configureSpellPurchase(shopItem, { cart: true });
    if (!config) return;
    const { forma, pm, qty, unitPrice, itemData, dedupeKey, subtipo } = config;
    const cartKey = `spell::${dedupeKey}`;

    const existing = this._cartItems.get(cartKey);
    if (existing) {
      existing.qty += qty;
    } else {
      this._cartItems.set(cartKey, {
        key: cartKey,
        uuid,
        name: itemData.name,
        img: itemData.img,
        preco: unitPrice,
        qty,
        isSpell: true,
        spellForma: forma,
        spellPM: pm,
        spellSubtipo: subtipo,
        spellDedupeKey: dedupeKey,
        // Item já pronto (aprimoramentos gravados) — no checkout só
        // ajustamos a quantidade final antes de criar/empilhar.
        spellItemData: itemData,
      });
    }

    this._openCart(true);
  }

  async _craftItem(uuid) {
    const shopItem = this._itemDaVitrine(uuid);
    if (!shopItem) return ui.notifications.error('Item não encontrado na loja.');

    const formatCraftCost = costCopper => {
      if (costCopper <= 0) return 'Grátis';
      if (costCopper < 10) return `${costCopper} TC`;
      return precoDisplay(costCopper / 10);
    };

    const craftData = await this._promptCraft({
      title: `Construir ${shopItem.name}`,
      unitPrice: shopItem.preco,
    });
    if (!craftData) return;

    const { qty, fraction, fractionLabel, materialDiscount } = craftData;
  const unitCostCopper = Math.max(1, Math.floor(shopItem.preco * fraction * 10));
  const totalCostCopper = Math.max(0, (unitCostCopper * qty) - Math.round(materialDiscount * 10));

    const wealth = this._wealthInfo();
    const totalCopper = toCobre(wealth.to, wealth.tp, wealth.tc, wealth.tl);
  const costCopper = totalCostCopper;

    if (totalCopper < costCopper) {
      return ui.notifications.warn(
        `${this.actor.name} não tem moedas suficientes para construir "${shopItem.name}"!`
      );
    }

    const { to: newTo, tp: newTp, tc: newTc, tl: newTl, troco, pago } = debitarCarteira(wealth, costCopper);

    let sourceDoc;
    try {
      sourceDoc = await fromUuid(uuid);
    } catch (e) {
      return ui.notifications.error(`Não foi possível carregar o item: ${uuid}`);
    }

    if (!sourceDoc) return ui.notifications.error('Item não encontrado no compêndio.');

    const existing = this.actor.items.find(i => {
      if (temAprimoramentos(i) || !mesmoSegredo(i, sourceDoc)) return false;
      const flag = i.getFlag(MODULE_ID, 'sourceUuid');
      return flag === uuid || i.name === sourceDoc.name;
    });

    if (existing && existing.system?.qtd !== undefined) {
      await existing.update({ 'system.qtd': (existing.system.qtd ?? 0) + qty });
    } else {
      const itemData = sourceDoc.toObject();
      itemData.system.qtd = qty;
      const [created] = await this.actor.createEmbeddedDocuments('Item', [itemData]);
      if (created) await created.setFlag(MODULE_ID, 'sourceUuid', uuid);
    }

    await this.actor.update({
      'system.dinheiro.to': newTo,
      'system.dinheiro.tp': newTp,
      'system.dinheiro.tc': newTc,
      'system.dinheiro.tl': newTl,
    }, { t20lojaInterno: true });

    const descontoCobre = Math.round(materialDiscount * 10);
    const messageContent = cartaoLoja({
      icone: 'fa-hammer',
      titulo: `construiu (${fractionLabel} do preço)`,
      ator: this.actor.name,
      corpo: `
        <div class="t20l-item"><img src="${shopItem.img}" alt="" />${shopItem.name}${qty > 1 ? ` <em>×${qty}</em>` : ''}</div>
        ${linhaCartao('Custo por item', `<b>${formatCraftCost(unitCostCopper)}</b>`)}
        ${linhaCartao('Desconto matéria-prima', descontoCobre > 0
          ? `<b>${formatCraftCost(descontoCobre)}</b>`
          : `<small class="t20l-nulo">Não houve</small>`)}
        ${linhaCartao('Total pago', `<b>${formatCraftCost(totalCostCopper)}</b>`)}
        ${linhaPagamento(pago)}
        ${troco ? linhaCartao('Troco', moedasChips(troco)) : ''}`,
      saldo: { tl: newTl, to: newTo, tp: newTp, tc: newTc },
      mostrarTl: atorUsaPlatina(this.actor)
    });

    if (game.settings.get(MODULE_ID, 'enableChatMessages')) {
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: this.actor }),
        content: messageContent,
        whisper: getChatRecipients(),
      });
    }

    this.render();
  }

  /**
   * Fabrica uma magia como poção/pergaminho por uma fração do preço (mais
   * desconto de matéria-prima), em vez de comprá-la pelo preço cheio —
   * equivalente ao "Construir" (`_craftItem`) dos itens normais, mas
   * passando primeiro pela escolha de forma/aprimoramentos das magias.
   */
  async _craftSpell(uuid) {
    const shopItem = this._itemDaVitrine(uuid);
    if (!shopItem) return ui.notifications.error('Item não encontrado na loja.');

    const config = await this._configureSpellCraft(shopItem);
    if (!config) return;
    const { forma, pm, qty, unitPrice, fraction, fractionLabel, materialDiscount, itemData, dedupeKey, subtipo } = config;
    const isPergaminho = forma === 'pergaminho';

    const formatCraftCost = costCopper => {
      if (costCopper <= 0) return 'Grátis';
      if (costCopper < 10) return `${costCopper} TC`;
      return precoDisplay(costCopper / 10);
    };

    const unitCostCopper = Math.max(1, Math.floor(unitPrice * fraction * 10));
    const totalCostCopper = Math.max(0, (unitCostCopper * qty) - Math.round(materialDiscount * 10));

    const wealth = this._wealthInfo();
    const totalCopper = toCobre(wealth.to, wealth.tp, wealth.tc, wealth.tl);
    const costCopper = totalCostCopper;

    if (totalCopper < costCopper) {
      return ui.notifications.warn(
        `${this.actor.name} não tem moedas suficientes para construir "${shopItem.name}"!`
      );
    }

    const { to: newTo, tp: newTp, tc: newTc, tl: newTl, troco, pago } = debitarCarteira(wealth, costCopper);

    // Mesmo dedup por configuração (forma + aprimoramentos) usado na
    // compra — uma poção fabricada empilha com uma idêntica já comprada.
    const existing = this.actor.items.find(i => i.getFlag(MODULE_ID, 'spellDedupeKey') === dedupeKey);

    if (existing && existing.system?.qtd !== undefined) {
      await existing.update({ 'system.qtd': (existing.system.qtd ?? 0) + qty });
    } else {
      const [created] = await this.actor.createEmbeddedDocuments('Item', [itemData]);
      if (created) {
        await created.setFlag(MODULE_ID, 'sourceUuid', uuid);
        await created.setFlag(MODULE_ID, 'spellDedupeKey', dedupeKey);
      }
    }

    await this.actor.update({
      'system.dinheiro.to': newTo,
      'system.dinheiro.tp': newTp,
      'system.dinheiro.tc': newTc,
      'system.dinheiro.tl': newTl,
    }, { t20lojaInterno: true });

    const descontoCobre = Math.round(materialDiscount * 10);
    const messageContent = cartaoLoja({
      icone: 'fa-hammer',
      titulo: `construiu ${subtipo.toLowerCase()} de magia (${fractionLabel} do preço)`,
      ator: this.actor.name,
      corpo: `
        <div class="t20l-item"><img src="${itemData.img}" alt="" />${itemData.name}${qty > 1 ? ` <em>×${qty}</em>` : ''}</div>
        ${!isPergaminho ? linhaCartao('PM investido', `<b>${pm} PM</b>`) : ''}
        ${linhaCartao('Custo por item', `<b>${formatCraftCost(unitCostCopper)}</b>`)}
        ${linhaCartao('Desconto matéria-prima', descontoCobre > 0
          ? `<b>${formatCraftCost(descontoCobre)}</b>`
          : `<small class="t20l-nulo">Não houve</small>`)}
        ${linhaCartao('Total pago', `<b>${formatCraftCost(totalCostCopper)}</b>`)}
        ${linhaPagamento(pago)}
        ${troco ? linhaCartao('Troco', moedasChips(troco)) : ''}`,
      saldo: { tl: newTl, to: newTo, tp: newTp, tc: newTc },
      mostrarTl: atorUsaPlatina(this.actor)
    });

    if (game.settings.get(MODULE_ID, 'enableChatMessages')) {
      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: this.actor }),
        content: messageContent,
        whisper: getChatRecipients(),
      });
    }

    this.render();
  }

  /** Liga/desliga "Planejar construção" e a janela que vem com ele. */
  _alternarConstrucao(ligado) {
    this._modoConstrucao = ligado;
    if (ligado) {
      this._mode = 'buy';
      this._construcaoApp = new ConstrucaoApplication(this);
      this._construcaoApp.render(true, this._abrirEspacoAoLado());
    } else {
      this._construcaoApp?.close({ pelaLoja: true });
      this._construcaoApp = null;
    }
    this.render();
  }

  /**
   * A lista abre colada à direita da loja, porque os martelos ficam na borda
   * direita da vitrine. A loja abre centralizada, então desliza para o lado
   * para dar espaço; em tela pequena a lista estreita até o piso dela.
   */
  _abrirEspacoAoLado() {
    const margem = 8;
    const { width: larguraLista } = ConstrucaoApplication.defaultOptions;
    const { left, top, width } = this.position;
    const novaEsquerda = Math.max(margem, Math.min(left, window.innerWidth - width - larguraLista - margem * 2));
    if (novaEsquerda !== left) this.setPosition({ left: novaEsquerda });

    const inicio = novaEsquerda + width + margem;
    const largura = Math.max(ConstrucaoApplication.PISO.width, Math.min(larguraLista, window.innerWidth - inicio - margem));
    return { left: Math.min(inicio, window.innerWidth - largura - margem), top, width: largura };
  }

  /** A janela de construção fechou pelo X: a loja volta ao normal. */
  construcaoFechada() {
    this._construcaoApp = null;
    this._modoConstrucao = false;
    if (this.rendered) this.render();
  }

  /** Martelo de magia com a construção ligada: resolve e manda para a lista. */
  async _planejarMagia(uuid) {
    const shopItem = this._itemDaVitrine(uuid);
    if (!shopItem) return ui.notifications.error('Item não encontrado na loja.');

    const base = await this._resolveSpellBase(shopItem);
    if (!base || !this._construcaoApp) return;
    const { forma, sourceDoc, pm, contentDoc, resolvedEffects, aprimoramentosHtml, configSignature } = base;
    const { itemData, dedupeKey, subtipo, unitPreco } = buildSpellConsumableData(sourceDoc, {
      forma, pm, qty: 1, contentDoc, resolvedEffects, aprimoramentosHtml, configSignature,
    });
    this._construcaoApp.adicionarMagia({ uuid, forma, pm, subtipo, dedupeKey, itemData, unitPrice: unitPreco });
  }

  /** Itens Superiores e Encantados: janela própria (aprimorar-app.js). */
  _openUpgradeDialog() {
    if (!this._upgradeApp || !this._upgradeApp.rendered) {
      this._upgradeApp = new AprimorarApplication(this);
    }
    this._upgradeApp.render(true);
  }

  /**
   * Mostra o carrinho. Ao adicionar um item (`adicionou`), quem usa tela cheia
   * pode devolver false no gancho e continuar na vitrine: o contador do botão
   * já diz que entrou.
   */
  _openCart(adicionou = false) {
    this._contarCarrinho();
    if (adicionou && Hooks.call('t20HaydLoja.itemNoCarrinho', this) === false) {
      if (this._cartApp?.rendered) this._cartApp.render();
      return;
    }
    if (!this._cartApp || this._cartApp._closed) {
      this._cartApp = new CartApplication(this);
    }
    this._cartApp.render(true);
  }

  /** Quantas unidades esperam no carrinho, no botão dele. */
  _contarCarrinho(html = this.element) {
    const n = Array.from(this._cartItems.values()).reduce((soma, i) => soma + (Number(i.qty) || 1), 0);
    html.find('.shop-carrinho-n').text(n).prop('hidden', !n);
  }

  /* ── Listeners ──────────────────────────────── */
  activateListeners(html) {
    super.activateListeners(html);
    aplicarTemaLoja(this, this.actor);
    observarLargura(this);

    // Agitação da lamparina. Recriada a cada render porque o DOM é novo;
    // sem o destroy anterior, cada re-render deixaria um rAF rodando
    // sobre um elemento que não existe mais.
    this._lamparina?.destroy();
    this._lamparina = lampiaoLigado()
      ? agitarLamparina(this.element?.[0], html[0] ?? html)
      : null;

    // Pesquisa
    const searchInputEl = html.find('.shop-search-input');
    searchInputEl.on('focus', () => {
      this._searchFocused = true;
    });
    searchInputEl.on('blur', () => {
      this._searchFocused = false;
    });
    searchInputEl.on('input', ev => {
      this._search = ev.currentTarget.value;
      this._searchFocused = true;
      this._scheduleSearchRender();
    });

    // Devolve o foco à barra de pesquisa após o render
    if (searchInputEl.length > 0 && this._searchFocused) {
      const searchInput = searchInputEl[0];
      searchInput.focus();
      // Coloca o cursor no final do texto
      const val = searchInput.value;
      searchInput.value = '';
      searchInput.value = val;
    }

    // Filtro de tipo
    html.find('.shop-type-filter').on('change', ev => {
      this._typeFilter = ev.currentTarget.value;
      this.render();
    });

    // Ordenação
    // Modo vender: personagem ou estoque do grupo.
    html.find('.btn-venda-grupo').on('click', () => {
      this._vendaDoGrupo = !this._vendaDoGrupo;
      this.render();
    });

    html.find('.shop-sort').on('change', ev => {
      this._sortBy = ev.currentTarget.value;
      this.render();
    });

    /* Ações das linhas: DELEGADAS no container da lista. As linhas que
     * entram pela rolagem infinita não passam por activateListeners, então
     * handlers presos a cada botão não valeriam para elas. */
    const lista = html.find('.shop-items-list');

    // Botão Comprar
    lista.on('click', '.btn-buy', ev => {
      this._purchaseItem(ev.currentTarget.dataset.uuid);
    });

    // Botão Comprar (magia — abre escolha de poção/pergaminho)
    lista.on('click', '.btn-buy-spell', ev => {
      this._purchaseSpell(ev.currentTarget.dataset.uuid);
    });

    // Botão Carrinho
    lista.on('click', '.btn-cart', ev => {
      this._addToCart(ev.currentTarget.dataset.uuid);
    });

    // Botão Construir
    lista.on('click', '.btn-craft', ev => {
      const { uuid } = ev.currentTarget.dataset;
      if (this._construcaoApp) this._construcaoApp.adicionarItem(uuid);
      else this._craftItem(uuid);
    });

    // Botão Construir (magia — abre escolha de poção/pergaminho, depois fabricação)
    lista.on('click', '.btn-craft-spell', ev => {
      const { uuid } = ev.currentTarget.dataset;
      if (this._construcaoApp) this._planejarMagia(uuid);
      else this._craftSpell(uuid);
    });

    // Botão Vender
    lista.on('click', '.btn-sell', ev => {
      this._sellItem(ev.currentTarget.dataset.itemId);
    });

    /* Rolagem infinita: ao chegar perto do fim, injeta a próxima página. */
    lista.on('scroll', ev => {
      const el = ev.currentTarget;
      if (el.scrollTop + el.clientHeight < el.scrollHeight - 240) return;
      this._carregarMaisItens();
    });

    // Janela alta demais para uma página só: completa até haver rolagem.
    requestAnimationFrame(() => this._preencherAteRolar());

    // Alternar modo
    html.find('.shop-mode-toggle button').on('click', ev => {
      const mode = ev.currentTarget.dataset.mode;
      if (!mode || mode === this._mode) return;
      this._mode = mode;
      this.render();
    });

    // Percentual de venda
    const sellRange = html.find('.shop-sell-percent');
    const sellInput = html.find('.shop-sell-percent-input');
    const applySellPercent = value => {
      const clamped = Math.min(100, Math.max(1, Number(value) || 1));
      this._sellPercent = clamped;
      sellRange.val(clamped);
      sellInput.val(clamped);
    };

    sellRange.on('input', ev => {
      applySellPercent(ev.currentTarget.value);
    });

    sellRange.on('change', () => {
      this.render();
    });

    // Botões −10% / +10% do percentual de venda
    html.find('.sell-pct-step').on('click', ev => {
      applySellPercent(this._sellPercent + Number(ev.currentTarget.dataset.step));
      this.render();
    });

    // Percentual de preço do modo compra (0%–200%, padrão 100%). O piso é
    // 0 (não negativo) — com piso 10 antigo, digitar "20" ficava preso em
    // "10" assim que o primeiro caractere ("2") era corrigido para cima a
    // cada tecla. `value === ''`/NaN cai no padrão 100; um "0" explícito
    // (dígito válido, só falsy em JS) precisa ser tratado à parte, senão
    // `Number(value) || 100` também travaria "0" de volta em "100".
    const buyRange = html.find('.shop-buy-percent');
    const buyInput = html.find('.shop-buy-percent-input');
    const applyBuyPercent = value => {
      const num = Number(value);
      const base = (value === '' || !Number.isFinite(num)) ? 100 : num;
      const clamped = Math.min(200, Math.max(0, base));
      this._buyPercent = clamped;
      buyRange.val(clamped);
      buyInput.val(clamped);
    };
    buyRange.on('input', ev => applyBuyPercent(ev.currentTarget.value));
    buyRange.on('change', () => this.render());
    buyInput.on('input', ev => applyBuyPercent(ev.currentTarget.value));
    buyInput.on('change', () => this.render());
    html.find('.buy-pct-step').on('click', ev => {
      applyBuyPercent(this._buyPercent + Number(ev.currentTarget.dataset.step));
      this.render();
    });

    sellInput.on('input', ev => {
      applySellPercent(ev.currentTarget.value);
    });

    sellInput.on('change', () => {
      this.render();
    });

    // Filtros avançados
    const sideFilters = html.find('.shop-side-filters');
    if (sideFilters.length) {
      requestAnimationFrame(() => {
        sideFilters.scrollTop(this._sideFilterScroll || 0);
      });
      sideFilters.on('scroll', () => {
        this._sideFilterScroll = sideFilters.scrollTop();
      });
    }
    html.find('.side-filter-group').each((_, el) => {
      const key = el.dataset.group;
      if (!key) return;
      if (el.open) {
        this._openFilterGroups.add(key);
      }
    });

    html.find('.shop-filter-checkbox').each((_, el) => {
      el.checked = this._filterTags.has(el.dataset.tag);
    });

    // "Não exibir magias" não convive com o que pede para ver magias: quem
    // está marcado bloqueia o outro lado, dizendo o motivo.
    const filtraMagias = [...this._filterTags].some(tag => /^(cat:magia|circulo:|escola:|stipo:)/.test(tag));
    const soMinhas = this._modoConstrucao && this._soMinhasMagias;
    html.find('.shop-hide-spells').prop('disabled', filtraMagias || soMinhas)
      .closest('label').attr('title', filtraMagias || soMinhas ? 'Há um filtro de magias marcado.' : null);
    html.find('.shop-so-minhas-magias').prop('disabled', this._hideSpells);
    html.find('.side-filter-group[data-group="spells"]').toggleClass('t20l-bloqueado', this._hideSpells)
      .attr('title', this._hideSpells ? 'Desmarque "Não exibir magias" para usar este filtro.' : null)
      .find('.shop-filter-checkbox').prop('disabled', this._hideSpells);

    html.find('.side-filter-group').each((_, el) => {
      const key = el.dataset.group;
      if (!key) return;
      el.open = this._openFilterGroups.has(key);
      // A seta (::before) segue esta classe, não o atributo [open] — assim
      // ela pode "virar" antes do atributo mudar de fato (ver animação
      // de expandir/recolher logo abaixo).
      el.classList.toggle('t20l-open', el.open);
    });

    // Expandir/recolher animado dos grupos de filtro: <details> não anima
    // altura nativamente, então a transição é feita "na mão" com a Web
    // Animations API, animando o painel de 0 até sua altura natural (e
    // vice-versa) em vez do salto instantâneo padrão do navegador.
    html.find('.side-filter-group').each((_, groupEl) => {
      const summaryEl = groupEl.querySelector(':scope > summary');
      const panelEl = groupEl.querySelector(':scope > .filter-options');
      if (!summaryEl || !panelEl) return;

      // O checkbox "marcar categoria inteira" mora DENTRO do <summary>. O
      // <details> nativo alterna aberto/fechado em QUALQUER clique dentro
      // do <summary> — mesmo em elementos interativos aninhados — e isso
      // NÃO depende de nenhum handler nosso, então preventDefault() no
      // listener do summary (abaixo) não adianta: ele cancelaria também o
      // toggle nativo do PRÓPRIO checkbox (mesmo evento, mesmo
      // defaultPrevented, revertido ao valor anterior depois do clique).
      // stopPropagation() no wrapper do checkbox resolve os dois lados:
      // impede o clique de alcançar o <summary> (então não abre/fecha o
      // grupo) sem tocar no defaultPrevented (então o checkbox alterna
      // normalmente e dispara "change" como qualquer checkbox).
      const inlineCheckboxLabel = summaryEl.querySelector('.filter-option-inline');
      if (inlineCheckboxLabel) {
        inlineCheckboxLabel.addEventListener('click', ev => ev.stopPropagation());
      }

      summaryEl.addEventListener('click', ev => {
        ev.preventDefault();
        groupEl._t20Anim?.cancel();

        if (!groupEl.open) {
          groupEl.classList.add('t20l-open');
          groupEl.open = true;
          const target = panelEl.scrollHeight;
          panelEl.style.overflow = 'hidden';
          panelEl.style.height = '0px';
          groupEl._t20Anim = panelEl.animate(
            [{ height: '0px' }, { height: `${target}px` }],
            { duration: 180, easing: 'ease-out' }
          );
          groupEl._t20Anim.onfinish = () => {
            panelEl.style.removeProperty('height');
            panelEl.style.removeProperty('overflow');
            groupEl._t20Anim = null;
          };
        } else {
          groupEl.classList.remove('t20l-open');
          const start = panelEl.scrollHeight;
          panelEl.style.overflow = 'hidden';
          panelEl.style.height = `${start}px`;
          groupEl._t20Anim = panelEl.animate(
            [{ height: `${start}px` }, { height: '0px' }],
            { duration: 150, easing: 'ease-in' }
          );
          groupEl._t20Anim.onfinish = () => {
            groupEl.open = false;
            panelEl.style.removeProperty('height');
            panelEl.style.removeProperty('overflow');
            groupEl._t20Anim = null;
          };
        }
      });
    });

    html.find(`input[name="shop-filter-match"][value="${this._filterMatch}"]`).prop('checked', true);

    html.find('.shop-filter-checkbox').on('change', ev => {
      const tag = ev.currentTarget.dataset.tag;
      if (!tag) return;
      if (ev.currentTarget.checked) {
        this._filterTags.add(tag);
      } else {
        this._filterTags.delete(tag);
      }
      if (sideFilters.length) {
        this._sideFilterScroll = sideFilters.scrollTop();
      }
      this.render();
    });

    html.find('.btn-filter-reset').on('click', () => {
      this._filterTags.clear();
      this._filterMatch = 'any';
      this._search = '';
      this._typeFilter = 'all';
      this.render();
    });

    this._contarCarrinho(html);
    html.find('.btn-open-cart').on('click', () => {
      this._openCart();
    });

    html.find('.btn-open-upgrade').on('click', () => {
      this._openUpgradeDialog();
    });

    html.find('.btn-config-mercador').on('click', () => {
      const ator = this.mercador;
      if (ator?.isOwner) ator.sheet.render(true);
    });

    html.find('.side-filter-group').on('toggle', ev => {
      const key = ev.currentTarget.dataset.group;
      if (!key) return;
      if (ev.currentTarget.open) {
        this._openFilterGroups.add(key);
      } else {
        this._openFilterGroups.delete(key);
      }
    });

    html.find('input[name="shop-filter-match"]').on('change', ev => {
      this._filterMatch = ev.currentTarget.value;
      if (sideFilters.length) {
        this._sideFilterScroll = sideFilters.scrollTop();
      }
      this.render();
    });

    // Filtro de itens acessíveis
    html.find('.shop-affordable-only').on('change', ev => {
      this._affordableOnly = ev.currentTarget.checked;
      this.render();
    });

    // Não exibir magias
    html.find('.shop-hide-spells').on('change', ev => {
      this._hideSpells = ev.currentTarget.checked;
      this.render();
    });

    // Só exibir magias que possuo
    html.find('.shop-so-minhas-magias').on('change', ev => {
      this._soMinhasMagias = ev.currentTarget.checked;
      this.render();
    });

    // Planejar construção
    html.find('.shop-modo-construcao').on('change', ev => {
      this._alternarConstrucao(ev.currentTarget.checked);
    });

    // Abrir a ficha do item (delegado, ver nota acima)
    html.find('.shop-items-list').on('click', '.shop-item-name', async ev => {
      const uuid = ev.currentTarget.dataset.uuid;
      if (!uuid) return;
      const item = await fromUuid(uuid);
      if (item) {
        item.sheet.render(true);
      }
    });

    // Drag de item (para arrastar para fichas, cenas, etc.)
    html.find('.shop-items-list').on('dragstart', '.shop-item-img', ev => {
      const uuid = ev.currentTarget.dataset.uuid;
      ev.originalEvent.dataTransfer.setData('text/plain', JSON.stringify({ type: 'Item', uuid }));
    });
  }
}

class CartApplication extends Application {
  constructor(shopApp, options = {}) {
    super(options);
    this.shopApp = shopApp;
    // Com mercador, o carrinho cobra o preço dele (e o jogador não o muda).
    this._discountPercent = shopApp.mercador ? shopApp._buyPercent : 100;
    this._closed = false;
  }

  static get defaultOptions() {
    return foundry.utils.mergeObject(super.defaultOptions, {
      id: `t20-loja-cart-${foundry.utils.randomID(4)}`,
      title: 'Carrinho de compras',
      template: `modules/t20-hayd-loja/templates/cart.hbs`,
      width: 520,
      height: 520,
      resizable: true,
      classes: ['t20-loja-window', 't20-loja-cart-window'],
      scrollY: ['.cart-items-list'],
    });
  }

  /** Piso mínimo do redimensionamento (ver pisoDaJanela em main.js). */
  static PISO = { width: 400, height: 340 };

  setPosition(posicao = {}) {
    return pisoDaJanela(this, super.setPosition, posicao, CartApplication.PISO);
  }

  async getData() {
    const items = Array.from(this.shopApp._cartItems.values());
    const totals = calculateCartTotals(items, this._discountPercent);
    return {
      actor: this.shopApp.actor,
      items: totals.lines,
      totalDisplay: totals.totalDisplay,
      discountPercent: this._discountPercent,
      hasItems: items.length > 0,
      travaPrecos: !!this.shopApp.mercador && !game.user.isGM,
      mercadorNome: this.shopApp.mercador?.name ?? null,
    };
  }

  close(options = {}) {
    this._closed = true;
    this._observadorLargura?.disconnect();
    this._observadorLargura = null;
    return super.close(options);
  }

  activateListeners(html) {
    super.activateListeners(html);
    aplicarTemaLoja(this, this.shopApp.actor);
    observarLargura(this);

    html.find('.btn-remove-cart-item').on('click', ev => {
      const key = ev.currentTarget.dataset.key;
      if (!key) return;
      this.shopApp._cartItems.delete(key);
      this.shopApp._contarCarrinho();
      this.render();
    });

    html.find('.cart-qty-input').on('input', ev => {
      const key = ev.currentTarget.dataset.key;
      const item = this.shopApp._cartItems.get(key);
      if (!item) return;
      const value = Math.min(item.estoque ?? Infinity, Math.max(1, Number(ev.currentTarget.value) || 1));
      item.qty = value;
      ev.currentTarget.value = value;
      this.shopApp._contarCarrinho();
    });

    html.find('.cart-qty-input').on('change', () => {
      this.render();
    });

    html.find('.btn-clear-cart').on('click', () => {
      this.shopApp._cartItems.clear();
      this.shopApp._contarCarrinho();
      this.render();
    });

    const discountRange = html.find('.cart-discount-range');
    const discountInput = html.find('.cart-discount-input');
    const applyDiscount = value => {
      const clamped = Math.min(200, Math.max(1, Number(value) || 1));
      this._discountPercent = clamped;
      discountRange.val(clamped);
      discountInput.val(clamped);
    };

    discountRange.on('input', ev => {
      applyDiscount(ev.currentTarget.value);
    });

    discountRange.on('change', () => {
      this.render();
    });

    // Botões −10% / +10% do percentual do carrinho
    html.find('.cart-pct-step').on('click', ev => {
      applyDiscount(this._discountPercent + Number(ev.currentTarget.dataset.step));
      this.render();
    });

    discountInput.on('input', ev => {
      applyDiscount(ev.currentTarget.value);
    });

    discountInput.on('change', () => {
      this.render();
    });

    html.find('.btn-checkout-cart').on('click', () => {
      this._checkout();
    });
  }

  async _checkout() {
    const items = Array.from(this.shopApp._cartItems.values());
    if (!items.length) return;

    const { total } = calculateCartTotals(items, this._discountPercent);
    const wealth = this.shopApp._wealthInfo();
    const totalCopper = toCobre(wealth.to, wealth.tp, wealth.tc, wealth.tl);
    const costCopper = Math.round(total * 10);

    if (totalCopper < costCopper) {
      return ui.notifications.warn('Moedas insuficientes para finalizar a compra.');
    }

    const { to: newTo, tp: newTp, tc: newTc, tl: newTl, troco, pago } = debitarCarteira(wealth, costCopper);

    // As fontes são carregadas ANTES do negócio: a última peça da prateleira
    // do mercador deixa de existir assim que ele a entrega.
    const fontes = new Map();
    for (const item of items) {
      if (item.isSpell) continue;
      try { fontes.set(item.key, await fromUuid(item.uuid)); }
      catch (e) { console.warn(`${MODULE_ID} | Não foi possível carregar item ${item.uuid}`, e); }
    }

    // Tudo ou nada com o mercador: se faltar uma peça, o carrinho fica como está.
    const linhasMercador = items.filter(i => i.mercadorItemId).map(i => ({ itemId: i.mercadorItemId, qty: i.qty }));
    if (!(await this.shopApp._negociarCompra(linhasMercador, costCopper))) return;

    const purchasedLines = [];

    for (const item of items) {
      // O item da magia já foi montado (aprimoramentos gravados nas
      // rolagens) no momento em que foi adicionado ao carrinho — só falta
      // ajustar a quantidade final escolhida aqui.
      if (item.isSpell) {
        const itemData = foundry.utils.deepClone(item.spellItemData);
        itemData.system.qtd = item.qty;
        const existing = this.shopApp.actor.items.find(i => i.getFlag(MODULE_ID, 'spellDedupeKey') === item.spellDedupeKey);
        if (existing && existing.system?.qtd !== undefined) {
          await existing.update({ 'system.qtd': (existing.system.qtd ?? 0) + item.qty });
        } else {
          const [created] = await this.shopApp.actor.createEmbeddedDocuments('Item', [itemData]);
          if (created) {
            await created.setFlag(MODULE_ID, 'sourceUuid', item.uuid);
            await created.setFlag(MODULE_ID, 'spellDedupeKey', item.spellDedupeKey);
          }
        }
        purchasedLines.push({
          name: itemData.name,
          qty: item.qty,
          paid: precoDisplay(item.preco * item.qty * (this._discountPercent / 100)),
        });
        continue;
      }

      const sourceDoc = fontes.get(item.key);
      if (!sourceDoc) continue;

      await this.shopApp._entregarItem(sourceDoc, item.origemUuid ?? item.uuid, item.qty, item.preco);

      purchasedLines.push({
        name: item.name,
        qty: item.qty,
        paid: precoDisplay(item.preco * item.qty * (this._discountPercent / 100)),
      });
    }

    await this.shopApp.actor.update({
      'system.dinheiro.to': newTo,
      'system.dinheiro.tp': newTp,
      'system.dinheiro.tc': newTc,
      'system.dinheiro.tl': newTl,
    }, { t20lojaInterno: true });

    if (game.settings.get(MODULE_ID, 'enableChatMessages')) {
      const linhas = purchasedLines
        .map(line => `<div class="t20l-item t20l-compacto">${line.name}${line.qty > 1 ? ` <em>×${line.qty}</em>` : ''}<b>${line.paid}</b></div>`)
        .join('');
      const messageContent = cartaoLoja({
        icone: 'fa-shopping-cart',
        titulo: this._discountPercent === 100
          ? `finalizou a compra ${this.shopApp._onde()}`
          : `finalizou a compra ${this.shopApp._onde()} (${this._discountPercent}% do preço)`,
        ator: this.shopApp.actor.name,
        corpo: `
          ${linhas}
          ${linhaCartao('Total', `<b>${precoDisplay(total)}</b>`)}
          ${linhaPagamento(pago)}
          ${troco ? linhaCartao('Troco', moedasChips(troco)) : ''}`,
        saldo: { tl: newTl, to: newTo, tp: newTp, tc: newTc },
        mostrarTl: atorUsaPlatina(this.shopApp.actor)
      });

      await ChatMessage.create({
        speaker: ChatMessage.getSpeaker({ actor: this.shopApp.actor }),
        content: messageContent,
        whisper: getChatRecipients(),
      });
    }

    this.shopApp._cartItems.clear();
    this.shopApp._contarCarrinho();
    this.shopApp.render();
    this.render();
  }
}
