export type TemplateLibraryEntry = {
  name: string;
  category: 'UTILITY' | 'MARKETING';
  language: 'pt_BR';
  description: string;
  headerType: 'NONE' | 'IMAGE';
  body: string;
  footer?: string;
  buttons: Array<{ type: 'QUICK_REPLY' | 'URL'; text: string; url?: string }>;
  variables: string[];
  notes: string;
};

export const WHATSAPP_TEMPLATE_LIBRARY: Record<string, { label: string; description: string; templates: TemplateLibraryEntry[] }> = {
  barbearia: {
    label: 'Barbearia',
    description: 'Agendamentos, confirmação e relacionamento com clientes da barbearia.',
    templates: [
      { name:'lembrete_agendamento',category:'UTILITY',language:'pt_BR',description:'Lembrete de horário já agendado.',headerType:'NONE',body:'Olá, {{nome_cliente}}! Passando para lembrar do seu horário na {{nome_empresa}} em {{data_hora}}. Serviço: {{servico}}. Se precisar ajustar, fale com nossa equipe.',footer:'Mensagem de serviço referente a um agendamento existente.',buttons:[{type:'QUICK_REPLY',text:'Confirmar presença'},{type:'QUICK_REPLY',text:'Quero remarcar'}],variables:['nome_cliente','nome_empresa','data_hora','servico'],notes:'Use apenas para agendamento já registrado.'},
      { name:'confirmacao_agendamento',category:'UTILITY',language:'pt_BR',description:'Confirmação de agendamento criado.',headerType:'NONE',body:'Seu horário está confirmado, {{nome_cliente}}! {{nome_empresa}} espera você em {{data_hora}} para {{servico}}.',footer:'Confirmação do seu agendamento.',buttons:[{type:'QUICK_REPLY',text:'Confirmar'},{type:'QUICK_REPLY',text:'Falar com a equipe'}],variables:['nome_cliente','nome_empresa','data_hora','servico'],notes:'Enviar após a criação do agendamento.'},
      { name:'campanha_retorno_barbearia',category:'MARKETING',language:'pt_BR',description:'Convite para voltar à barbearia.',headerType:'NONE',body:'Olá, {{nome_cliente}}! Faz um tempo desde seu último atendimento na {{nome_empresa}}. Temos novidades para você: {{novidade}}. Quer conferir?',footer:'Você pode parar de receber ofertas quando quiser.',buttons:[{type:'QUICK_REPLY',text:'Quero saber mais'},{type:'QUICK_REPLY',text:'Não receber mais'}],variables:['nome_cliente','nome_empresa','novidade'],notes:'Enviar somente a contatos com consentimento específico de marketing.'},
    ],
  },
  salao: {
    label: 'Salão de beleza',
    description: 'Lembretes de serviços, confirmação e campanhas para clientes do salão.',
    templates: [
      { name:'lembrete_agendamento',category:'UTILITY',language:'pt_BR',description:'Lembrete de um serviço já reservado.',headerType:'NONE',body:'Oi, {{nome_cliente}}! Seu horário na {{nome_empresa}} está reservado para {{data_hora}}. Serviço: {{servico}}. Estamos esperando por você!',footer:'Aviso sobre seu agendamento.',buttons:[{type:'QUICK_REPLY',text:'Confirmar'},{type:'QUICK_REPLY',text:'Remarcar'}],variables:['nome_cliente','nome_empresa','data_hora','servico'],notes:'Use apenas para agendamentos existentes.'},
      { name:'confirmacao_agendamento',category:'UTILITY',language:'pt_BR',description:'Confirmação de reserva.',headerType:'NONE',body:'Agendamento confirmado, {{nome_cliente}}! Seu atendimento de {{servico}} na {{nome_empresa}} será em {{data_hora}}.',footer:'Guarde esta mensagem para consultar seu horário.',buttons:[{type:'QUICK_REPLY',text:'Adicionar à agenda'},{type:'QUICK_REPLY',text:'Falar com a equipe'}],variables:['nome_cliente','servico','nome_empresa','data_hora'],notes:'Mensagem transacional após reserva.'},
      { name:'campanha_novidades_salao',category:'MARKETING',language:'pt_BR',description:'Divulgação de novidades do salão.',headerType:'IMAGE',body:'{{nome_cliente}}, chegou novidade na {{nome_empresa}}! {{descricao_novidade}}. Quer conhecer?',footer:'Não deseja mais receber ofertas? Toque em Não receber mais.',buttons:[{type:'QUICK_REPLY',text:'Quero conhecer'},{type:'QUICK_REPLY',text:'Não receber mais'}],variables:['nome_cliente','nome_empresa','descricao_novidade'],notes:'Use uma imagem de campanha e envie somente com opt-in de marketing.'},
    ],
  },
  clinica: {
    label: 'Clínica',
    description: 'Comunicação transacional, confirmação e campanhas autorizadas para clínicas.',
    templates: [
      { name:'lembrete_agendamento',category:'UTILITY',language:'pt_BR',description:'Lembrete de consulta já marcada.',headerType:'NONE',body:'Olá, {{nome_cliente}}. Este é um lembrete da consulta na {{nome_empresa}} em {{data_hora}}. Especialidade: {{servico}}. Em caso de necessidade, entre em contato com nossa equipe.',footer:'Mensagem relacionada a uma consulta agendada.',buttons:[{type:'QUICK_REPLY',text:'Confirmar consulta'},{type:'QUICK_REPLY',text:'Solicitar contato'}],variables:['nome_cliente','nome_empresa','data_hora','servico'],notes:'Não incluir informação clínica sensível no modelo.'},
      { name:'confirmacao_agendamento',category:'UTILITY',language:'pt_BR',description:'Confirmação de consulta.',headerType:'NONE',body:'Sua consulta está confirmada, {{nome_cliente}}. A equipe da {{nome_empresa}} aguarda você em {{data_hora}}.',footer:'Confirmação do horário solicitado.',buttons:[{type:'QUICK_REPLY',text:'Confirmar'},{type:'QUICK_REPLY',text:'Preciso remarcar'}],variables:['nome_cliente','nome_empresa','data_hora'],notes:'Conteúdo estritamente transacional.'},
      { name:'campanha_informativa_clinica',category:'MARKETING',language:'pt_BR',description:'Divulgação de serviço ou ação informativa.',headerType:'IMAGE',body:'Olá, {{nome_cliente}}! A {{nome_empresa}} preparou uma informação que pode interessar a você: {{descricao}}. Saiba mais com nossa equipe.',footer:'Para não receber mais campanhas, toque em Não receber mais.',buttons:[{type:'QUICK_REPLY',text:'Saiba mais'},{type:'QUICK_REPLY',text:'Não receber mais'}],variables:['nome_cliente','nome_empresa','descricao'],notes:'Não usar para segmentar por diagnóstico ou condição de saúde. Exige consentimento de marketing.'},
    ],
  },
  geral: {
    label: 'Loja / empresa em geral',
    description: 'Modelos transacionais e divulgação de campanhas para empresas de diferentes segmentos.',
    templates: [
      { name:'boas_vindas_cliente',category:'UTILITY',language:'pt_BR',description:'Mensagem de boas-vindas após ação do cliente.',headerType:'NONE',body:'Olá, {{nome_cliente}}! Seja bem-vindo à {{nome_empresa}}. Estamos à disposição para ajudar com seu atendimento.',footer:'Atendimento {{nome_empresa}}.',buttons:[{type:'QUICK_REPLY',text:'Falar com a equipe'}],variables:['nome_cliente','nome_empresa'],notes:'Ajuste o gatilho ao contexto aprovado pela Meta.'},
      { name:'lembrete_pedido_servico',category:'UTILITY',language:'pt_BR',description:'Atualização transacional de um pedido ou serviço.',headerType:'NONE',body:'Olá, {{nome_cliente}}. Temos uma atualização sobre {{referencia}} na {{nome_empresa}}: {{atualizacao}}.',footer:'Mensagem relacionada à sua solicitação.',buttons:[{type:'QUICK_REPLY',text:'Falar com atendimento'}],variables:['nome_cliente','referencia','nome_empresa','atualizacao'],notes:'Use somente quando houver solicitação ou pedido existente.'},
      { name:'campanha_empresa',category:'MARKETING',language:'pt_BR',description:'Divulgação de oferta ou novidade.',headerType:'IMAGE',body:'Olá, {{nome_cliente}}! A {{nome_empresa}} tem uma novidade: {{novidade}}. Confira os detalhes e fale com nossa equipe.',footer:'Para parar de receber ofertas, toque em Não receber mais.',buttons:[{type:'QUICK_REPLY',text:'Ver novidade'},{type:'QUICK_REPLY',text:'Não receber mais'}],variables:['nome_cliente','nome_empresa','novidade'],notes:'Somente para contatos com consentimento específico de marketing.'},
    ],
  },
};
