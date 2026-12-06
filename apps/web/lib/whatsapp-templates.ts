export type MetaTemplateComponent = Record<string, unknown>;
export type SyncedWhatsAppTemplate = {
  id: string; name: string; status: string; category: string; language: string;
  components: MetaTemplateComponent[]; parameter_format?: string | null;
  quality_score?: Record<string, unknown> | null; message_send_ttl_seconds?: number | null; last_updated_time?: string | null;
};
const asText = (value: unknown) => typeof value === 'string' ? value : '';
const asRecord = (value: unknown): Record<string, unknown> => value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : {};
export function templateParts(template: SyncedWhatsAppTemplate) {
  const header = template.components.find(item => asText(item.type).toUpperCase() === 'HEADER') ?? {};
  const body = template.components.find(item => asText(item.type).toUpperCase() === 'BODY') ?? {};
  const footer = template.components.find(item => asText(item.type).toUpperCase() === 'FOOTER') ?? {};
  const buttonsComponent = template.components.find(item => asText(item.type).toUpperCase() === 'BUTTONS') ?? {};
  const format = asText(header.format).toUpperCase();
  const buttons = Array.isArray(buttonsComponent.buttons) ? buttonsComponent.buttons.map(asRecord) : [];
  const texts = [asText(header.text), asText(body.text), asText(footer.text), ...buttons.map(button => asText(button.text) + ' ' + asText(button.url))];
  const variables = [...new Set(texts.flatMap(text => [...text.matchAll(/{{\\s*([a-zA-Z][a-zA-Z0-9_]*)\\s*}}/g)].map(match => match[1]!).filter(Boolean)))];
  const positional = texts.some(text => /{{\\s*\\d+\\s*}}/.test(text));
  return { headerType: format === 'IMAGE' ? 'image' : format === 'VIDEO' ? 'video' : format === 'DOCUMENT' ? 'document' : format === 'TEXT' ? 'text' : 'none', headerText: asText(header.text), bodyText: asText(body.text), footerText: asText(footer.text), buttons, variables, positional } as const;
}
export function buildMetaTemplateComponents(input: { template: SyncedWhatsAppTemplate; values: Record<string, string>; headerMediaUrl?: string | null }) {
  const { template, values } = input; const parts = templateParts(template);
  if (parts.positional) throw new Error('Este modelo usa variáveis posicionais. Recrie-o na Meta com variáveis nomeadas.');
  if (['image','video','document'].includes(parts.headerType) && !input.headerMediaUrl) throw new Error('Informe a mídia do cabeçalho exigida por este modelo.');
  const result: Array<Record<string, unknown>> = [];
  for (const component of template.components) {
    const type = asText(component.type).toUpperCase();
    if (type === 'HEADER') {
      if (parts.headerType === 'image') { result.push({ type: 'header', parameters: [{ type: 'image', image: { link: input.headerMediaUrl } }] }); continue; }
      if (parts.headerType === 'video') { result.push({ type: 'header', parameters: [{ type: 'video', video: { link: input.headerMediaUrl } }] }); continue; }
      if (parts.headerType === 'document') { result.push({ type: 'header', parameters: [{ type: 'document', document: { link: input.headerMediaUrl } }] }); continue; }
      const names = [...asText(component.text).matchAll(/{{\\s*([a-zA-Z][a-zA-Z0-9_]*)\\s*}}/g)].map(match => match[1]!);
      if (names.length) result.push({ type: 'header', parameters: names.map(name => { const value = values[name]; if (value === undefined || value === '') throw new Error('Preencha a variável {{' + name + '}}.'); return { type: 'text', parameter_name: name, text: value }; }) });
    }
    if (type === 'BODY') {
      const names = [...asText(component.text).matchAll(/{{\\s*([a-zA-Z][a-zA-Z0-9_]*)\\s*}}/g)].map(match => match[1]!);
      if (names.length) result.push({ type: 'body', parameters: names.map(name => { const value = values[name]; if (value === undefined || value === '') throw new Error('Preencha a variável {{' + name + '}}.'); return { type: 'text', parameter_name: name, text: value }; }) });
    }
    if (type === 'BUTTONS') {
      const buttons = Array.isArray(component.buttons) ? component.buttons.map(asRecord) : [];
      buttons.forEach((button,index) => { if (asText(button.type).toUpperCase() !== 'URL') return; const names = [...asText(button.url).matchAll(/{{\\s*([a-zA-Z][a-zA-Z0-9_]*)\\s*}}/g)].map(match => match[1]!); if (!names.length) return; const name = names[0]!; const value = values[name]; if (value === undefined || value === '') throw new Error('Preencha a variável {{' + name + '}} do botão.'); result.push({ type:'button', sub_type:'url', index:String(index), parameters:[{type:'text',text:value}] }); });
    }
  }
  return result;
}
export function renderTemplatePreview(template: SyncedWhatsAppTemplate, values: Record<string,string>) {
  let body = templateParts(template).bodyText;
  for (const [name,value] of Object.entries(values)) body = body.split('{{' + name + '}}').join(value || '{{' + name + '}}');
  return body;
}