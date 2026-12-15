/**
 * A tradução dos textos do fluxo pela IA da organização (fork do Giovane).
 *
 * Recebe os textos únicos (`textosParaTraduzir`) e devolve o dicionário
 * original → tradução. Em lotes, com a resposta conferida: lote que volta torto
 * (outra quantidade, JSON quebrado) é tentado uma vez de novo; texto cuja
 * tradução perdeu um `{{variável}}` ou um link fica no original e é avisado —
 * mensagem com variável quebrada sairia com "{{" para o cliente.
 *
 * Quem gera o texto é injetado (`gerar`): a rota passa o modelo do agente
 * padrão da organização; o teste passa um dublê.
 */
export type Gerador = (entrada: { system: string; prompt: string; maxOutputTokens: number }) => Promise<string>;

const TAMANHO_DO_LOTE = 40;

export const NOMES_DOS_IDIOMAS: Record<string, string> = {
  es: "espanhol (América Latina)",
  "es-ES": "espanhol da Espanha",
  en: "inglês (Estados Unidos)",
  "pt-PT": "português de Portugal",
  it: "italiano",
  fr: "francês",
  de: "alemão",
};

function marcas(t: string): string[] {
  return [...(t.match(/\{\{[^}]+\}\}/g) ?? []), ...(t.match(/https?:\/\/\S+/g) ?? [])];
}

/** A tradução manteve toda variável e link do original? */
export function preservouMarcas(original: string, traducao: string): boolean {
  return marcas(original).every((m) => traducao.includes(m));
}

function lerLista(texto: string): string[] | null {
  const ini = texto.indexOf("[");
  const fim = texto.lastIndexOf("]");
  if (ini < 0 || fim <= ini) return null;
  try {
    const v: unknown = JSON.parse(texto.slice(ini, fim + 1));
    return Array.isArray(v) && v.every((x) => typeof x === "string") ? (v as string[]) : null;
  } catch {
    return null;
  }
}

export async function traduzirTextos(
  gerar: Gerador,
  textos: readonly string[],
  idioma: string,
): Promise<{ traducoes: Map<string, string>; mantidos: string[] }> {
  const nome = NOMES_DOS_IDIOMAS[idioma] ?? idioma;
  const system =
    `Você traduz mensagens de vendas pelo WhatsApp do português do Brasil para ${nome}. ` +
    "Tom natural de conversa de vendas, como uma pessoa daquele país escreveria. " +
    "Regras: mantenha exatamente como estão tudo entre {{ e }}, links, emojis, quebras de linha e valores em dinheiro (já estão na moeda certa). " +
    "Não acrescente nem tire informação. Responda SÓ com uma lista JSON de textos, na mesma ordem e com a mesma quantidade da entrada.";
  const traducoes = new Map<string, string>();
  const mantidos: string[] = [];

  for (let i = 0; i < textos.length; i += TAMANHO_DO_LOTE) {
    const lote = textos.slice(i, i + TAMANHO_DO_LOTE);
    const prompt = JSON.stringify(lote);
    const maxOutputTokens = Math.min(16000, 400 + Math.ceil(prompt.length * 1.2));
    let saida: string[] | null = null;
    for (let tentativa = 0; tentativa < 2 && !saida; tentativa++) {
      const lista = lerLista(await gerar({ system, prompt, maxOutputTokens }));
      if (lista && lista.length === lote.length) saida = lista;
    }
    if (!saida) throw new Error("a IA não devolveu a tradução no formato pedido");
    lote.forEach((original, j) => {
      const t = saida![j]!.trim();
      if (t && preservouMarcas(original, t)) traducoes.set(original, t);
      else mantidos.push(original);
    });
  }
  return { traducoes, mantidos };
}
