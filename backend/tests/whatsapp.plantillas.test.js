const {
  PLANTILLAS, ventanaAbierta, aParametro, mensajeDePlantilla, textoVisible,
} = require('../src/modules/whatsapp/whatsapp.plantillas');
const { extraerFallos } = require('../src/modules/whatsapp/whatsapp.mensajes');

const HORA = 60 * 60 * 1000;

describe('Ventana de 24 h de WhatsApp', () => {
  const ahora = new Date('2026-11-26T12:00:00Z');
  const hace = (horas) => new Date(ahora.getTime() - horas * HORA);

  it('está abierta si el cliente escribió hace menos de 24 h (con 15 min de margen)', () => {
    expect(ventanaAbierta(hace(0), ahora)).toBe(true);
    expect(ventanaAbierta(hace(23.5), ahora)).toBe(true);
    expect(ventanaAbierta(hace(23.8), ahora)).toBe(false);
    expect(ventanaAbierta(hace(30), ahora)).toBe(false);
  });

  it('está cerrada si el cliente nunca escribió', () => {
    expect(ventanaAbierta(null, ahora)).toBe(false);
    expect(ventanaAbierta(undefined, ahora)).toBe(false);
  });
});

describe('Plantillas aprobadas', () => {
  it('los parámetros quedan en una sola línea, sin espacios repetidos y con un largo máximo', () => {
    expect(aParametro('Pedido X.\nPrefiere:\t jueves     18:00. ')).toBe('Pedido X. Prefiere: jueves 18:00.');
    const largo = aParametro('a'.repeat(2000));
    expect(largo).toHaveLength(800);
    expect(largo.endsWith('…')).toBe(true);
  });

  it('arma el mensaje de la Cloud API con el nombre, el idioma y los parámetros en orden', () => {
    expect(mensajeDePlantilla(PLANTILLAS.NOVEDAD_PEDIDO, ['MCH-2026-0001', 'Su pedido\nestá en camino.'])).toEqual({
      type: 'template',
      template: {
        name: 'machobol_novedad_pedido',
        language: { code: 'es' },
        components: [{
          type: 'body',
          parameters: [{ type: 'text', text: 'MCH-2026-0001' }, { type: 'text', text: 'Su pedido está en camino.' }],
        }],
      },
    });
  });

  it('con botones de respuesta rápida, fija el payload que llega al tocar cada uno', () => {
    const mensaje = mensajeDePlantilla(PLANTILLAS.COTIZACION_LISTA, ['MCH-2026-0007', 'Portón. Precio: 23.500,00 Bs.'], [
      '/ver_cotizacion{"codigo_pedido":"MCH-2026-0007"}', '/hablar_con_asesor',
    ]);
    expect(mensaje.template.components.slice(1)).toEqual([
      { type: 'button', sub_type: 'quick_reply', index: '0', parameters: [{ type: 'payload', payload: '/ver_cotizacion{"codigo_pedido":"MCH-2026-0007"}' }] },
      { type: 'button', sub_type: 'quick_reply', index: '1', parameters: [{ type: 'payload', payload: '/hablar_con_asesor' }] },
    ]);
    expect(textoVisible(mensaje)).toBe('Hola, le escribimos de MACHOBOL: la cotización de su pedido MCH-2026-0007 está lista.\n\n'
      + 'Portón. Precio: 23.500,00 Bs.\n\nToque «Ver proforma» para recibirla en PDF y agendar una reunión con un asesor.');
    // Los títulos de los botones de una plantilla tienen como máximo 25 caracteres.
    expect(PLANTILLAS.COTIZACION_LISTA.botones.every((b) => b.length <= 25)).toBe(true);
  });

  it('muestra el texto que ve el destinatario, de una plantilla o de un mensaje de texto', () => {
    const aviso = mensajeDePlantilla(PLANTILLAS.AVISO_ENCARGADO, ['⚠️ Stock bajo', 'Cedro 1″ quedó con 5,32 m².']);
    expect(textoVisible(aviso)).toBe(
      'Aviso del sistema MACHOBOL: ⚠️ Stock bajo.\n\nCedro 1″ quedó con 5,32 m².\n\nPuede ver el detalle en el panel de administración.',
    );
    expect(textoVisible({ type: 'text', text: { body: 'hola' } })).toBe('hola');
    expect(textoVisible({ type: 'template', template: { name: 'otra', components: [] } })).toBeNull();
  });

  it('cumplen las reglas de Meta: no empiezan ni terminan con una variable, y los ejemplos cubren cada una', () => {
    for (const plantilla of Object.values(PLANTILLAS)) {
      expect(plantilla.nombre).toMatch(/^[a-z0-9_]+$/);
      expect(plantilla.cuerpo).not.toMatch(/^\{\{|\}\}$/);
      const variables = plantilla.cuerpo.match(/\{\{\d+\}\}/g);
      expect(variables).toEqual(variables.map((_, i) => `{{${i + 1}}}`));
      expect(plantilla.ejemplo).toHaveLength(variables.length);
    }
  });
});

describe('Mensajes que Meta no pudo entregar', () => {
  const notificacion = (statuses) => ({
    object: 'whatsapp_business_account',
    entry: [{ changes: [{ field: 'messages', value: { statuses } }] }],
  });

  it('extrae el destinatario y el motivo de cada estado "failed"', () => {
    const fallos = extraerFallos(notificacion([
      { id: 'wamid.1', status: 'delivered', recipient_id: '59170000001' },
      {
        id: 'wamid.2',
        status: 'failed',
        recipient_id: '59170000002',
        errors: [{ code: 131047, title: 'Re-engagement message', error_data: { details: 'Message failed to send because more than 24 hours have passed' } }],
      },
    ]));
    expect(fallos).toEqual([{
      waId: '59170000002',
      waMessageId: 'wamid.2',
      errores: [{ codigo: 131047, titulo: 'Re-engagement message', detalle: 'Message failed to send because more than 24 hours have passed' }],
    }]);
  });

  it('ignora notificaciones ajenas o mal formadas', () => {
    expect(extraerFallos({ object: 'page' })).toEqual([]);
    expect(extraerFallos(notificacion(undefined))).toEqual([]);
    expect(extraerFallos(null)).toEqual([]);
  });
});
