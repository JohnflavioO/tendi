/**
 * Depoimentos de clientes REAIS para a página inicial (prova social).
 *
 * Só entra aqui o que um cliente de verdade disse e autorizou publicar: nome, tipo de negócio
 * e cidade conferidos. Enquanto a lista estiver vazia, a seção não aparece no site.
 * Nunca invente depoimentos nem use dados de exemplo nesta lista.
 */
export type Testimonial = {
  /** Nome como o cliente autorizou (ex.: "Carla Souza"). */
  name: string;
  /** Empresa e tipo de negócio (ex.: "Barbearia do Zé · barbearia"). */
  business: string;
  /** Cidade/UF, opcional. */
  city?: string;
  /** Fala do cliente, sem edição de sentido. */
  quote: string;
  /** Resultado concreto informado pelo cliente, opcional (ex.: "40% menos faltas"). */
  result?: string;
};

export const testimonials: Testimonial[] = [];
