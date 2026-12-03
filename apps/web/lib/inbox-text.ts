/** Ajustes de leitura das mensagens no Inbox (funções puras, testáveis). */

/** Tira do fim do texto as linhas que repetem os botões ("Start", "1. Start"). */
export function withoutOptionLines(text: string, buttons: string[]): string {
  const titles = new Set(buttons.map(title => title.trim().toLowerCase()));
  const lines = text.split('\n');
  while (lines.length) {
    const last = lines[lines.length - 1]!.replace(/^\s*(?:\d+[.)-]|[-•*])\s+/, '').trim().toLowerCase();
    if (last && !titles.has(last)) break;
    lines.pop();
  }
  return lines.join('\n').trim() || text;
}

/** Mensagem longa em blocos menores: separa nos parágrafos e, sem parágrafos, a cada 2 frases (passando de ~220 caracteres). */
export function textBlocks(text: string): string[] {
  const paragraphs = text.split(/\n{2,}/).map(part => part.trim()).filter(Boolean);
  if (paragraphs.length > 1 || text.length <= 220 || text.includes('\n')) return paragraphs.length ? paragraphs : [text];
  const sentences = text.match(/[^.!?]+[.!?]+(?:\s+|$)|[^.!?]+$/g)?.map(sentence => sentence.trim()).filter(Boolean) ?? [text];
  const blocks: string[] = [];
  for (let i = 0; i < sentences.length; i += 2) blocks.push(sentences.slice(i, i + 2).join(' '));
  return blocks;
}
