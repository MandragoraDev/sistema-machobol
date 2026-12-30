# MACHOBOL: estado final del sistema para actualizar el documento del proyecto de grado

**Fecha de corte:** 28 de diciembre de 2026.

Este documento reúne **todos los cambios** hechos desde el diseño original del proyecto, ya consolidados: cada
sección describe cómo funciona el sistema **hoy**, sin los pasos intermedios que después se reemplazaron. Las
secciones están ordenadas por tema del documento, y cada una empieza con **«Qué reemplaza»**: lo que el documento
dice hoy y deja de ser cierto.

Todas las cifras están verificadas sobre el código, las pruebas y la base de producción el 28 de diciembre.

---

## 1. Cifras finales del sistema

| Concepto | Cifra |
|---|---|
| Tablas del sistema | 19 (Supabase muestra 20, porque cuenta `pgmigrations`, la tabla de control de las migraciones) |
| Migraciones versionadas | 18 |
| Tipos enumerados | 9 |
| Estados del pedido | 9 |
| Fases de producción | 11 |
| Productos | 11: 3 tipos de portón (por m²) y 8 parques infantiles (precio fijo) |
| Diseños de portón con foto | 5: 2 corredizos, 2 batientes y 1 elevadizo |
| Materiales en inventario | 12 activos: 10 maderas, el aluminio y el cuchi (solo parques) |
| Accesorios | 3, sin precio fijo: motor corredizo, motor batiente y puerta de ingreso peatonal |
| Avisos al encargado por WhatsApp | 6 tipos |
| Plantillas de WhatsApp | 3 |
| Pantallas del panel | 10 |
| Intenciones del asistente (NLU) | 20, con 566 ejemplos de entrenamiento |
| F1 ponderado (validación cruzada de 5 particiones) | intenciones 0,892 y entidades 0,901 (mínimo exigido: 0,85) |
| Pruebas automatizadas del backend | 250 en 22 suites, todas aprobadas |
| Pruebas automatizadas del asistente | 114, todas aprobadas |
| Casos de prueba de aceptación (UAT) | 48 |
| Contenedores en producción | 5 |

---

## 2. Proceso de venta

**Afecta a:** requisitos, alcance, casos de uso, diagramas de actividades y de estados, reglas del negocio.

**Qué reemplaza:**
- El asistente **ya no cobra**: no hay reserva ni pago por QR desde el chat.
- El asistente **ya no pone precio a los portones**: lo propone la encargada de ventas.
- El asistente **ya no pregunta la madera** de un portón. Los accesorios sí: uno, los dos o ninguno, sin precio.
- Se eliminó el **recargo fijo de 150 Bs** por instalación fuera de la ciudad.
- Los accesorios **ya no tienen precio fijo**.

**Por qué:**
- En Bolivia el precio final se negocia en persona.
- El dueño quiere revisar cada portón antes de dar un precio, y que el cliente no sepa si hay poco stock de madera.
- El costo de los accesorios varía («eso igual varía», 27 de diciembre).
- La integración con bancos o pasarelas de pago queda como trabajo futuro.

### 2.1 Portones

1. **Tipo:** el cliente elige corredizo, batiente o **elevadizo de paneles**, con una línea que explica cada uno.
2. **Diseño:** el asistente envía hasta 3 tarjetas con foto de los diseños de ese tipo, y la opción «Otro diseño».
3. **Medidas referenciales:** ancho y alto, que el asistente confirma. Las finales se confirman con el asesor.
4. **Accesorios:** el asistente pregunta si quiere motor, puerta de ingreso, los dos o ninguno, con botones y sin
   precios. Solo ofrece los del catálogo para ese tipo de portón: el elevadizo, solo la puerta de ingreso.
5. **Ubicación:** el cliente comparte su ubicación desde WhatsApp (📎 → Ubicación) o escribe la dirección. Con ella, la
   encargada incluye el traslado en el precio.
6. **Solicitud:** el asistente resume lo pedido y avisa que la encargada de ventas le enviará la proforma con su
   propuesta **en menos de 24 horas**. El pedido queda en **Cotización solicitada**, con los accesorios elegidos, y el
   encargado recibe un aviso.
7. **Ventas arma la propuesta** en el panel:
   - ve la foto del diseño, las medidas, la ubicación con enlace a Google Maps y lo que mencionó el cliente;
   - elige el **material**: solo los que tienen precio por m² para ese tipo de portón, y solo los del material del
     diseño si el diseño lo fija (un diseño de aluminio, solo aluminio). Si el stock no alcanza, se le avisa;
   - corrige las medidas si ya las conversó con el cliente;
   - ve marcados los **accesorios** que eligió el cliente y puede cambiarlos. No tienen precio: su costo lo incluye en
     el precio que cotiza;
   - ve un **precio sugerido interno** (área × precio por m² del material) y puede usarlo;
   - escribe el **precio** y el **detalle de la propuesta** (hasta 1.000 caracteres: qué incluye, garantía,
     alternativas) y la envía.
8. **El cliente recibe** el precio, el detalle y la proforma en PDF, con los botones «Sí, agendar», «Tengo dudas» y
   «Ahora no».
9. Desde ahí sigue el flujo común (sección 2.3).

**Si el cliente nombra una madera** («de tajibo»), el asistente no la pregunta ni la valida. La anota para Ventas («Lo
anoto para nuestra encargada de ventas…») y sigue con la solicitud. Lo anotado llega a la ficha del pedido como
observación y en el aviso al encargado. **Los accesorios solo cuentan como respuesta a su pregunta:** si el cliente
nombra uno antes («con motor»), el asistente le dice que se lo pregunta en un momento, y una palabra suelta como
«puerta» en «3 por 3 es mi puerta» no agrega nada. Después de responder puede sumar otro («y también la puerta») y el
asistente lo confirma.

**Los accesorios se preguntan otra vez desde el 28 de diciembre.** El 23 se había quitado la pregunta; en las pruebas
del asistente se vio que el cliente no tenía cómo elegirlos.

### 2.2 Parques infantiles

- Se venden desde un **catálogo de precio fijo, con fotos** (sección 3.2). No pasan por Ventas para el precio.
- El cliente pulsa **Ver parques** o lo escribe («quiero un parque para el kinder»), y elige la **gama**: Gama Kinder,
  Estándar / Especial o Parques municipales.
- Llega una **tarjeta por cada modelo** de esa gama, con su foto, nombre y precio y los botones **Cotizar este
  parque**, **Más fotos** y **Otras gamas**. También entiende el modelo escrito («y el municipal?»).
- Se muestran por gama y no los 8 juntos porque WhatsApp limita los mensajes seguidos a un mismo cliente (del orden de
  uno cada 6 segundos). Ocho fotos de golpe harían fallar las respuestas siguientes (error 131056 de Meta). Por gama,
  cada paso envía como máximo 4 tarjetas.
- Al cotizar se crea el pedido y llega la proforma en PDF.
- Los parques con accesorios de fibra y los miradores no están en el catálogo: los cotiza un asesor.

### 2.3 Flujo común: reunión, anticipo, producción e instalación

1. El cliente acepta y **solicita una reunión con un asesor**, indicando el día y la hora que prefiere.
2. El asesor (Ventas o Admin) **agenda la reunión** en el panel, y el cliente recibe la confirmación por WhatsApp.
3. En la reunión se acuerdan en persona el **precio final** y los pagos.
4. El Admin registra cada pago: QR del negocio, efectivo, transferencia o cheque.
5. Con un **anticipo de al menos el 50 %**, que es editable, se inicia la producción. Si en la reunión se acuerda otro
   monto, el Admin puede iniciarla igual escribiendo el motivo, que queda en el historial con lo pagado.
6. Al iniciar la producción de un portón se **descuenta del inventario la madera que eligió Ventas** (sección 4).
7. El pedido avanza por las 11 fases.
8. El **saldo se paga al instalar**: el sistema no deja cerrar un pedido como entregado mientras quede saldo.

Las instalaciones a 45 minutos o más de la ciudad tienen un costo de traslado que se acuerda en la reunión.

### 2.4 Estados del pedido (9)

| Estado | Significado |
|---|---|
| Cotización solicitada | Un portón pedido por WhatsApp que espera la propuesta de Ventas |
| Cotizado | Cotización emitida: la propuesta de Ventas (portón) o el precio de catálogo (parque) |
| Reunión solicitada | El cliente aceptó y pidió una reunión |
| Reunión agendada | El asesor fijó la fecha de la reunión |
| Revisión de stock | Producción aprobada, pero falta madera para empezar |
| En producción | Producción iniciada y madera descontada; avanza por las fases 1 a 10 |
| En ruta / instalación | Despachado del taller (fase 11) |
| Entregado / instalado | Instalación terminada y saldo pagado |
| Cancelado | Pedido anulado por el Admin (sección 6) |

**Fases de producción (11):** aserradero, secado, cepillado, corte y dimensionado, armado de estructura, lijado,
tratamiento / inmunizado, acabado, montaje de herrajes y accesorios, control de calidad y despacho, instalación.

### 2.5 Reglas que hace cumplir el sistema

- **Pagos inmutables:** no se borran ni se editan; solo se anulan con un motivo, y la anulación queda registrada.
- **Historial inmutable:** cada cambio de estado, de fase y de precio queda en el historial del pedido, con el usuario,
  la fecha y el motivo. Lo registra un trigger de la base de datos.
- **Antes de la propuesta de Ventas:** una solicitud de portón no tiene proforma, ni pagos, ni precio acordado (la API
  responde 409).
- **Propuesta válida:** se rechaza (400) si el material no tiene precio para ese tipo de portón, si no corresponde al
  material del diseño, si un accesorio no es compatible o si una medida queda fuera de 0,30 a 20 m. Un portón
  cotizado siempre tiene material y precio por m²: lo exige una restricción de la base de datos.
- **Validez de la cotización:** 15 días, desde que Ventas la envió.
- **Concurrencia optimista:** la ficha envía el estado que mostraba. Si otra persona cambió el pedido mientras tanto,
  la acción se rechaza y pide actualizar la ficha.
- **Inicio de producción:** es una transacción ACID con bloqueo de fila sobre el inventario (`SELECT … FOR UPDATE`).
  Si dos pedidos compiten por la última madera, solo uno entra a producción; el otro queda en «Revisión de stock» y se
  avisa al encargado. Hay una prueba automatizada de este caso.
- **Arreglo de concurrencia:** al bloquear un pedido con la consulta que lo une con su estado, PostgreSQL descartaba la
  fila si otra transacción cambiaba el estado mientras se esperaba el candado. Ahora primero se bloquea el pedido y
  después se lee con sus datos, en todas las operaciones que bloquean un pedido.

---

## 3. Catálogo de productos

**Afecta a:** alcance, catálogo, modelo de datos y cotizador paramétrico.

**Qué reemplaza:** el cotizador por m² ya no lo usa el asistente: queda como **precio sugerido interno** para Ventas.
Los parques no usan el cotizador, porque tienen precio fijo.

### 3.1 Portones

- **Tipos (3):** corredizo, batiente y elevadizo de paneles.
- **Diseños (5), con fotos provisionales del dueño:**

| Tipo | Diseño | Material |
|---|---|---|
| Corredizo | Horizontal de madera con aluminio | Madera |
| Corredizo | Vertical de aluminio | Aluminio |
| Batiente | Rombo de madera | Madera |
| Batiente | Vertical de aluminio | Aluminio |
| Elevadizo | Paneles color madera | Cualquiera |

- **El diseño define el material:** un diseño de aluminio solo se propone en aluminio, y uno de madera, solo en
  madera. «Otro diseño» admite cualquiera. Lo aplica el panel de Ventas y lo valida la API.
- **Precio sugerido interno:** área × precio por m² del material para ese tipo de portón. Los precios por m² los fija
  el Admin en Inventario, uno por tipo de portón (corredizo, batiente y elevadizo).
- **Consumo de madera:** área × factor de consumo × (1 + merma). Hoy el factor es 1 y la merma 10 % en los tres
  tipos: un portón de 4 × 2,2 m gasta 9,68 m².
- **Accesorios sin precio fijo:** motor para portón corredizo, motor para portón batiente y puerta de ingreso peatonal.
  Ventas los marca en la propuesta y salen en la proforma («Con motor para portón corredizo») y en la ficha, para que
  el taller sepa qué lleva el portón. El precio sugerido dice junto a cada uno «sin precio fijo, no está sumado». Si un
  accesorio vuelve a tener precio, el cotizador lo suma solo.

### 3.2 Parques infantiles

Lista de precios de gerencia (2 de diciembre de 2026; precios referenciales):

| Gama | Modelo | Precio (Bs) |
|---|---|---|
| Gama Kinder | Mini Kinder | 8.000 |
| Gama Kinder | Kinder Especial | 15.000 |
| Gama Kinder | Kinder Mediano | 25.000 |
| Gama Kinder | Kinder Grande | 45.000 |
| Estándar / Especial | Estándar Mediano | 20.000 |
| Estándar / Especial | Estándar Grande | 28.000 |
| Estándar / Especial | Especial Mediano | 22.000 |
| Parques municipales | Municipal Mediano (con resbalines de plancha) | 58.000 |

- Los 8 modelos tienen fotos, provisionales, autorizadas por el dueño. Las definitivas se tomarán antes del
  lanzamiento.
- El Admin cambia precios y descripciones, y decide qué modelos ofrece el asistente. Las cotizaciones ya hechas
  conservan su precio.
- Un parque no descuenta madera solo al iniciar la producción, porque su consumo depende del modelo: la madera usada
  se registra con un ajuste de inventario.
- Cada modelo lleva su **stock en unidades**, interno: el cliente no lo ve (sección 4.7).

---

## 4. Inventario de madera

**Afecta a:** diagnóstico de la situación actual (planteamiento del problema), requisitos del inventario e
indicador I2.

### 4.1 Situación actual del negocio

En la reunión del 23 de diciembre, el dueño explicó cómo maneja hoy la madera:
- **No hay registro** de las compras ni del consumo de la producción.
- Compra una cantidad de madera y se va usando. En el taller **siempre hay sobrestock**.
- El personal le avisa cuando se está acabando.

### 4.2 Qué resuelve el sistema

| Hoy, sin el sistema | Con el sistema |
|---|---|
| La compra de madera no se registra | Cada compra se registra como un ingreso de troca (piezas × ancho en pulgadas × largo en pies), que el sistema convierte a m² |
| El consumo no se registra | Cada portón descuenta su madera al iniciar la producción, en una transacción. La madera de un parque se registra con un ajuste, con su motivo |
| No se sabe cuánta madera queda | Stock de cada material en m², con todos sus movimientos (kardex) y el reporte de consumo de madera |
| El personal avisa cuando se está acabando | Si un material queda en su stock mínimo o por debajo, después de un pedido o de un ajuste, el sistema avisa al encargado por WhatsApp y el Dashboard lo marca |

Si al iniciar la producción de un portón falta madera, el pedido queda en «Revisión de stock» y se avisa al
encargado. Se reanuda al registrar la compra y pulsar de nuevo «Iniciar producción».

### 4.3 Un stock por material

Cada material tiene su propio stock en m², porque cada uno tiene su precio y no se reemplazan entre sí. Si el portón
es de tajibo, no sirve que haya cuchi. Las maderas que sirven para portones y para parques (tajibo, paquio, curupau y
cuta) comparten su stock. El aluminio se lleva en el mismo inventario, en m², como un material más.

### 4.4 Materiales del negocio

- **Portones (10 maderas):** tajibo, tarara colorada, tarara amarilla, curupau, paquio, sirari, verdolago, cuta,
  moradillo y roble. Además, el **aluminio**, para los diseños de aluminio.
- **Parques:** cuchi, paquio, tarara, tajibo, curupau y cuta. El cuchi es solo para parques, así que no tiene precio
  de portón.

### 4.5 Inventario inicial

Se cargó el 27 de diciembre con
[docs/supabase/cargar-inventario-inicial.sql](supabase/cargar-inventario-inicial.sql):
- **Conteo inicial:** a cada uno de los 12 materiales, un ingreso de 250 piezas de 8″ × 10 pies, es decir 154,84 m²,
  con el motivo «Inventario inicial». Alcanza para unos 10 portones grandes (5 × 2,5 m gastan 13,75 m²). Son
  cantidades de demostración, acordes con el sobrestock que describe el dueño, no un conteo real.
- **Stock mínimo:** 30 m² en todos, unos 3 portones.
- **Precios por m²:** provisionales, el precio de referencia de gerencia (corredizo 2.470, batiente y elevadizo 2.500
  Bs). Se reemplazan por los del dueño en Inventario › Editar.

### 4.6 Puesta en marcha real

1. **Inventario inicial:** el Taller cuenta la madera que hay y la registra como un ingreso por material.
2. **Stock mínimo:** el Admin fija el de cada material, según cuánto tarda en reponerlo.
3. **Cada compra:** se registra como ingreso el día que llega.
4. **Parques:** la madera usada se registra con un ajuste, cuyo motivo dice para qué pedido fue.

Si las compras no se registran, el sistema ve menos madera de la que hay, y los portones quedan en «Revisión de
stock» hasta registrarlas. Es el control buscado, pero exige el hábito: va en el manual y en la capacitación.

### 4.7 Inventario de parques

Pedido del dueño (28 de diciembre): saber cuántos parques de cada modelo hay. Es **interno**: el asistente no lo
muestra y el pedido sigue igual (reunión, anticipo, producción e instalación).
- **Stock en unidades** por modelo, en la página Parques infantiles, con el total arriba.
- **Llegada:** el Admin o el Taller registran cuántos llegaron de un modelo, con una nota opcional.
- **Salida:** cuántos salen, con su motivo (por ejemplo, entregado o dañado). No puede dejar el stock en negativo.
- **Venta:** al iniciar la producción de un pedido de parque se descuenta uno solo, en la misma transacción, y queda
  el código del pedido. Si no hay stock, la venta no se bloquea (se fabrica o se encarga como siempre) y el historial
  del pedido lo anota.
- **Movimientos de parques:** fecha, modelo, llegada, venta o salida, cantidad, cuántos quedan, detalle y usuario.

---

## 5. Asistente virtual (Rasa)

**Afecta a:** diseño del asistente, casos de uso y resultados del NLU.

**Qué reemplaza:** el asistente ya no cotiza portones, no pregunta la madera y no cobra.

### 5.1 Qué hace

- **Portones:** recibe la solicitud (sección 2.1).
- **Parques:** muestra el catálogo y cotiza (sección 2.2).
- **Consultas generales:** ubicación con enlace al mapa, horario, formas de pago, tiempo de fabricación (de 3 semanas
  a 1 mes) y cobertura (instalación a nivel nacional). Los datos salen de la configuración del negocio, que el Admin
  edita en el panel.
- **Estado del pedido:** ante «¿cómo va mi pedido?», responde el estado, la fase y el saldo. Una solicitud que espera
  a Ventas se muestra «en revisión», sin precio.
- **Hablar con un asesor:** avisa al encargado (nombre, número, lo que consultaba y su último pedido) y le da al
  cliente el horario y la dirección de la tienda.
- **Ver la cotización y aceptarla:** botones «Ver proforma» y «Sí, agendar».

### 5.2 Arquitectura

- El asistente no calcula precios ni accede a la base de datos. Todo lo pide a la API del backend por una ruta
  interna, autenticada con un token de servicio y bloqueada desde internet.
- El servidor convierte la ubicación que envía WhatsApp en un mensaje con sus coordenadas para el asistente.
- **Formularios:** la solicitud de portón pide tipo, diseño, ancho, alto, confirmación de medidas, accesorios y
  ubicación. La aceptación pide la confirmación y la preferencia de día y hora para la reunión.
- **Preferencias:** la acción `action_anotar_preferencias` se ejecuta después de cada mensaje del cliente y anota la
  madera que nombre, para Ventas.

### 5.3 Intenciones (20)

saludar, despedir, consultar_productos, cotizar_porton, informar_medidas, elegir_tipo_porton, elegir_madera,
agregar_accesorio, confirmar, negar, consultar_estado_pedido, hablar_con_asesor, consultar_informacion,
consultar_parques, elegir_parque, cotizar_parque, elegir_diseno, compartir_ubicacion, aceptar_cotizacion y
ver_cotizacion.

`elegir_madera` se mantiene para reconocer la madera que nombra el cliente y anotarla. `agregar_accesorio` responde la
pregunta de los accesorios.

**Entidades (12):** tipo_porton, tipo_madera, ancho, alto, accesorio, codigo_pedido, parque, gama, diseno, latitud,
longitud y direccion.

### 5.4 Resultados del NLU

- 20 intenciones y 566 ejemplos de entrenamiento.
- **Validación cruzada de 5 particiones** (23 de diciembre de 2026): F1 ponderado de intenciones **0,892** (mínimo
  0,85) y de entidades **0,901**.
- Las intenciones más bajas son `consultar_productos` (0,765) y `ver_cotizacion` (0,769). Si «acepto la proforma» se
  lee como «ver la proforma», el cliente recibe la proforma con el botón «Sí, agendar», así que no se pierde.
- Las frases de aceptar siempre nombran la cotización, la proforma, el precio o la reunión. Así, «de acuerdo» o
  «confirmo» en medio de una solicitud no la cierran.

### 5.5 Mensajes que el asistente no entiende

- Cuando la confianza queda bajo el umbral (`nlu_fallback`), el asistente responde «Disculpe, no le entendí» y además
  **registra el mensaje**: la frase, las **tres intenciones más probables con su confianza** y el formulario en curso.
  Queda en la tabla `mensajes_no_entendidos`.
- Los botones no se registran, y si la API no responde, la conversación sigue igual.
- **Limitación:** una frase clasificada con confianza alta pero en la intención equivocada no se detecta. Esas frases
  se descubren revisando conversaciones o con los casos UAT.

### 5.6 Reentrenamiento con conversaciones reales

Procedimiento en [docs/REENTRENAMIENTO_NLU.md](REENTRENAMIENTO_NLU.md):
1. **Exportar** las frases no entendidas con `npm run indicadores`. El CSV no lleva teléfonos.
2. **Proponer** una intención para cada frase, o «ninguna» si no debe entrenarse.
3. **Aprobar:** el responsable marca en el CSV las que acepta. Ninguna frase entra sin aprobación.
4. **Agregar:** `scripts/agregar_ejemplos.py` incorpora solo las aprobadas. Descarta las repetidas y las intenciones
   que no existen, y conserva cómo escriben los clientes: faltas, abreviaturas, sin tildes.
5. **Validar:** `rasa data validate`, reentrenamiento y validación cruzada. `scripts/resumen_validacion.py` exige un F1
   de intenciones de al menos 0,85; si no se cumple, el modelo no se despliega.
6. **Registrar y desplegar** el modelo nuevo.

---

## 6. Panel web

**Afecta a:** diseño de interfaz, casos de uso y matriz de permisos por rol.

| Pantalla | Rol | Qué hace |
|---|---|---|
| Dashboard | Todos (distinto por rol) | Reuniones por agendar y próximas, cobrado en el mes, pedidos en curso, los materiales bajo el mínimo y los últimos movimientos |
| Ventas | Admin, Ventas | Bandeja con el filtro «Por cotizar» y el tiempo de espera de cada solicitud; propuesta de un portón; descargar la proforma; agendar reunión; precio acordado; pagos; iniciar producción (con motivo si falta el anticipo); anular (solo Admin) y filtro de anulados |
| Logística | Todos | Calendario de reuniones (las próximas y, plegadas, las pasadas) e instalaciones, tablero por fases y ficha del pedido (venta, pagos, fase, historial) |
| Portones | Todos | Los diseños que el asistente muestra con foto, por tipo, y el precio por m² de cada material (se edita en Inventario) |
| Parques infantiles | Todos (solo el Admin edita) | Catálogo con fotos, gama, precio y stock (interno); el Admin cambia precios y descripciones y decide qué modelos ofrece el asistente; el Admin y el Taller registran las llegadas y salidas de parques |
| Inventario | Todos (cada rol edita lo suyo) | Materiales con su stock, mínimo y 3 precios por m²; ingresos de troca, ajustes y kardex |
| Reportes | Admin | Cobros, pedidos y consumo de madera en un rango de fechas, con totales; exporta a Excel (CSV) y PDF |
| Usuarios | Admin | Gestión de usuarios y resumen de qué puede hacer cada rol |
| Configuración | Admin | Datos del negocio que responde el asistente, porcentaje de anticipo, WhatsApp del encargado y estado del sistema |
| Inicio de sesión | Todos | Acceso con correo y contraseña |

### 6.1 Anulación de pedidos (R-22, historia de usuario 19)

- Solo el **Administrador** anula un pedido, desde su ficha y con un **motivo obligatorio**, que queda en el historial
  con la fecha, la hora y su nombre.
- **Solo antes de la producción:** desde Cotización solicitada, Cotizado, Reunión solicitada, Reunión agendada o
  Revisión de stock.
- Si el pedido tiene pagos vigentes, se rechaza: primero se anulan los pagos, cada uno con su motivo.
- Anular no toca el inventario, porque la madera se descuenta recién al pasar a producción. El servidor rechaza anular
  un pedido con una salida de madera.
- Un pedido anulado no recibe pagos ni reuniones y no entra a producción. En Ventas se ve con el filtro «Anulados».
- **No se avisa al cliente** por WhatsApp (decisión del 9 de diciembre): es una acción interna.

### 6.2 Reportes (R-16, historia de usuario 14)

- Pantalla solo para el **Administrador**. Se elige el reporte y un rango de fechas, con botones «Este mes» y «Mes
  anterior».
- Los días se toman completos en **hora de Bolivia**: un pago registrado a las 23:45 del 30 de noviembre cuenta en
  noviembre, aunque en UTC ya sea 1 de diciembre.
- La vista previa muestra lo mismo que se exporta.
- **Excel (CSV):** UTF-8 con BOM, separador «;» y coma decimal, para que Excel en español lo abra bien.
- **PDF:** con el estilo de la proforma, en hoja horizontal y con páginas numeradas.

| Reporte | Qué lista | Totales |
|---|---|---|
| Cobros | Pagos del rango: fecha, pedido, cliente, método, monto, referencia, quién lo registró y, si se anuló, el motivo | Por método de pago, total cobrado y, aparte, los anulados |
| Pedidos | Pedidos creados en el rango: código, cliente, producto, estado, precio referencial, precio acordado, pagado y saldo | Por estado, y total sin los anulados |
| Consumo de madera | m² que salieron del inventario por material: los pedidos al iniciar su producción y los ajustes que restaron | m² por pedidos, cantidad de pedidos, m² por ajustes y total |

---

## 7. Avisos al encargado por WhatsApp

**Afecta a:** requisitos funcionales y control de inventario.

| Aviso | Cuándo |
|---|---|
| 🧾 Nueva solicitud de cotización de portón | El asistente registró una solicitud. Lleva el cliente, lo pedido, la dirección, el enlace a Google Maps y el precio sugerido interno |
| 📅 Nueva solicitud de reunión | El cliente aceptó la cotización. Lleva el producto, el precio y su preferencia de día y hora |
| ⚠️ Madera insuficiente | Un pedido no pudo iniciar la producción y quedó en «Revisión de stock» |
| ⚠️ Stock bajo | Un material quedó en su mínimo o por debajo, después de un pedido o de un ajuste |
| 🙋 Un cliente pide hablar con un asesor | El cliente lo pidió en el chat |
| ⚠️ El asistente no pudo responder a un cliente | Rasa no respondió |

El WhatsApp del encargado se configura en el panel. Un mismo aviso no se repite antes de 30 minutos.

---

## 8. Integración con WhatsApp Business (Meta Cloud API)

**Afecta a:** integración con servicios externos, seguridad y limitaciones.

- **App de Meta** publicada («Machobol»), asociada al portafolio comercial del negocio. Probada con mensajes reales.
- **Número de prueba de Meta:** es gratuito y solo responde a los números de una lista de destinatarios permitidos
  (máximo 5). Un número que no está en la lista puede escribir, pero no recibe respuesta.
- **Webhook por HTTPS:** cada mensaje entrante se verifica con su firma **HMAC-SHA256** y se descarta si no coincide.
  Si Meta reenvía un mensaje, se detecta y no se procesa dos veces.
- **Token de acceso:** permanente, de un «usuario del sistema» de Meta, con permisos solo de WhatsApp.
- **Ventana de 24 horas:** el texto libre solo se permite en las 24 h siguientes al último mensaje del cliente.
  Fuera de ella, el sistema usa **plantillas aprobadas por Meta** (las 3 están aprobadas, verificado el 27 de
  diciembre):

| Plantilla | Categoría | Uso |
|---|---|---|
| `machobol_novedad_pedido` | Utilidad | Avisos al cliente: reunión agendada, producción iniciada, en ruta, instalado |
| `machobol_aviso_encargado` | Marketing (*) | Avisos al encargado |
| `machobol_cotizacion_lista` | Utilidad | La propuesta de Ventas está lista. Tiene el botón «Ver proforma», que envía la proforma |

(*) Se creó como utilidad y Meta la reclasificó como marketing, porque su texto es genérico y no menciona un pedido
concreto. Sigue aprobada y funciona igual. Con el número de prueba no cuesta nada; con un número real, cada mensaje de
marketing cuesta más que uno de utilidad, y Meta puede limitar cuántos recibe una persona. Si un aviso no llega, la
alerta igual aparece en el Dashboard del panel.

- **Límites de WhatsApp que el diseño respeta:** mensajes con botones de hasta 1.024 caracteres (si el detalle de la
  propuesta no entra, el mensaje dice «El detalle de la propuesta está en la proforma.»), listas de hasta 10 opciones y
  un ritmo de mensajes seguidos a un mismo cliente (sección 2.2).
- Los mensajes que Meta no logra entregar quedan registrados con su código de error.
- **Política de privacidad pública**, que Meta exige: https://machobol.duckdns.org/privacidad.html.
- **Limitación:** para atender a clientes reales hace falta un número propio del negocio, un método de pago y la
  verificación del negocio ante Meta. Queda como trabajo futuro.

---

## 9. Base de datos

**Afecta a:** diseño de la base de datos, modelo entidad-relación y diccionario de datos.

- **Motor:** PostgreSQL 17 en **Supabase**, región Ohio (us-east-2), la misma del servidor, con 1 a 2 ms por consulta.
- **19 tablas** del sistema: accesorios, categorias_producto, clientes, configuracion_negocio, disenos_porton,
  estados_pedido, fases_produccion, historial_pedido, inventario_madera, mensajes_no_entendidos, mensajes_whatsapp,
  movimientos_inventario, movimientos_parque, pagos, pedido_accesorios, pedidos, precios_porton, productos y usuarios.
  Supabase muestra 20, porque cuenta `pgmigrations`, que no es parte del modelo.
- **9 tipos enumerados:** canal_pedido, direccion_mensaje, metodo_pago, modo_precio, rol_usuario, tipo_adicional,
  tipo_material, tipo_movimiento y tipo_porton.
- **Seguridad:** RLS activada en todas las tablas, la API pública de Supabase sin permisos y conexión TLS con
  verificación del certificado. Solo el backend accede.
- **Pruebas:** usan una base local separada, nunca la de producción.

**Migraciones (18):**

| # | Migración | Qué hace |
|---|---|---|
| 1 | tipos-y-funciones | Tipos enumerados y funciones comunes |
| 2 | seguridad-y-clientes | Usuarios y clientes |
| 3 | catalogo-e-inventario | Categorías, productos, accesorios e inventario de materiales |
| 4 | pedidos-y-produccion | Pedidos, estados, fases y accesorios del pedido |
| 5 | movimientos-pagos-mensajes | Kardex de inventario, cobros por QR (los reemplaza la 9) y mensajes de WhatsApp |
| 6 | cobro-exacto-y-precios-por-madera | Precios por m² por material y tipo de portón |
| 7 | logistica-y-trazabilidad | Historial inmutable del pedido y fecha de instalación |
| 8 | proteger-api-de-supabase | RLS y sin permisos para la API pública |
| 9 | venta-con-reunion-y-anticipo | Pagos registrados por el Admin (reemplazan los cobros por QR), reuniones, historial del precio y configuración del negocio |
| 10 | catalogo-de-parques | Código, gama y fotos en `productos`. Los 8 parques se cargan con los datos base |
| 11 | registro-de-no-entendidos | Tabla `mensajes_no_entendidos` |
| 12 | fotos-de-parques | Fotos del Municipal Mediano y del Kinder Grande |
| 13 | cotizacion-de-portones-por-ventas | Estado «Cotización solicitada», tabla `disenos_porton` y datos de la cotización en `pedidos` |
| 14 | materiales-y-disenos-de-portones | Tipo `tipo_material` (madera o aluminio) y los 5 primeros diseños |
| 15 | porton-elevadizo-y-propuesta-de-ventas | Tipo elevadizo, su producto y diseño, y las restricciones de la propuesta |
| 16 | accesorios-sin-precio-fijo | Los precios de los accesorios pasan a ser opcionales |
| 17 | quitar-diseno-horizontal-de-aluminio | Retira el diseño corredizo «Horizontal de aluminio», a pedido del dueño |
| 18 | inventario-de-parques | `stock_unidades` en `productos` y la tabla `movimientos_parque` |

El diccionario de datos `docs/Diccionario_de_datos_y_validacion_NLU.docx` es del 25 de noviembre: hay que regenerarlo
con las migraciones 10 a 18 y con las cifras del NLU de la sección 5.4.

---

## 10. API: endpoints nuevos y retirados

| Endpoint | Quién | Qué hace |
|---|---|---|
| `POST /api/ventas/pedidos/:codigo/cotizar` | Admin, Ventas | Envía la propuesta: material, medidas, accesorios, precio y detalle |
| `POST /api/ventas/pedidos/:codigo/anular` | Admin | Anula un pedido con motivo. `GET /api/ventas/pedidos` acepta `?estado=CANCELADO` |
| `GET /api/catalogo/portones` | Todos | Diseños de portón con sus fotos, para la página Portones |
| `POST /api/catalogo/parques/:id/movimientos` | Admin, Taller | Llegada o salida de parques de un modelo (la salida, con motivo) |
| `GET /api/catalogo/parques/movimientos` | Todos | Últimos movimientos del inventario de parques |
| `GET /api/ventas/reuniones` | Admin, Ventas | Todas las reuniones con clientes, también las pasadas y las de pedidos ya en producción o entregados |
| `GET /api/cotizaciones/accesorios?tipo_porton=…` | Panel | Accesorios compatibles con ese tipo de portón |
| `GET /api/reportes/:tipo`, `/csv` y `/pdf` | Admin | Reportes de cobros, pedidos y consumo de madera |
| `POST /api/internal/solicitudes-porton` | Asistente | Registra la solicitud de un portón: tipo, medidas, diseño, ubicación y lo que mencionó el cliente |
| `POST /api/internal/no-entendidos` | Asistente | Registra un mensaje no entendido |

**Retirados:** `POST /api/internal/cotizaciones`, porque el asistente ya no cotiza portones, y
`GET /api/internal/maderas`, porque ya no pregunta la madera.

---

## 11. Arquitectura de despliegue

**Afecta a:** arquitectura, implementación y diagrama de despliegue.

- **Servidor:** AWS EC2 `t3.small` en Ohio: 2 vCPU, 2 GB de RAM más 2 GB de intercambio, SSD cifrado de 20 GB, Ubuntu
  24.04, IP fija. Solo están abiertos los puertos 22, 80 y 443.
- **Dominio:** https://machobol.duckdns.org, con certificado de Let's Encrypt renovado automáticamente.

| Contenedor | Función |
|---|---|
| caddy | HTTPS automático, sirve el panel y reenvía `/api` al backend. Bloquea la API interna desde internet. Es el único que publica puertos |
| api | Backend Node.js (Express) |
| rasa | Asistente virtual (Rasa 3.6) con el modelo entrenado |
| acciones | Acciones personalizadas del asistente (Rasa SDK) |
| respaldo | Copia diaria de la base (pg_dump), conserva 14 días; la restauración se probó |

- **Recorrido de un mensaje:** WhatsApp (Meta) → caddy → api → rasa → acciones → api → WhatsApp (Meta).
- **Despliegue:** un script sube la versión confirmada (último commit) y el modelo del asistente, y conserva la versión
  anterior para volver atrás. Tras un reinicio del servidor, todo se levanta solo en unos 3 minutos.
- **Por qué EC2 y no Lightsail:** el plan gratuito de AWS no permite el plan de 2 GB de Lightsail, y el de 1 GB no
  alcanza, porque Rasa solo usa unos 910 MB.

| Servicio | Costo |
|---|---|
| AWS | Plan gratuito con 140 USD de créditos, para unos 20 USD/mes. Alcanza hasta el 24/05/2027, pasadas las defensas |
| Supabase, DuckDNS, Let's Encrypt y número de prueba de WhatsApp | Gratuitos |

---

## 12. Seguridad

- **Usuarios del panel:** JWT (8 h), contraseñas con bcrypt, tres roles (Admin, Ventas, Taller) con permisos por ruta
  y límite de intentos de inicio de sesión por IP.
- **Servicios internos:** la API interna del asistente solo acepta un token de servicio y está bloqueada desde
  internet; los webhooks de WhatsApp se verifican con HMAC-SHA256.
- **Datos:** RLS en la base, TLS en todas las conexiones, cabeceras HSTS, nosniff y Referrer-Policy, historial y pagos
  inmutables por triggers.
- **Secretos:** los de producción solo existen en el servidor, fuera del repositorio.
- **Información interna:** el stock y el precio sugerido no se le muestran al cliente.

---

## 13. Pruebas y resultados

**Afecta a:** capítulo de pruebas y resultados.

### 13.1 Pruebas automatizadas

- **Backend:** 250 pruebas en 22 suites (Jest y Supertest), todas aprobadas. Cubren, entre otras cosas:
  - la concurrencia por la última madera y la inmutabilidad de pagos e historial;
  - la firma de los webhooks, la ventana de 24 h y las plantillas;
  - la solicitud de portón, la propuesta de Ventas y el descuento de la madera elegida;
  - los accesorios sin precio y los que elige el cliente en el asistente;
  - el catálogo y el inventario de parques, la anulación, los reportes y los indicadores;
  - el registro de mensajes no entendidos.
- **Asistente:** 114 pruebas unitarias de las acciones y de las herramientas de reentrenamiento, todas aprobadas. La
  validación de los datos de Rasa no encontró conflictos entre historias.

### 13.2 Pruebas de estrés y de resistencia (objetivo específico 6, R-14)

Script `npm run pruebas:estres`, con autocannon, contra la salud de la API, el cálculo de una cotización y el webhook
de WhatsApp con firma válida:
- **Estrés:** 10, 25, 50, 100, 200 y 400 conexiones simultáneas, 20 s por nivel.
- **Resistencia:** 5 minutos de carga moderada, midiendo cada minuto y la memoria de la API.
- Corre contra una base **local**, con WhatsApp simulado y sin Rasa, y se niega a correr contra otra base.

**Resultados** (5 de diciembre de 2026, equipo de desarrollo: Ryzen 5 5600G, 32 GB):

| Conexiones | Salud: sol./s · p97,5 | Cotización: sol./s · p97,5 | Webhook: sol./s · p97,5 |
|---|---|---|---|
| 10 | 6.988 · 1 ms | 1.998 · 6 ms | 1.970 · 7 ms |
| 25 | 7.723 · 4 ms | 1.931 · 16 ms | 1.844 · 22 ms |
| 50 | 7.637 · 9 ms | 1.873 · 32 ms | 1.931 · 76 ms |
| 100 | 6.932 · 21 ms | 1.933 · 63 ms | 1.856 · 148 ms |
| 200 | 7.713 · 31 ms | 1.975 · 122 ms | 1.969 · 152 ms |
| 400 | 7.446 · 84 ms | 2.095 · 242 ms | 2.061 · 331 ms |

- **Sin punto de quiebre hasta 400 conexiones**, con 0 % de solicitudes fallidas. Punto de quiebre = más de 1 % de
  fallidas, o un p97,5 por encima de 1.000 ms.
- Los endpoints que usan la base se estabilizan en unas **2.000 solicitudes por segundo**.
- **Resistencia estable:** 5 ventanas sin fallas y memoria plana (unos 505 MB), sin fugas. La baja de los minutos 3 y
  4 coincide con el mantenimiento automático de PostgreSQL (autovacuum) sobre la tabla de mensajes.
- **Integridad:** los 355.390 webhooks aceptados quedaron registrados.
- **Limitación:** son cifras del equipo de desarrollo. El servidor desplegado tiene menos recursos: medirlo está
  pendiente.

### 13.3 Verificación del sistema desplegado

Se verificaron:
- la redirección de HTTP a HTTPS, el panel y la API con la base;
- el bloqueo de la API interna, las cabeceras de seguridad y el inicio de sesión;
- el asistente de punta a punta por WhatsApp real;
- el reinicio del servidor y la copia diaria de la base.

**Medido en producción:**
- unos 0,15 s por petición a la API desde Bolivia;
- 2,5 s desde que llega un mensaje de WhatsApp hasta que sale la respuesta (6,9 s el primero tras cargar el modelo);
- 1,4 GB de memoria en uso de 1,9 GB.

### 13.4 Pruebas de aceptación (UAT)

Guía en [docs/UAT_MACHOBOL.md](UAT_MACHOBOL.md), sobre el sistema desplegado: el panel en
https://machobol.duckdns.org y el asistente en WhatsApp.

| Módulo | Casos |
|---|---|
| Asistente (WhatsApp) | 8 |
| Logística | 7 |
| Anulación de pedidos | 6 |
| Reportes | 6 |
| Ventas | 4 |
| Acceso | 3 |
| Inventario | 3 |
| Catálogo | 2 |
| Pagos | 2 |
| Trazabilidad | 2 |
| Ventas y pagos | 1 |
| Asistente y Ventas | 1 |
| **Total** | **45** |

**Jornada de pruebas** ([docs/JORNADA_DE_PRUEBAS.md](JORNADA_DE_PRUEBAS.md)):
- Todos los pedidos son simulados.
- Varias personas hacen de clientes con un mismo celular. Cada una sigue uno de **6 guiones**: parque, portón
  corredizo, batiente, elevadizo, consultas y estado del pedido con asesor. Al terminar llena un **formulario de 7
  preguntas**, cinco de ellas con escala de 1 a 5.
- El personal atiende esos pedidos en el panel hasta «Entregado».
- **Resultados para la tesis:** los casos UAT cumplidos, el promedio de cada pregunta del formulario y los
  indicadores de esos días (sección 14).

---

## 14. Indicadores de la tesis

**Afecta a:** capítulo de resultados (Tablas 3 y 4, valores «después») y metodología de medición.

Se calculan con `npm run indicadores -- --desde AAAA-MM-DD --hasta AAAA-MM-DD`, en una transacción de solo lectura
(`REPEATABLE READ READ ONLY`): se puede correr contra producción, y todos los datos salen de la misma foto. El rango
toma días completos en hora de Bolivia.

| Indicador | Definición | Cálculo |
|---|---|---|
| **I2, Tabla 3:** tiempo de respuesta del agente | Segundos desde que llega un mensaje de un cliente hasta la siguiente respuesta al mismo cliente | Sin las plantillas, que inicia el sistema. Sin respuesta en 10 minutos, se informa aparte. Promedio, mediana, percentil 95 y n |
| **I1, Tabla 4:** tiempo de generación de una cotización | Desde el inicio de la conversación hasta que el cliente tiene su cotización | Inicio: el primer mensaje del cliente, o el primero tras 15 minutos sin escribir. Fin: en un parque, el envío de la proforma; en un portón, cuando Ventas envía la propuesta |
| **I2, Tabla 4:** índice de quiebres de stock | Porcentaje de los pedidos que intentaron iniciar la producción y quedaron en «Revisión de stock» | Cada pedido cuenta una vez, en el período de su primer intento |
| **I3, Tabla 4:** pedidos con trazabilidad completa | Porcentaje de los pedidos del período cuyo historial registra cada cambio de estado y de fase, sin saltos | El historial tiene el alta; cada registro parte de donde terminó el anterior; las fases cambian de a una; el último coincide con el estado actual |

**El informe también da:** la tasa de mensajes no entendidos (no entendidos / mensajes entrantes × 100) y datos de
contexto: conversaciones, clientes, mensajes y pedidos por producto, por canal y anulados. Además exporta un CSV con
los mensajes no entendidos, que es la entrada del reentrenamiento.

**Notas para la metodología:**
- **Prueba piloto con pedidos simulados:** los valores «después» salen de una jornada de pruebas con pedidos de
  fantasía, acordada con el dueño (sección 13.4). Varias personas usan el mismo número, una tras otra, por eso una
  pausa de **15 minutos** marca una conversación nueva. Con las 2 horas de la sesión del asistente, el tiempo de cada
  persona se sumaría al de la anterior.
- **I1 en portones:** el tiempo incluye la revisión humana de la encargada de ventas, que es parte del proceso del
  negocio. El informe cuenta cuántos pedidos cotizó Ventas.
- **I2 «antes»:** el negocio no tiene registros de inventario, así que el valor anterior no puede salir de datos
  históricos. Se toma de la entrevista con el dueño (por ejemplo, cuántas veces al mes se atrasó un trabajo por falta
  de madera), y conviene decirlo así.
- **I2 «después»:** con el sobrestock que describe el dueño, es esperable que dé 0 o cerca de 0.

---

## 15. Cronograma de sprints

| Sprint | Fechas | Contenido |
|---|---|---|
| 5 | Cerrado el 25/11/2026 | — |
| 6, parte A | 25/11/2026 | Venta con reunión, anticipo, pagos, configuración del negocio y avisos |
| 6, parte B | 26/11 al 01/12/2026 | Despliegue en AWS, WhatsApp real, plantillas y política de privacidad |
| 7, desarrollo | 02/12 al 13/12/2026 | Catálogo de parques por gama, anulación (R-22), reportes (R-16), registro de no entendidos, pruebas de estrés y resistencia, indicadores, procedimiento de reentrenamiento y guía UAT |
| 7, ajustes del dueño | 22/12 al 28/12/2026 | Cotización de portones por Ventas, diseños y materiales, situación del inventario, elevadizo y propuesta de Ventas, accesorios sin precio fijo, inventario inicial, inventario de parques y pregunta de accesorios en el asistente |
| 7, validación | Pendiente, antes de la primera defensa | Casos UAT con el personal y con clientes, indicadores reales, reentrenamiento, medición de rendimiento en el servidor y limpieza de datos de prueba |

---

## 16. Figuras y tablas que conviene actualizar

- **Diagrama de despliegue:** EC2 con los 5 contenedores, Supabase, Meta (WhatsApp) y el navegador (sección 11).
- **Diagrama de estados del pedido:** los 9 estados, con «Cotización solicitada» al inicio y la transición a
  «Cancelado» (secciones 2.4 y 6.1).
- **Diagrama de actividades de la cotización de un portón:** sin la pregunta de la madera, con la de accesorios (uno,
  los dos o ninguno) y con «armar la
  propuesta» de Ventas (sección 2.1).
- **Diagrama de secuencia de un mensaje de WhatsApp** (sección 11).
- **Casos de uso:**
  - quitar «pagar reserva por QR» y «cotizar portón con precio automático»;
  - agregar «solicitar cotización de portón», «enviar propuesta» (Ventas), «ver parques y cotizar un parque»,
    «solicitar reunión», «hablar con un asesor», «agendar reunión», «acordar precio», «registrar / anular pago»,
    «iniciar producción», «anular pedido», «generar reportes», «configurar datos del negocio» y «administrar el
    catálogo de parques».
- **Modelo entidad-relación:** las 18 tablas (sección 9), sin `pagos_qr`.
- **Tablas de resultados:** estrés y resistencia (sección 13.2), NLU (sección 5.4), UAT (sección 13.4) e indicadores
  reales (sección 14, después de la validación).
- **Cronograma** (sección 15).

---

## 17. Trabajo futuro

- **Pagos en línea:** integración con bancos o una pasarela de pagos.
- **WhatsApp:** número propio del negocio, verificado ante Meta.
- **Inventario:**
  - un código QR en cada pila de madera, para registrar ingresos y consumos desde el celular;
  - un conteo físico periódico (por ejemplo, cada 15 días), con un indicador de exactitud del inventario;
  - un punto de reorden por material, con una lista de compras semanal por WhatsApp;
  - descuento automático de la madera de los parques, si el negocio define los m² de cada modelo.
- **Asistente:** detectar también las frases clasificadas con confianza alta en la intención equivocada.
- **Fotos definitivas** de los portones y los parques, antes del lanzamiento.

---

## 18. Pendientes

**Del negocio:**
- Los precios reales por m² de cada material, para los tres tipos de portón (hoy son provisionales).
- Qué tarara usan los parques: la amarilla, la colorada o las dos.
- Si se vende el motor del elevadizo. Se agregaría como accesorio, sin precio.
- Probar el flujo con la encargada de ventas.

**Del proyecto:**
- Validación UAT con el personal y con clientes, indicadores reales y reentrenamiento.
- Medición de rendimiento en el servidor desplegado.
- Regenerar el diccionario de datos.
- Manual de usuario y manual técnico.
- Textos de los requisitos R-18 a R-21.
- Método del costo de desarrollo: horas o COCOMO.
