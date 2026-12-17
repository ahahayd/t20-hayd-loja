/**
 * Preços em moedas (teste, liga e desliga por usuário).
 *
 * Só na troca com o Vendedor (a Loja da ficha fica como sempre). Ligado por
 * padrão; o botão "Moedas" desliga para quem preferir ver em TP.
 * Desligado: "18050 TP". Ligado, os preços da troca e do detalhe do item
 * aparecem em moedas (pilha de moedas na cor de cada uma): 18050 TP vira
 * 1.805 de ouro; 22,5 TP vira 2 de ouro, 2 de prata e 5 de cobre. O valor
 * em TP fica no tooltip.
 *
 * Funciona por cima do que já foi desenhado (troca o texto "N TP" dos
 * lugares de preço), então nada muda nas contas nem nos cartões do chat.
 */

import { MODULE_ID } from './main.js';

const CHAVE = 'precosEmMoedas';

/** Onde há preço para converter. */
const LUGARES = [
  '.t20-loja-troca .tr-item-preco',
  '.t20-loja-troca .tr-total b',
  '.t20-loja-troca .tr-saldo b',
  '.t20-loja-inspecao .tr-insp-precos dd',
].join(', ');

const RE_PRECO = /^(.*?)(\d+(?:[.,]\d+)?)\s*TP$/;
const NOMES = { to: 'ouro', tp: 'prata', tc: 'cobre' };

export function precosEmMoedas() {
  try { return !!game.settings.get(MODULE_ID, CHAVE); } catch { return false; }
}

/**
 * HTML das moedas de um preço em TP: número e, logo depois, a moeda
 * ("2 [ouro] 5 [prata]"). Só as moedas que aparecem; o conjunto encosta à
 * direita, como os preços em TP.
 */
export function moedasDoPreco(tp) {
  const cobre = Math.round(Number(tp) * 10);
  const partes = { to: Math.floor(cobre / 100), tp: Math.floor((cobre % 100) / 10), tc: cobre % 10 };
  const html = Object.entries(partes).filter(([, v]) => v > 0).map(([k, v]) =>
    `<span class="t20l-pm t20l-pm--${k}" aria-label="${v} de ${NOMES[k]}">${v.toLocaleString('pt-BR')}<i class="fa-solid fa-coins" aria-hidden="true"></i></span>`).join('');
  return `<span class="t20l-precos-moedas">${html}</span>`;
}

/** Troca "N TP" por moedas dentro de `raiz` (se o modo estiver ligado). */
export function converterPrecos(raiz) {
  if (!raiz?.querySelectorAll || !precosEmMoedas()) return;
  const alvos = [...(raiz.matches?.(LUGARES) ? [raiz] : []), ...raiz.querySelectorAll(LUGARES)];
  for (const el of alvos) {
    if (el.querySelector('.t20l-precos-moedas')) continue;
    // Só o texto do preço; outros pedaços (ex.: estoque) ficam como estão.
    const texto = el.textContent.replace(/\s+/g, ' ').trim();
    const m = texto.match(RE_PRECO);
    if (!m) continue;
    const valor = Number(m[2].replace(',', '.'));
    if (!(valor > 0)) continue;
    el.innerHTML = `${m[1] ? `<span class="t20l-pm-prefixo">${foundry.utils.escapeHTML(m[1].trim())}</span> ` : ''}${moedasDoPreco(valor)}`;
    if (!el.dataset.tooltip) el.dataset.tooltip = `${valor} TP`;
  }
}

/** Janelas da loja que mostram preço. */
function janelasDaLoja() {
  return Object.values(ui.windows).filter(w => w.element?.[0]?.matches?.('.t20-loja-troca'));
}

/** Botão de ligar/desligar, posto na barra de saldo da Loja e no rodapé da troca. */
function botaoAlternar() {
  const ligado = precosEmMoedas();
  const b = document.createElement('button');
  b.type = 'button';
  b.className = `t20l-alternar-moedas ${ligado ? 'ativo' : ''}`;
  b.dataset.tooltip = 'Preços em moedas';
  b.setAttribute('aria-pressed', String(ligado));
  b.setAttribute('aria-label', 'Preços em moedas');
  b.innerHTML = '<i class="fa-solid fa-coins" aria-hidden="true"></i><span>Moedas</span>';
  b.addEventListener('click', ev => {
    ev.preventDefault();
    ev.stopPropagation();
    game.settings.set(MODULE_ID, CHAVE, !precosEmMoedas());
  });
  return b;
}

function aoRenderizar(app, html) {
  const raiz = html?.[0] ?? html;
  const janela = app?.element?.[0] ?? raiz;
  if (!janela?.matches?.('.t20-loja-troca')) return;
  // Botão: no grupo de exibição do rodapé, antes de lista/grade.
  const lugar = janela.querySelector('.tr-rodape .tr-exibicao');
  if (lugar && !lugar.querySelector('.t20l-alternar-moedas')) lugar.prepend(botaoAlternar());
  converterPrecos(janela);
}

export function registrarPrecosEmMoedas() {
  game.settings.register(MODULE_ID, CHAVE, {
    name: 'Preços em moedas',
    hint: 'Mostra os preços da troca com o Vendedor em moedas de ouro, prata e cobre, em vez de só tibares de prata. Vale só para você.',
    scope: 'client',
    config: false,
    type: Boolean,
    default: true,
    onChange: () => { for (const w of janelasDaLoja()) w.render(); },
  });
  Hooks.on('renderApplication', (app, html) => {
    try { aoRenderizar(app, html); }
    catch (err) { console.error(`${MODULE_ID} | Falha nos preços em moedas`, err); }
  });
}
