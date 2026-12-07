import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabase/server';
import { createAdminClient } from '@/lib/supabase/admin';
import { dapiRequest, DapiError } from '@/lib/dapi';
import { templateParts, type SyncedWhatsAppTemplate } from '@/lib/whatsapp-templates';

export const dynamic = 'force-dynamic';
const MANAGER_ROLES = ['owner','admin','manager'];
type Connection = { id: string; provider_account_id: string; status: string; };
function records(payload: unknown): SyncedWhatsAppTemplate[] {
  const root = payload && typeof payload === 'object' ? payload as Record<string, unknown> : {};
  const data = root.data && typeof root.data === 'object' ? root.data as Record<string, unknown> : root;
  const list = Array.isArray(data.templates) ? data.templates : Array.isArray(data.data) ? data.data : [];
  return list.map(item => item as SyncedWhatsAppTemplate).filter(item => item && typeof item.id === 'string' && typeof item.name === 'string');
}
export async function GET(request: Request) {
  const supabase = (await createClient()) as any;
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return NextResponse.json({ error:'Faça login para continuar.' }, { status:401 });
  const organizationId = new URL(request.url).searchParams.get('organizationId') ?? '';
  if (!organizationId) return NextResponse.json({ error:'Empresa não informada.' }, { status:400 });
  const { data: membership } = await supabase.from('organization_memberships').select('role,status').eq('organization_id',organizationId).eq('user_id',auth.user.id).maybeSingle();
  if (!membership || membership.status !== 'active' || !MANAGER_ROLES.includes(membership.role)) return NextResponse.json({ error:'Sem permissão para sincronizar modelos.' }, { status:403 });
  const admin = createAdminClient();
  if (!admin) return NextResponse.json({ error:'Servidor sem credenciais do banco.' }, { status:503 });
  const { data: connection, error: connectionError } = await admin.from('channel_connections').select('id,provider_account_id,status').eq('organization_id',organizationId).eq('channel','whatsapp').maybeSingle() as {data:Connection|null;error:{message:string}|null};
  if (connectionError || !connection || connection.status !== 'connected' || !connection.provider_account_id) return NextResponse.json({ error:'Conecte o número oficial do WhatsApp para sincronizar os modelos.' }, { status:409 });
  try {
    const payload = await dapiRequest<unknown>(`/sessions/${encodeURIComponent(connection.provider_account_id)}/templates`);
    const templates = records(payload);
    const rows = templates.map(template => {
      const parts = templateParts(template);
      return { organization_id:organizationId, connection_id:connection.id, meta_template_id:template.id, name:template.name, language:template.language, category:template.category, status:template.status, parameter_format:template.parameter_format ?? null, header_type:parts.headerType, header_text:parts.headerText || null, body_text:parts.bodyText || null, footer_text:parts.footerText || null, variables:parts.variables, buttons:parts.buttons, components:template.components, quality_score:template.quality_score ?? null, validity_seconds:template.message_send_ttl_seconds ?? null, source_updated_at:template.last_updated_time ?? null, last_synced_at:new Date().toISOString(), deleted_at:null, updated_at:new Date().toISOString() };
    });
    if (rows.length) {
      const { error } = await admin.from('whatsapp_message_templates').upsert(rows,{onConflict:'organization_id,connection_id,name,language'});
      if (error) throw error;
    }
    const currentNames = templates.map(item => item.name);
    // O provedor pode devolver um catálogo vazio por engano (WABA errado, sessão
    // ainda sem templates, etc.). Sem nenhum nome pra comparar, a cláusula
    // `.not('name','in', ...)` fica de fora e o UPDATE abaixo apagaria (status
    // DELETED) todo o catálogo local já sincronizado. Por isso, só marcamos como
    // excluídos os modelos ausentes quando a Meta de fato devolveu algum modelo.
    if (currentNames.length) {
      const { error: staleError } = await admin.from('whatsapp_message_templates')
        .update({ deleted_at:new Date().toISOString(), status:'DELETED', last_synced_at:new Date().toISOString() })
        .eq('organization_id',organizationId).eq('connection_id',connection.id).is('deleted_at',null)
        .not('name','in',`(${currentNames.map(name => '"' + name.replace(/"/g,'') + '"').join(',')})`);
      if (staleError) throw staleError;
    }
    const { data: synced, error: readError } = await admin.from('whatsapp_message_templates').select('id,name,language,category,status,header_type,header_text,body_text,footer_text,variables,buttons,components,parameter_format,quality_score,validity_seconds,last_synced_at,deleted_at').eq('organization_id',organizationId).eq('connection_id',connection.id).order('category').order('name');
    if (readError) throw readError;
    return NextResponse.json({ success:true, templates:synced ?? [], syncedCount:rows.length });
  } catch (error) {
    const message = error instanceof DapiError ? error.message : error instanceof Error ? error.message : 'Não foi possível sincronizar os modelos.';
    return NextResponse.json({ error:message },{status:error instanceof DapiError ? error.status : 502});
  }
}