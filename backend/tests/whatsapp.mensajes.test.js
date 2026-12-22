const { firmar, firmaValida } = require('../src/modules/whatsapp/whatsapp.firma');
const { extraerMensajes, textoParaRasa, aMensajesWhatsApp } = require('../src/modules/whatsapp/whatsapp.mensajes');

describe('Firma HMAC de Meta', () => {
  const cuerpo = Buffer.from('{"object":"whatsapp_business_account"}');

  it('acepta la firma calculada con el App Secret', () => {
    expect(firmaValida(cuerpo, firmar(cuerpo, 'secreto'), 'secreto')).toBe(true);
  });

  it.each([
    ['otro secreto', firmar(cuerpo, 'otro')],
    ['sin prefijo sha256=', firmar(cuerpo, 'secreto').slice(7)],
    ['hex truncado', firmar(cuerpo, 'secreto').slice(0, -2)],
    ['cabecera ausente', undefined],
  ])('rechaza: %s', (_caso, cabecera) => {
    expect(firmaValida(cuerpo, cabecera, 'secreto')).toBe(false);
  });

  it('rechaza un cuerpo alterado después de firmar', () => {
    const firma = firmar(cuerpo, 'secreto');
    expect(firmaValida(Buffer.from('{"object":"otra cosa"}'), firma, 'secreto')).toBe(false);
  });
});

describe('extraerMensajes', () => {
  const notificacion = (value) => ({ object: 'whatsapp_business_account', entry: [{ changes: [{ field: 'messages', value }] }] });

  it('devuelve cada mensaje con el wa_id y el nombre de perfil', () => {
    const mensaje = { from: '59171234567', id: 'wamid.A', type: 'text', text: { body: 'hola' } };
    const resultado = extraerMensajes(notificacion({ contacts: [{ wa_id: '59171234567', profile: { name: 'Juan' } }], messages: [mensaje] }));
    expect(resultado).toEqual([{ waId: '59171234567', nombre: 'Juan', mensaje }]);
  });

  it('ignora avisos de estado, wa_id inválidos y notificaciones de otro tipo', () => {
    expect(extraerMensajes(notificacion({ statuses: [{ id: 'wamid.A', status: 'read' }] }))).toEqual([]);
    expect(extraerMensajes(notificacion({ messages: [{ from: '+591 7123', id: 'wamid.B', type: 'text' }] }))).toEqual([]);
    expect(extraerMensajes({ object: 'page', entry: [] })).toEqual([]);
    expect(extraerMensajes({ object: 'whatsapp_business_account', entry: 'no es una lista' })).toEqual([]);
  });
});

describe('textoParaRasa', () => {
  it('quita la "/" inicial del texto libre para que el cliente no pueda forzar un intent', () => {
    expect(textoParaRasa({ type: 'text', text: { body: '/cotizar_porton{"alto": "99"}' } })).toBe('cotizar_porton{"alto": "99"}');
    expect(textoParaRasa({ type: 'text', text: { body: '  4 x 2,20 ' } })).toBe('4 x 2,20');
  });

  it('reenvía el payload de los botones del bot', () => {
    const mensaje = { type: 'interactive', interactive: { type: 'button_reply', button_reply: { id: '/confirmar', title: 'Sí' } } };
    expect(textoParaRasa(mensaje)).toBe('/confirmar');
  });

  it('convierte la ubicación que envía el cliente en el intent compartir_ubicacion, con el lugar si eligió uno', () => {
    const pin = { type: 'location', location: { latitude: -17.78332912, longitude: -63.1821 } };
    expect(textoParaRasa(pin)).toBe('/compartir_ubicacion{"latitud":-17.783329,"longitud":-63.1821}');

    const lugar = { type: 'location', location: { latitude: -17.75, longitude: -63.17, name: 'Casa "Rosa"', address: 'Calle 1\n#23' } };
    const texto = textoParaRasa(lugar);
    expect(texto).toBe('/compartir_ubicacion{"latitud":-17.75,"longitud":-63.17,"direccion":"Casa \\"Rosa\\", Calle 1 #23"}');
    // Rasa lee las entidades del JSON: las comillas del lugar no lo rompen.
    expect(JSON.parse(texto.slice('/compartir_ubicacion'.length))).toEqual({ latitud: -17.75, longitud: -63.17, direccion: 'Casa "Rosa", Calle 1 #23' });
  });

  it('descarta una ubicación sin coordenadas válidas', () => {
    expect(textoParaRasa({ type: 'location', location: { latitude: '-17.7', longitude: -63.1 } })).toBeNull();
    expect(textoParaRasa({ type: 'location', location: { latitude: -95, longitude: -63.1 } })).toBeNull();
    expect(textoParaRasa({ type: 'location' })).toBeNull();
  });

  it('devuelve null para audio, imágenes y textos vacíos', () => {
    expect(textoParaRasa({ type: 'audio', audio: { id: '1' } })).toBeNull();
    expect(textoParaRasa({ type: 'text', text: { body: ' / ' } })).toBeNull();
  });
});

describe('aMensajesWhatsApp', () => {
  const botones = (n) => Array.from({ length: n }, (_, i) => ({ title: `Opción ${i + 1}`, payload: `/opcion_${i + 1}` }));

  it('texto simple', () => {
    expect(aMensajesWhatsApp([{ recipient_id: 'x', text: 'Hola' }])).toEqual([
      { type: 'text', text: { body: 'Hola', preview_url: false } },
    ]);
  });

  it('hasta 3 botones → botones de respuesta, con el título recortado a 20 caracteres', () => {
    const [mensaje] = aMensajesWhatsApp([{ text: '¿Confirma?', buttons: [{ title: 'Sí, son correctas', payload: '/confirmar' }, { title: 'Un título demasiado largo', payload: '/negar' }] }]);
    expect(mensaje.interactive.type).toBe('button');
    expect(mensaje.interactive.body.text).toBe('¿Confirma?');
    expect(mensaje.interactive.action.buttons).toEqual([
      { type: 'reply', reply: { id: '/confirmar', title: 'Sí, son correctas' } },
      { type: 'reply', reply: { id: '/negar', title: 'Un título demasiado…' } },
    ]);
  });

  it('de 4 a 10 botones → lista; más de 10 → texto con opciones numeradas', () => {
    const [lista] = aMensajesWhatsApp([{ text: 'Elija', buttons: botones(5) }]);
    expect(lista.interactive.type).toBe('list');
    expect(lista.interactive.action.sections[0].rows).toHaveLength(5);

    const [texto] = aMensajesWhatsApp([{ text: 'Elija', buttons: botones(11) }]);
    expect(texto.type).toBe('text');
    expect(texto.text.body).toMatch(/^Elija\n1\. Opción 1\n/);
  });

  it('tarjeta de un parque: foto de cabecera, texto y botones en un solo mensaje', () => {
    const botones = [
      { title: 'Cotizar este parque', payload: '/cotizar_parque{"parque": "MINI_KINDER"}' },
      { title: 'Ver otros parques', payload: '/consultar_parques' },
    ];
    const [tarjeta] = aMensajesWhatsApp([{ custom: { tarjeta: { imagen: 'https://ejemplo.bo/mini-1.jpg', texto: '*Parque Mini Kinder*', botones } } }]);
    expect(tarjeta).toEqual({
      type: 'interactive',
      interactive: {
        type: 'button',
        header: { type: 'image', image: { link: 'https://ejemplo.bo/mini-1.jpg' } },
        body: { text: '*Parque Mini Kinder*' },
        action: {
          buttons: [
            { type: 'reply', reply: { id: '/cotizar_parque{"parque": "MINI_KINDER"}', title: 'Cotizar este parque' } },
            { type: 'reply', reply: { id: '/consultar_parques', title: 'Ver otros parques' } },
          ],
        },
      },
    });
    // Sin foto (un parque sin fotos todavía): botones comunes. Sin botones: texto.
    const [sinFoto] = aMensajesWhatsApp([{ custom: { tarjeta: { imagen: null, texto: 'Parque', botones } } }]);
    expect(sinFoto.interactive.header).toBeUndefined();
    expect(aMensajesWhatsApp([{ custom: { tarjeta: { imagen: 'https://ejemplo.bo/x.jpg', texto: 'Parque', botones: [] } } }]))
      .toEqual([{ type: 'text', text: { body: 'Parque', preview_url: false } }]);
  });

  it('imágenes y respuestas sin contenido utilizable', () => {
    expect(aMensajesWhatsApp([{ image: 'https://ejemplo.bo/p.png' }])).toEqual([{ type: 'image', image: { link: 'https://ejemplo.bo/p.png' } }]);
    expect(aMensajesWhatsApp([{ custom: { algo: 1 } }])).toEqual([]);
    expect(aMensajesWhatsApp(undefined)).toEqual([]);
  });
});
