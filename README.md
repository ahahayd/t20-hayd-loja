[![Apoie no Ko-fi](https://img.shields.io/badge/Apoie_no_Ko--fi-FF5E5B?style=for-the-badge&logo=kofi&logoColor=white)](https://ko-fi.com/haydgi)

# T20 Hayd Loja

Loja integrada para o sistema **Tormenta20** no FoundryVTT: um botão na ficha do personagem abre a vitrine com itens de compêndios, do mundo e individuais, com compra e venda descontando as moedas automaticamente.

<p align="center">
  <img src="assets/screenshots/loja-vitrine.png" alt="Vitrine da loja" width="800">
</p>

## Requisitos

- FoundryVTT **v13** ou **v14**
- Sistema **Tormenta20** (1.5 no Foundry v13, 1.6 no Foundry v14)
- *(Opcional)* **t20-hayd-ui** — a loja herda o tema e a cor de destaque quando ativo

## Instalação

Em *Configurar → Módulos Complementares → Instalar Módulo*, cole a URL do manifesto:

```
https://github.com/ahahayd/t20-hayd-loja/releases/latest/download/module.json
```

## Como usar

### Comprar

Abra a ficha do personagem e clique em **Loja** no topo da janela. Busque ou filtre o item desejado e clique em **Comprar** — o preço é descontado das moedas (TC, T$, TO) e o item entra no inventário. Uma barra de percentual permite ajustar o valor da compra de 10% a 200% do preço, para pechinchas e mercadores gananciosos. Sem saldo suficiente, a compra é bloqueada.

Também é possível comprar magias, como pergaminho (versão padrão) ou poção (com aprimoramentos escolhidos na hora).

<p align="center">
  <img src="assets/screenshots/loja-carrinho.png" alt="Carrinho de compras" width="400">
  <img src="assets/screenshots/loja-aprimorar.png" alt="Itens superiores e encantados" width="400">
</p>

### Planejar construção

Marque **Planejar construção** na loja para montar uma lista de itens a fabricar. Enquanto a opção estiver marcada, a vitrine só constrói: o martelo de cada item ou magia manda para a lista, e a janela soma o custo, o tempo de trabalho e os testes de Ofício.

Cada item da lista tem seu teste, CD, fração do preço, tempo e redução de tempo, além de "Gasta tempo?" e do –5 para fazer mais unidades no mesmo tempo. A janela sugere esses valores pela categoria do item, e poções e pergaminhos calculam a CD pelo custo em PM. Dali mesmo dá para aprimorar ou encantar um item que já existe.

Ao concluir, os testes são rolados, o dinheiro é descontado, os itens entram no inventário e sai um cartão só no chat. A lista recomeça vazia, e o que falhou fica no relatório. A aba **Preferências** guarda, por ficha, os padrões de cada categoria e outras opções.

### Vender

Na aba de venda, escolha itens do próprio inventário e o percentual do preço a receber. Itens de poder e habilidades não aparecem na lista — só o que faz sentido vender.

### Troco realista

Ligado por padrão. Segue a economia de Arton, em que o dia a dia é em prata: negócios abaixo do limiar do Mestre (padrão 1000 TP) são pagos com prata e cobre, e o ouro só entra se faltar prata. A partir do limiar, paga-se com ouro primeiro. O troco, e o que se recebe numa venda, sai com o menor número de moedas permitido para o porte do negócio. O valor cobrado é sempre o mesmo; só mudam as moedas que trocam de mão. O chat mostra **como foi pago** e o troco recebido.

Desligado, a carteira é reorganizada a cada compra.

### Monitor de dinheiro (Mestre)

Opcionalmente, mudanças de dinheiro nas fichas são anunciadas no chat em cards com o delta de cada moeda; alterações em sequência são agrupadas em uma única mensagem. As próprias transações da loja não geram aviso duplicado.

### Fontes da loja (Mestre)

Em *Configurar → Configurações → T20 Hayd Loja → Configurar Fontes da Loja*: incluir os compêndios do sistema, os itens do mundo, compêndios adicionais e itens individuais por UUID.

## Detalhes adicionais

- Mensagens de compra no chat são opcionais e podem ser sussurradas apenas ao Mestre.
- O campo de platina (TL) só aparece quando a regra de platina está habilitada no mundo.

---

## Para macros e outros módulos

```js
const loja = game.modules.get("t20-hayd-loja").api;

loja.abrirLoja(ator);                 // abre a loja para o personagem
loja.abrirConstrucao(ator);           // abre a loja já em "Planejar construção"
loja.abrirConstrucao(ator, { dias: 30, nome: "Inverno" }); // idem, mostrando quantos dias de trabalho há
loja.abrirLojaDoMercador(mercador);   // abre a loja de um Comércio
loja.ehMercador(ator);                // o ator é um Comércio?
```

## ❤️ Apoio e Comissões

Este módulo é totalmente gratuito. Se você gosta de usá-lo e quiser apoiar seu desenvolvimento, qualquer contribuição é muito bem-vinda!

### ☕ Ko-fi

Você pode apoiar meu trabalho pelo Ko-fi:

[![Apoie no Ko-fi](https://img.shields.io/badge/Apoie_no_Ko--fi-FF5E5B?style=for-the-badge&logo=kofi&logoColor=white)](https://ko-fi.com/haydgi)

### 🇧🇷 Pix

Se preferir, você também pode apoiar diretamente via Pix.

**Chave Pix aleatória:**

`a8baae96-f4d1-48a5-af25-45bf419fb0fb`

<p align="center">
  <img src="assets/qrcode.png" alt="QR Code Pix" width="220">
</p>

### 🛠️ Comissões

Aceito comissões para desenvolvimento de **módulos personalizados para Foundry VTT**, para Tormenta20 e vários outros sistemas.

Também aceito comissões de **mesas de RPG**, conduzindo sua campanha ou one-shot como mestre.

Se tiver interesse em contratar uma comissão, ou quiser mandar um pedido ou sugestão de funcionalidade, fale comigo direto pelo Discord `xddyahaha`.

<p align="center">
  <sub>Todo apoio é opcional e ajuda a continuar desenvolvendo e mantendo meus módulos para Foundry VTT. ❤️</sub>
</p>

## Aviso

Módulo não oficial, criado por fã, sem afiliação com a Jambô Editora ou com os autores de Tormenta20.
