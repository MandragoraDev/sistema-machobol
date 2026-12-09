const { describirPedido } = require('../src/modules/pedidos/pedidos.descripcion');

describe('Descripción del pedido para los avisos al encargado', () => {
  const base = {
    producto: 'Portón Corredizo', ancho_m: '4.00', alto_m: '2.20', madera_especie: 'Cedro', madera_espesor_pulg: '1.0',
  };

  it('describe el portón con sus medidas y su madera', () => {
    expect(describirPedido({ ...base, adicionales: [] })).toBe('Portón Corredizo de 4,00 × 2,20 m en Cedro 1″');
  });

  it('un parque del catálogo se describe por su nombre (no tiene medidas ni madera)', () => {
    const parque = { producto: 'Parque Mini Kinder', ancho_m: null, alto_m: null, madera_especie: null, adicionales: [], fuera_ciudad: false };
    expect(describirPedido(parque)).toBe('Parque Mini Kinder');
  });

  it('agrega los accesorios (no los recargos) y si es fuera de la ciudad', () => {
    const adicionales = [
      { nombre: 'Motor corredizo', tipo_adicional: 'ACCESORIO' },
      { nombre: 'Cerradura eléctrica', tipo_adicional: 'ACCESORIO' },
      { nombre: 'Transporte y viáticos', tipo_adicional: 'RECARGO' },
    ];
    expect(describirPedido({ ...base, adicionales, fuera_ciudad: true }))
      .toBe('Portón Corredizo de 4,00 × 2,20 m en Cedro 1″, con motor corredizo y cerradura eléctrica, fuera de la ciudad');
  });
});
