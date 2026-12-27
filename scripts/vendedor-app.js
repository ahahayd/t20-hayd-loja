/**
 * Ficha do Mercador no estilo Vendedor: o mercador de estoque curto,
 * montado à mão, que normalmente fica no mapa como token.
 *
 * O mestre arrasta itens para a ficha e cada um vira uma peça da
 * prateleira, com a quantidade que veio. Por peça, ele escolhe quantas há
 * agora, para quanto ela volta ao repor (um número ou uma rolagem) ou se
 * nunca acaba. Os jogadores negociam numa janela de troca (troca-app.js).
 *
 * A ficha é a mesma do Mercador (mercador-app.js), que troca de template
 * conforme o estilo e chama daqui o que é só do Vendedor.
 */

import { plural } from './plural.mjs';
import { MODULE_ID } from './main.js';
import { abrirAbastecer, variarEstoque, podeVariar } from './abastecer-app.js';
import { AprimorarApplication } from './aprimorar-app.js';
import { aprimoramentosDe, selosHtml } from './troca-app.js';
import { identificacaoDisponivel, guardadoDe, perguntarEsconder, mudancasParaEsconder, mudancasParaRevelar } from './identificacao.mjs';
import { precoDisplay, linhaCartao } from './shop-app.js';
import {
  mesmaPeca, precoProprio, VONTADE_POR_ND, vontadeDo, vontadeDoNd, bonusBarganha, mundoUsaPlatina, caixaEmCobre, configMercador, itemIlimitado, qtdEmEstoque, TIPOS_ESTOQUE, precoDaPeca, reposicaoDe, reposicaoValida, reporEstoque,
} from './mercador.mjs';

const normalizar = s => String(s ?? '').normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();

/** Desconto/acréscimo do vendedor, para a ficha e para a janela de troca. */
export function rotuloAjuste(precoCompra) {
  const valor = Math.round(Number(precoCompra ?? 100) - 100);
  if (valor < 0) return { valor, tipo: 'desconto', rotulo: `${-valor}% de desconto` };
  if (valor > 0) return { valor, tipo: 'acrescimo', rotulo: `${valor}% de acréscimo` };
  return { valor: 0, tipo: 'tabela', rotulo: 'Preço de tabela' };
}

/**
 * Moedas do comércio para os campos editáveis (com ícone) das duas fichas.
 * A platina só aparece com a regra opcional em uso (ou se ele já tem TL).
 */
export function moedasDoComercio(ator) {
  const d = ator.system?.dinheiro ?? {};
  const platina = mundoUsaPlatina() || (Number(d.tl) || 0) > 0;
  return [
    platina && { chave: 'tl', sigla: 'TL', nome: 'Tibares de platina' },
    { chave: 'to', sigla: 'TO', nome: 'Tibares de ouro' },
    { chave: 'tp', sigla: 'TP', nome: 'Tibares de prata' },
    { chave: 'tc', sigla: 'TC', nome: 'Tibares de cobre' },
  ].filter(Boolean).map(m => ({ ...m, valor: Number(d[m.chave]) || 0 }));
}

/** O que o template vendedor.hbs precisa além do básico da ficha. */
export function dadosVendedor(ator, catalogo) {
  const cfg = configMercador(ator);
  const precoDe = precoDaPeca(catalogo);
  const d = ator.system?.dinheiro ?? {};

  const pecas = ator.items
    .filter(i => TIPOS_ESTOQUE.has(i.type))
    .map(i => {
      const preco = precoDe(i);
      const proprio = precoProprio(i);
      const aqui = proprio ?? preco;
      const qtd = qtdEmEstoque(i);
      const reposicao = reposicaoDe(i);
      const guardado = guardadoDe(i);
      // Selos de material/melhorias/encantos, os mesmos da Ficha Hayd.
      const ap = aprimoramentosDe(i);
      return {
        tier: ap.tier === 'oculto' ? '' : ap.tier,
        selos: selosHtml(i),
        aprimoravel: i.type === 'arma' || i.type === 'equipamento' || (i.type === 'consumivel' && i.system?.tipo === 'ammo'),
        oculto: !!guardado,
        nomeReal: guardado?.nome ?? '',
        // Personagens para quem o Mestre já revelou o item (Tentar identificar).
        identificadoPor: guardado ? (i.getFlag(MODULE_ID, 'identificadoPor') ?? [])
          .map(id => game.actors.get(id)?.name).filter(Boolean).join(', ') : '',
        precoTabela: preco > 0 ? preco : '',
        precoProprio: proprio ?? '',
        temProprio: proprio !== null,
        final: aqui > 0 ? precoDisplay(aqui * (cfg.precoCompra ?? 100) / 100) : null,
        id: i.id,
        nome: i.name,
        busca: normalizar(`${i.name} ${guardado?.nome ?? ''}`),
        img: i.img,
        ilimitado: itemIlimitado(i),
        qtd: qtd === Infinity ? '' : qtd,
        zerado: qtd === 0,
        reposicao,
        repoeInvalida: !reposicaoValida(reposicao),
        preco: preco > 0 ? precoDisplay(preco) : null,
        precoDoCatalogo: preco > 0 && !(Number(i.system?.preco) > 0),
      };
    })
    .sort((a, b) => a.nome.localeCompare(b.nome, 'pt-BR'));

  return {
    moedas: moedasDoComercio(ator),
    totalTP: (caixaEmCobre(ator) / 10).toLocaleString('pt-BR'),
    nds: Object.keys(VONTADE_POR_ND).map(nd => ({ nd, ativo: nd === cfg.nd })),
    vontade: vontadeDo(cfg),
    vontadeDoNd: vontadeDoNd(cfg),
    bonusBarganha: bonusBarganha(cfg) || '',
    bonusTexto: bonusBarganha(cfg) > 0 ? `+${bonusBarganha(cfg)}` : String(bonusBarganha(cfg)),
    caixaInvalido: !reposicaoValida(cfg.caixaReposicao),
    ajuste: rotuloAjuste(cfg.precoCompra),
    pecas,
    semPreco: pecas.filter(p => !p.final).length,
    comIdentificacao: identificacaoDisponivel(),
    podeVariar: podeVariar(ator),
    estoque: { resumo: resumoDoEstoque(pecas) },
  };
}

/**
 * Grava só os campos do Vendedor: o resto da configuração (comunidade,
 * catálogo) fica intacto para quando o mestre voltar ao estilo Mercado.
 */
async function salvarCampos(ator, html) {
  const el = html[0] ?? html;
  const v = campo => el.querySelector(`[data-campo="${campo}"]`);
  const caixa = v('caixaReposicao').value.trim();
  if (!reposicaoValida(caixa)) ui.notifications.warn(`"${caixa}" não é um valor nem uma rolagem válida.`);
  await ator.setFlag(MODULE_ID, 'mercador', {
    ativo: v('ativo').checked,
    caixaIlimitado: v('caixaIlimitado').checked,
    aceitaVenda: v('aceitaVenda').checked,
    precoVenda: Math.min(100, Math.max(0, Number(v('precoVenda').value) || 0)),
    precoCompra: 100 + Math.min(400, Math.max(-100, Math.round(Number(v('ajuste').value) || 0))),
    caixaReposicao: caixa,
    nd: v('nd').value,
    bonusBarganha: Math.round(Number(v('bonusBarganha').value) || 0),
  });
}

/**
 * Barganha (Tormenta20, p. 118): a Diplomacia de quem barganha contra a
 * Vontade do negociante. Rola a Vontade e lembra a regra no chat.
 */
export async function rolarBarganha(ator) {
  const cfg = configMercador(ator);
  const doNd = vontadeDoNd(cfg);
  const extra = bonusBarganha(cfg);
  const bonus = doNd + extra;
  // As duas parcelas ficam visíveis na rolagem: Vontade do ND e o bônus.
  const formula = extra ? `1d20 + ${doNd} ${extra > 0 ? '+' : '-'} ${Math.abs(extra)}` : `1d20 + ${doNd}`;
  const roll = await new Roll(formula).evaluate();
  const flavor = `
    <div class="t20-loja-message t20l-card">
      <div class="t20l-head"><i class="fas fa-scale-balanced"></i><div><strong>${foundry.utils.escapeHTML(ator.name)}</strong><span>resiste à barganha (Vontade<span class="t20l-segredo-mestre"> +${bonus}</span>)</span></div></div>
      <div class="t20l-body">
        ${linhaCartao('Quem barganha', 'Diplomacia contra este resultado')}
        ${linhaCartao('Passou', 'preço 10% a favor de quem barganha')}
        ${linhaCartao('Por 10 ou mais', 'preço 20% a favor')}
        ${linhaCartao('Falhou por 5+', 'o vendedor se ofende e não negocia por uma semana')}
      </div>
    </div>`;
  await roll.toMessage({ speaker: ChatMessage.getSpeaker({ actor: ator }), flavor });
}

/**
 * O nível de metagame do T20 Hayd GMTools esconde dos jogadores os números
 * das criaturas do Mestre ("soma do ataque": 1d20+?)? O comerciante conta
 * como criatura do Mestre, então a Vontade dele também some.
 */
function metagameEscondeTestes() {
  if (!game.modules.get('t20-hayd-gmtools')?.active) return false;
  let cfg;
  try { cfg = game.settings.get('t20-hayd-gmtools', 'metagame'); } catch { return false; }
  return cfg?.ativo !== false && cfg?.ataque !== false;
}

// No cartão da barganha, o "+5" da Vontade só aparece para o Mestre (ou se
// ele revelar a mensagem pelo GMTools).
Hooks.on('renderChatMessageHTML', (mensagem, html) => {
  if (game.user.isGM || !metagameEscondeTestes()) return;
  if (mensagem.getFlag?.('t20-hayd-gmtools', 'playerCanSee') === true) return;
  const raiz = html instanceof HTMLElement ? html : html?.[0];
  raiz?.querySelectorAll?.('.t20l-segredo-mestre').forEach(el => el.remove());
});

/** Ouvintes só do estilo Vendedor (os das linhas da prateleira são comuns). */
export function ouvirVendedor(ficha, html) {
  const ator = ficha.actor;
  html.find('[data-campo]').on('change', ev => { ev.stopPropagation(); salvarCampos(ator, html); });

  html.find('.vd-passo').on('click', ev => {
    const campo = html[0].querySelector('[data-campo="ajuste"]');
    campo.value = Math.min(400, Math.max(-100, (Number(campo.value) || 0) + Number(ev.currentTarget.dataset.passo)));
    salvarCampos(ator, html);
  });

  // Reposição: grava e já aplica (rolando, se for fórmula).
  html.find('.vd-repoe').on('change', async ev => {
    ev.stopPropagation();
    const item = ator.items.get(ev.currentTarget.closest('[data-item-id]')?.dataset.itemId);
    if (!item) return;
    const texto = ev.currentTarget.value.trim();
    if (!texto) return item.unsetFlag(MODULE_ID, 'reposicao');
    if (!reposicaoValida(texto)) {
      ui.notifications.warn(`"${texto}" não é uma quantidade nem uma rolagem válida (ex.: 3, 1d6, 2d4+1).`);
      ev.currentTarget.classList.add('vd-invalido');
      return;
    }
    const fixo = /^\d+$/.test(texto);
    const qtd = fixo ? Number(texto) : Math.max(0, Math.floor((await new Roll(texto).evaluate()).total));
    await item.update({ 'system.qtd': qtd, [`flags.${MODULE_ID}.reposicao`]: texto });
    if (!fixo) ui.notifications.info(`${item.name}: ${texto} = ${qtd}.`);
  });

  // Preço próprio: vazio volta ao preço de tabela.
  html.find('.vd-preco').on('change', ev => {
    ev.stopPropagation();
    const item = ator.items.get(ev.currentTarget.closest('[data-item-id]')?.dataset.itemId);
    if (!item) return;
    const texto = ev.currentTarget.value.trim();
    if (texto === '') return item.unsetFlag(MODULE_ID, 'precoProprio');
    item.setFlag(MODULE_ID, 'precoProprio', Math.max(0, Number(texto) || 0));
  });

  // Não identificado (T20 Hayd Itens): esconde ou revela a peça.
  html.find('.vd-olho').on('click', async ev => {
    const item = ator.items.get(ev.currentTarget.closest('[data-item-id]')?.dataset.itemId);
    if (!item) return;
    if (guardadoDe(item)) return item.update(mudancasParaRevelar(item));
    const resposta = await perguntarEsconder(item);
    if (resposta) await item.update(mudancasParaEsconder(item, resposta));
  });

  // Melhorias e encantos à mão, pela janela de Itens Superiores (sem custo).
  html.find('.vd-aprimorar').on('click', async ev => {
    const id = ev.currentTarget.closest('[data-item-id]')?.dataset.itemId;
    const app = new AprimorarApplication({ actor: ator, _buyPercent: 100, render() {} }, { mestre: true });
    app._fonte = 'inventario';
    // Mesmo caminho de quem clica no item da lista: a janela abre e então escolhe.
    const aberta = new Promise(r => Hooks.once('renderAprimorarApplication', r));
    app.render(true);
    await aberta;
    await app._escolher(id);
  });

  html.find('.vd-abastecer').on('click', () => abrirAbastecer(ator));
  html.find('.vd-variar').on('click', () => variarEstoque(ator));
  html.find('.vd-repor').on('click', () => reporVendedor(ator));
  html.find('.vd-limpar').on('click', () => limparPrateleira(ator));
  html.find('.vd-barganhar').on('click', () => rolarBarganha(ator));
}

/**
 * "Limpar": esvazia a prateleira depois de confirmar. Com itens do
 * Abastecer e itens postos à mão juntos, dá para tirar só os do Abastecer.
 */
function resumoDoEstoque(pecas) {
  const esgotados = pecas.filter(p => p.zerado).length;
  return plural(pecas.length, 'item', 'itens') + (esgotados ? `, ${plural(esgotados, 'esgotado', 'esgotados')}` : '');
}

async function limparPrateleira(ator) {
  const pecas = ator.items.filter(i => TIPOS_ESTOQUE.has(i.type));
  if (!pecas.length) return;
  const doAbastecer = pecas.filter(i => i.getFlag(MODULE_ID, 'abastecido'));
  const misturado = doAbastecer.length > 0 && doAbastecer.length < pecas.length;
  const apagar = async lista => {
    await ator.deleteEmbeddedDocuments('Item', lista.map(i => i.id));
    ui.notifications.info(`${ator.name}: ${plural(lista.length, 'item tirado', 'itens tirados')} da prateleira.`);
  };
  const buttons = {
    tudo: { icon: '<i class="fa-solid fa-broom"></i>', label: 'Tirar tudo', callback: () => apagar(pecas) },
  };
  if (misturado) {
    buttons.abastecer = { icon: '<i class="fa-solid fa-dolly"></i>', label: 'Só do Abastecer', callback: () => apagar(doAbastecer) };
  }
  buttons.nao = { icon: '<i class="fa-solid fa-xmark"></i>', label: 'Cancelar' };
  const nome = foundry.utils.escapeHTML(ator.name);
  const detalhe = misturado
    ? `<p>São ${pecas.length} itens: ${pecas.length - doAbastecer.length} ${pecas.length - doAbastecer.length === 1 ? 'posto' : 'postos'} à mão e ${doAbastecer.length} ${doAbastecer.length === 1 ? 'vindo' : 'vindos'} do Abastecer.</p>`
    : `<p>São ${pecas.length} ${pecas.length === 1 ? 'item' : 'itens'}.</p>`;
  new Dialog({
    title: `Limpar prateleira — ${ator.name}`,
    content: `<div class="t20-loja-qty"><p>Tirar os itens da prateleira de <b>${nome}</b>? Não dá para desfazer.</p>${detalhe}</div>`,
    buttons,
    default: 'nao',
  }, { width: 460, classes: ['dialog', 't20-loja-limpar-dialogo'] }).render(true);
}

/** "Repor estoque": pergunta o que fazer com as sobras e repõe. */
async function reporVendedor(ator) {
  const cfg = configMercador(ator);
  const semReposicao = ator.items.filter(i => TIPOS_ESTOQUE.has(i.type) && !itemIlimitado(i) && !reposicaoDe(i));
  const temCaixa = !!String(cfg.caixaReposicao ?? '').trim() && !cfg.caixaIlimitado;
  const opcoes = await Dialog.prompt({
    title: `Repor estoque — ${ator.name}`,
    content: `
      <div class="t20-loja-qty vd-repor-dialogo">
        <p>Cada item volta à quantidade da coluna <b>Repõe</b>; as rolagens são feitas de novo.</p>
        ${semReposicao.length ? `<label class="mc-linha"><input type="checkbox" name="tirar"> <span>Tirar ${plural(semReposicao.length, 'item', 'itens')} sem reposição (o que ele comprou dos personagens e as peças únicas)</span></label>` : ''}
        ${temCaixa ? `<label class="mc-linha"><input type="checkbox" name="caixa" checked> <span>Dinheiro volta a ${foundry.utils.escapeHTML(cfg.caixaReposicao)} T$</span></label>` : ''}
      </div>`,
    label: 'Repor',
    rejectClose: false,
    callback: html => {
      const el = html[0] ?? html;
      return {
        tirarSemReposicao: !!el.querySelector('[name="tirar"]')?.checked,
        reporCaixa: !!el.querySelector('[name="caixa"]')?.checked,
      };
    },
  });
  if (!opcoes) return;

  try {
    // Sem cartão no chat: o resultado já aparece na própria prateleira.
    const r = await reporEstoque(ator, opcoes);
    const partes = [plural(r.repostos, 'item reposto', 'itens repostos')];
    if (r.tirados) partes.push(plural(r.tirados, 'tirado', 'tirados'));
    if (r.caixa) partes.push(`dinheiro: ${r.caixa}`);
    ui.notifications.info(`${ator.name}: ${partes.join(', ')}.`);
  } catch (err) {
    console.error(`${MODULE_ID} | Falha ao repor o estoque`, err);
    ui.notifications.error('Não foi possível repor o estoque (veja o console).');
  }
}

/**
 * Item solto na ficha do Vendedor: entra na prateleira com a quantidade
 * que veio, e essa quantidade vira a reposição. Igual a uma peça que já
 * está lá: empilha e soma também na reposição.
 */
export async function soltarNoVendedor(ator, itemData) {
  const lista = (Array.isArray(itemData) ? itemData : [itemData]).filter(d => TIPOS_ESTOQUE.has(d.type));
  if (!lista.length) {
    ui.notifications.warn('Vendedores vendem armas, equipamentos, consumíveis e tesouros.');
    return [];
  }
  const criar = [];
  for (const dados of lista) {
    const qtd = Math.max(1, Number(dados.system?.qtd) || 1);
    const igual = ator.items.find(i => TIPOS_ESTOQUE.has(i.type) && mesmaPeca(i, dados));
    if (igual) {
      if (itemIlimitado(igual)) continue;
      const mudar = { 'system.qtd': qtdEmEstoque(igual) + qtd };
      const r = reposicaoDe(igual);
      if (/^\d+$/.test(r)) mudar[`flags.${MODULE_ID}.reposicao`] = String(Number(r) + qtd);
      await igual.update(mudar);
      continue;
    }
    const novo = foundry.utils.deepClone(dados);
    if (novo.system && 'equipado' in novo.system && typeof novo.system.equipado !== 'object') novo.system.equipado = false;
    foundry.utils.setProperty(novo, `flags.${MODULE_ID}.reposicao`, String(qtd));
    criar.push(novo);
  }
  return criar.length ? ator.createEmbeddedDocuments('Item', criar) : [];
}
