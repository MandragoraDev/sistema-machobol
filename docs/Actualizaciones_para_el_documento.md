# MACHOBOL: cambios para incorporar al documento del proyecto de grado

**Fecha de corte:** 27 de diciembre de 2026 (Sprint 6 terminado; Sprint 7 en curso: catálogo de parques, anulación de pedidos y reportes listos, guía UAT al día, pruebas de estrés, indicadores, reentrenamiento, registro de no entendidos, parques por gama, cotización de portones por Ventas, diseños de portón con su material, la situación actual del inventario, el portón elevadizo con la propuesta de Ventas, los accesorios sin precio fijo y el inventario inicial: secciones 12 a 26).

Cada sección dice qué cambió, por qué y en qué parte del documento suele ir. Si algo ya está escrito en el
documento, se omite. Todos los datos están verificados sobre el sistema desplegado; no hay estimaciones salvo donde se
indica.

---

## 1. Cambio en el proceso de venta

**Afecta a:** requisitos, alcance, casos de uso, diagramas de actividades y de estados, reglas del negocio.

**Antes (Sprint 4):** el asistente cotizaba con precio exacto y el cliente pagaba una reserva por QR desde el chat.

**Ahora (desde el 25/11/2026), el asistente nunca cobra:**
1. El cliente pide una cotización por WhatsApp y recibe un **precio referencial**, con su proforma en PDF.
2. Si le interesa, acepta y **solicita una reunión con un asesor**, indicando el día y la hora que prefiere.
3. El asesor (rol Ventas o Admin) **agenda la reunión** en el panel, y el cliente recibe la confirmación por WhatsApp.
4. En la reunión se acuerdan en persona el **precio final** y los pagos. El Admin registra cada pago: QR, efectivo,
   transferencia o cheque.
5. Con un **anticipo de al menos el 50 %** se inicia la producción. El porcentaje es editable. Si en la reunión se
   acuerda otro monto, el Admin puede iniciarla igual escribiendo el motivo, que queda en el historial junto con lo pagado.
6. El **saldo se paga al instalar**: el sistema no deja cerrar un pedido como entregado mientras quede saldo.

**Justificación:**
- En Bolivia el precio final se negocia en persona.
- Las formas de pago son las que usa realmente el negocio.
- La integración con bancos o pasarelas de pago queda como trabajo futuro.
- Las instalaciones a 45 minutos o más de la ciudad tienen un costo de traslado que se acuerda en la reunión. Se
  eliminó el recargo fijo de 150 Bs que había antes.

**Estados del pedido (8):**

| Estado | Significado |
|---|---|
| Cotizado | Cotización emitida con precio referencial |
| Reunión solicitada | El cliente aceptó la cotización y pidió una reunión |
| Reunión agendada | El asesor fijó la fecha de la reunión |
| Revisión de stock | La producción está aprobada, pero falta madera para empezar |
| En producción | Producción aprobada y madera descontada; avanza por las fases 1 a 10 |
| En ruta / instalación | Despachado del taller (fase 11) |
| Entregado / instalado | Instalación terminada y saldo pagado |
| Cancelado | Pedido anulado |

**Fases de producción (11):**
1. Aserradero
2. Secado
3. Cepillado
4. Corte y dimensionado
5. Armado de estructura
6. Lijado
7. Tratamiento / inmunizado
8. Acabado
9. Montaje de herrajes y accesorios
10. Control de calidad y despacho
11. Instalación

**Reglas de integridad:**
- **Pagos:** son inmutables. No se borran ni se editan; solo se anulan con un motivo, y la anulación queda registrada.
- **Precio acordado:** cada cambio queda en el historial del pedido con el precio anterior, el nuevo, el usuario y el
  motivo. Lo registra un trigger de la base de datos.
- **Inicio de producción:** es una transacción ACID con bloqueo de fila sobre el inventario (`SELECT … FOR UPDATE`).
  Si dos pedidos compiten por la última madera, solo uno entra a producción; el otro queda en "Revisión de stock" y se
  avisa al encargado. Hay una prueba automatizada de este caso de concurrencia.

---

## 2. Asistente virtual (Rasa)

**Afecta a:** diseño del asistente, casos de uso, resultados del NLU.

**Consultas generales sin cobro:**
- Hay una intención nueva, `consultar_informacion`, que responde ubicación con el enlace al mapa, horario, formas de
  pago, tiempo de fabricación (de 3 semanas a 1 mes) y cobertura (instalación a nivel nacional).
- Los datos no están escritos en el asistente: salen de la configuración del negocio, que el Admin edita en el panel.

**Estado del pedido:** el cliente pregunta "¿cómo va mi pedido?" y el asistente responde el estado, la etapa de
producción y el saldo.

**"Hablar con asesor":**
- El asistente avisa al encargado por WhatsApp con el nombre del cliente, su número, lo que estaba consultando y su
  último pedido.
- Al cliente le dice que un asesor lo contactará a su número, y le da el horario y la dirección de la tienda.

**Arquitectura del asistente:**
- El asistente no calcula precios ni accede a la base de datos.
- Todo lo pide a la API del backend por una ruta interna, autenticada con un token de servicio y bloqueada desde
  internet.

**Resultados del NLU:**
- 16 intenciones y 488 ejemplos de entrenamiento, con las 3 intenciones de parques (02/12/2026).
- Validación cruzada de 5 particiones: **F1 de intenciones = 0,918** (mínimo 0,85) y F1 de entidades = 0,872. La
  intención más baja es `consultar_productos`, con 0,833.
- El documento `docs/Diccionario_de_datos_y_validacion_NLU.docx` todavía tiene las cifras anteriores (13 intenciones):
  hay que regenerarlo.

**Mantenimiento:**
- Cada conversación real queda guardada, así que el modelo se puede seguir entrenando con frases que el asistente no
  entendió.
- El reentrenamiento con conversaciones reales está planificado para el Sprint 7.

---

## 3. Avisos automáticos al encargado (WhatsApp)

**Afecta a:** requisitos funcionales y control de inventario.

El encargado recibe por WhatsApp avisos de:
- madera insuficiente para iniciar un pedido;
- stock bajo el mínimo;
- nueva solicitud de reunión, con el detalle de lo cotizado: tipo de portón, medidas, madera, accesorios y si es
  fuera de la ciudad;
- cliente que pide hablar con un asesor;
- mensajes que el asistente no pudo responder.

El número del encargado se configura en el panel. Un mismo aviso no se repite antes de 30 minutos.

---

## 4. Integración real con WhatsApp Business (Meta Cloud API)

**Afecta a:** integración con servicios externos, seguridad, limitaciones.

**Configuración:**
- Hay una app de Meta publicada ("Machobol"), asociada al portafolio comercial del negocio.
- Usa el **número de prueba** de Meta. Es gratuito y permite hasta 5 destinatarios autorizados.
- Ya se probó con mensajes reales de WhatsApp.

**Seguridad:**
- **Webhook por HTTPS:** cada mensaje entrante se verifica con su firma **HMAC-SHA256** (App Secret de Meta) y se
  descarta si la firma no coincide.
- **Mensajes repetidos:** si Meta reenvía un mensaje, se detecta y no se procesa dos veces.
- **Token de acceso:** es permanente, de un "usuario del sistema" de Meta, y solo tiene los permisos de WhatsApp.

**Ventana de 24 horas:**
- WhatsApp solo permite enviar texto libre en las 24 h siguientes al último mensaje del cliente.
- Fuera de esa ventana, el sistema envía el aviso dentro de una **plantilla aprobada por Meta**:
  - `machobol_novedad_pedido`, para avisos al cliente (reunión agendada, producción iniciada, en ruta, instalado);
  - `machobol_aviso_encargado`, para avisos al encargado.
- Los mensajes que Meta no logra entregar quedan registrados con su código de error.

**Requisito de Meta:** una política de privacidad pública, publicada en https://machobol.duckdns.org/privacidad.html.

**Limitación:** el número de prueba se muestra como "Test Number". Para atender a clientes reales hace falta registrar
un número propio del negocio, un método de pago y la verificación del negocio ante Meta. Queda como trabajo futuro.

---

## 5. Base de datos

**Afecta a:** diseño de la base de datos y diccionario de datos.

**Motor y ubicación:**
- PostgreSQL 17.12 en **Supabase**, región **Ohio (us-east-2)**, la misma del servidor, con latencia de unos 1–2 ms por
  consulta.
- Historial: en desarrollo se usó PostgreSQL local; del 18 al 26/11 funcionó en Supabase São Paulo.

**Estructura:**
- 17 tablas del sistema, creadas con **12 migraciones versionadas**. Supabase muestra 18 porque cuenta también
  `pgmigrations`, la tabla de control donde la herramienta de migraciones anota cuáles ya se aplicaron (no es parte del
  modelo de datos ni del diccionario).
- Tablas nuevas:
  - `pagos`, que reemplaza a `pagos_qr`: monto, forma de pago, referencia, quién registró y anulación con motivo;
  - `configuracion_negocio`: dirección, mapa, horario, formas de pago, tiempo de fabricación, cobertura, porcentaje de
    anticipo y número para avisos.

**Seguridad:**
- Seguridad a nivel de fila (RLS) activada.
- La API pública de Supabase no tiene permisos sobre ninguna tabla.
- Solo el backend accede, con conexión TLS y verificación del certificado.

**Pruebas:** las pruebas automatizadas usan una base local separada, nunca la de producción.

El diccionario de datos actualizado está en `docs/Diccionario_de_datos_y_validacion_NLU.docx`.

---

## 6. Arquitectura de despliegue (producción)

**Afecta a:** arquitectura, implementación y diagrama de despliegue.

**Servidor:**
- AWS EC2 `t3.small` en Ohio: 2 vCPU, 2 GB de RAM más 2 GB de intercambio, disco SSD de 20 GB cifrado, Ubuntu 24.04.
- IP fija. Solo están abiertos los puertos 22 (SSH), 80 y 443.

**Dominio:** https://machobol.duckdns.org, con certificado HTTPS de Let's Encrypt renovado automáticamente.

**Contenedores Docker (5):**

| Contenedor | Función |
|---|---|
| caddy | Servidor web: HTTPS automático, sirve el panel y reenvía `/api` al backend. Bloquea la API interna desde internet. Es el único que publica puertos |
| api | Backend Node.js (Express) |
| rasa | Asistente virtual (Rasa 3.6) con el modelo entrenado |
| acciones | Acciones personalizadas del asistente (Rasa SDK) |
| respaldo | Copia diaria de la base de datos (pg_dump), conserva 14 días; la restauración se probó |

**Recorrido de un mensaje:** WhatsApp (Meta) → caddy → api → rasa → acciones → api → WhatsApp (Meta).

**Operación:**
- El despliegue se hace con un script que sube la versión confirmada (último commit) y el modelo del asistente.
- El script conserva la versión anterior para volver atrás si algo falla.
- Tras un reinicio del servidor, todo vuelve a levantarse solo en unos 3 minutos.

**Costos:**

| Servicio | Costo |
|---|---|
| AWS | Plan gratuito, créditos de 140 USD (100 iniciales + 40 por actividades) para unos 20 USD/mes. Alcanza hasta el 24/05/2027, pasadas las defensas, sin cobros a tarjeta |
| Supabase | Gratuito |
| DuckDNS | Gratuito |
| Let's Encrypt | Gratuito |
| Número de prueba de WhatsApp | Gratuito |

**Por qué EC2 y no Lightsail:** el plan gratuito de AWS no permite el plan de 2 GB de Lightsail, y el de 1 GB no
alcanza, porque Rasa solo usa unos 910 MB.

---

## 7. Seguridad (resumen)

**Afecta a:** capítulo o sección de seguridad.

- **Usuarios del panel:**
  - autenticación con JWT (8 h) y contraseñas con bcrypt;
  - tres roles (Admin, Ventas, Taller) con permisos por ruta;
  - límite de intentos de inicio de sesión por IP.
- **Servicios internos:**
  - la API interna del asistente solo acepta un token de servicio y está bloqueada desde internet;
  - los webhooks de WhatsApp se verifican con firma HMAC-SHA256.
- **Datos:**
  - RLS en la base;
  - TLS en todas las conexiones;
  - cabeceras HSTS, nosniff y Referrer-Policy;
  - historial de pedidos y pagos inmutable, por triggers;
  - los secretos de producción solo existen en el servidor, fuera del repositorio.

---

## 8. Panel web: pantallas por rol

**Afecta a:** diseño de interfaz y casos de uso.

| Pantalla | Rol | Qué hace |
|---|---|---|
| Dashboard | Todos (distinto por rol) | Ventas (reuniones por agendar y próximas, cobrado en el mes), pedidos en curso, agenda de reuniones, madera y últimos movimientos |
| Ventas | Admin, Ventas | Bandeja de reuniones, agendar, precio acordado, pagos, iniciar producción (con motivo si falta el anticipo), anular pedido (solo Admin, con motivo) y filtro de anulados |
| Logística | Todos | Calendario de reuniones e instalaciones, tablero por fases, ficha del pedido (venta, pagos, etapa, historial) |
| Parques infantiles | Todos (solo el Admin edita) | Catálogo de parques con fotos, gama y precio; el Admin cambia precios y descripciones y decide qué modelos ofrece el asistente |
| Inventario | Todos (lo que cada uno puede editar depende de su rol) | Madera y stock |
| Reportes | Admin | Cobros, pedidos y consumo de madera en un rango de fechas, con totales; exporta a Excel (CSV) y PDF |
| Usuarios | Admin | Gestión de usuarios y resumen de qué puede hacer cada rol |
| Configuración | Admin | Datos del negocio que responde el asistente, anticipo, número para avisos y estado del sistema (API y base de datos) |

---

## 9. Pruebas y resultados medidos

**Afecta a:** capítulo de pruebas y resultados.

**Pruebas automatizadas:**
- **Backend:** 220 pruebas automatizadas en 21 suites (Jest + Supertest), todas aprobadas. Incluyen:
  - la concurrencia por la última madera;
  - la inmutabilidad de pagos e historial;
  - la firma de los webhooks;
  - la ventana de 24 h y las plantillas;
  - los avisos al encargado;
  - el catálogo de parques: cotización a precio fijo, modelos inactivos y producción sin descuento de madera;
  - la anulación de pedidos: estados permitidos, pagos vigentes, permisos y anulaciones simultáneas;
  - los reportes: totales, borde del rango en hora de Bolivia, CSV, PDF y acceso solo del Administrador;
  - los indicadores de la tesis, con conversaciones de tiempos conocidos, y la transacción de solo lectura;
  - el registro de mensajes no entendidos.
- **Asistente:** 66 pruebas unitarias de las acciones y de las herramientas de reentrenamiento, todas aprobadas. La validación de los datos de entrenamiento de
  Rasa no encontró conflictos entre historias.
- **NLU:** F1 de intenciones de 0,918 con las 16 intenciones (sección 2).

**Verificación del sistema desplegado:**
- redirección de HTTP a HTTPS;
- el panel y sus rutas;
- la API con la base de datos;
- el bloqueo de la API interna desde internet;
- las cabeceras de seguridad;
- el inicio de sesión;
- el asistente de punta a punta por WhatsApp real;
- el reinicio del servidor;
- la copia diaria de la base.

**Rendimiento medido en producción:**
- **Petición desde Bolivia:** unos 0,15 s por petición a la API, con la conexión ya abierta.
- **Respuesta del asistente por WhatsApp:** 2,5 s desde que llega el mensaje hasta que sale la respuesta. El primer
  mensaje después de cargar el modelo tardó 6,9 s.
- **Memoria del servidor:** 1,4 GB en uso de 1,9 GB.

**Pendiente (Sprint 7):**
- pruebas de aceptación (UAT) sobre el sistema desplegado con los tres roles;
- medición formal de rendimiento;
- reentrenamiento con conversaciones reales;
- manual de usuario.

---

## 10. Cronograma de sprints

| Sprint | Fechas | Contenido |
|---|---|---|
| 5 | Cerrado el 25/11/2026 | — |
| 6, parte A | 25/11/2026 | Venta con reunión, anticipo, pagos, configuración del negocio, avisos |
| 6, parte B | 26/11 al 01/12/2026 | Despliegue en AWS, WhatsApp real, plantillas, política de privacidad |
| 7, desarrollo | 02/12 al 13/12/2026 | Catálogo de parques (con fotos, por gama), anulación de pedidos (R-22), reportes (R-16), registro de mensajes no entendidos, pruebas de estrés y resistencia, script de indicadores, procedimiento de reentrenamiento y guía UAT. Hecho hasta el 09/12 (secciones 12 a 20) |
| 7, validación | 14/12 al 23/12/2026 | Casos UAT con el personal y con clientes, sobre el sistema desplegado; indicadores reales con `npm run indicadores`; reentrenamiento con las frases no entendidas aprobadas; medición de rendimiento en el servidor; limpieza de datos de prueba y puesta en marcha |

---

## 11. Figuras y tablas que conviene actualizar o agregar

- **Diagrama de despliegue:** servidor EC2 con los 5 contenedores, Supabase, Meta (WhatsApp) y el navegador del
  usuario (sección 6).
- **Diagrama de estados del pedido:** con los 8 estados (sección 1).
- **Diagrama de secuencia de un mensaje de WhatsApp:** con el recorrido de la sección 6.
- **Casos de uso:**
  - quitar "pagar reserva por QR";
  - agregar "solicitar reunión", "hablar con un asesor", "agendar reunión", "acordar precio", "registrar / anular
    pago", "iniciar producción", "configurar datos del negocio", "ver parques y cotizar un parque", "administrar el
    catálogo de parques", "anular pedido" y "generar reportes".
- **Modelo entidad-relación:** con `pagos`, `configuracion_negocio` y `mensajes_no_entendidos` (sección 19); sin
  `pagos_qr`. En `productos`, las columnas nuevas `codigo`, `linea` y `fotos` (sección 12). En total, 17 tablas.
- **Diagrama de estados del pedido:** la transición a `CANCELADO` (anulación, sección 13).
- **Tablas de resultados:** estrés y resistencia (sección 16) e indicadores reales (sección 17, después de la
  validación).
- **Cronograma:** sección 10.

---

## 12. Catálogo de parques infantiles (Sprint 7)

**Afecta a:** alcance (productos que vende el sistema), casos de uso, diseño del asistente, modelo de datos e interfaz.

**Qué cambió:**
- El cotizador por m² es solo para portones. Los parques se venden desde un **catálogo de precio fijo, con fotos**.
- Los parques con accesorios de fibra y los miradores no están en el catálogo: los cotiza un asesor según lo que pida
  el cliente o su presupuesto (opción "Hablar con asesor").

**Modelos del catálogo** (lista de precios de gerencia, 02/12/2026; precios referenciales):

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

**En WhatsApp:**
1. El cliente pulsa **Ver parques** (en el saludo o en el catálogo) o escribe algo como "quiero un parque para el
   kinder".
2. El asistente pregunta la **gama** (Gama Kinder, Estándar / Especial o Parques municipales), con cuántos modelos tiene
   cada una y desde qué precio. El cliente la elige con un botón o la escribe ("los parques kinder").
3. Llega una **tarjeta por cada modelo** de esa gama: su foto, nombre y precio, y los botones **Cotizar este parque**,
   **Más fotos** y **Otras gamas**. «Más fotos» trae las demás fotos del modelo. También entiende el modelo escrito a
   mano ("y el municipal?").
   - Se muestran por gama, y no los 8 juntos, porque WhatsApp limita los mensajes seguidos a un mismo cliente (unos 6
     segundos por mensaje). Muchas fotos de golpe harían que las respuestas siguientes fallaran (error 131056).
4. Al cotizar se crea el pedido, llega la proforma en PDF y se ofrece la reunión con un asesor, igual que con un portón.
   El precio final, el lugar de instalación y el traslado se acuerdan en la reunión.

**En el panel:** pantalla **Parques infantiles** con las fotos, la gama y el precio de cada modelo.
- La ven todos los roles; Ventas la puede usar en las reuniones.
- Solo el Admin cambia precios y descripciones, y decide qué modelos ofrece el asistente.
- Las cotizaciones ya hechas conservan su precio.

**Datos:**
- Migración 10: `productos` suma `codigo` (el que usan los botones del asistente, p. ej. `MINI_KINDER`), `linea` (la
  gama) y `fotos` (rutas de las fotos).
- Los 8 modelos se cargan con los datos base (seed).
- Las fotos son copias livianas (1.280 px como máximo, sin metadatos de ubicación) que se publican junto con el panel.
  Meta las descarga por HTTPS para enviarlas.

**Producción e inventario:** un parque no descuenta madera automáticamente al iniciar la producción, porque su consumo
depende del modelo. La madera usada se registra con un ajuste de inventario. Si el negocio define los m² de cada modelo,
el descuento puede automatizarse como en los portones.

**Pruebas:**
- 12 pruebas nuevas del backend, entre ellas:
  - la cotización a precio fijo;
  - que un modelo inactivo no se ofrezca;
  - que el precio de una cotización no cambie después;
  - la proforma del parque;
  - la producción sin descuento de madera.
- 12 pruebas nuevas del asistente: reconocer el modelo que nombra el cliente, sin confundir "kinder especial" con
  "especial mediano", y los límites de WhatsApp en listas y botones.
- NLU reentrenado con 3 intenciones nuevas (`consultar_parques`, `elegir_parque`, `cotizar_parque`) y la entidad
  `parque`. F1 de intenciones: 0,918 en total; `elegir_parque` 1,000, `cotizar_parque` 0,971 y `consultar_parques`
  0,928.
- Conversación completa con el simulador: lista → fotos → cotización → reunión solicitada.

---

## 13. Anulación de pedidos (R-22, historia de usuario 19)

**Afecta a:** requisitos funcionales, casos de uso ("anular pedido"), diagrama de estados del pedido, reglas de negocio
y matriz de permisos por rol.

**Qué cambió:**
- El estado `CANCELADO` ya existía, pero ninguna acción lo aplicaba. Ahora el Administrador anula un pedido desde su
  ficha, con un **motivo obligatorio** que queda en el historial inmutable con la fecha, la hora y su nombre.
- **Solo antes de la producción:** desde Cotizado, Reunión solicitada, Reunión agendada o Revisión de stock. Una vez
  iniciada la producción ya no se puede anular.
- **Pagos:** si el pedido tiene pagos sin anular, se rechaza con un mensaje que lo explica. Primero se anulan los pagos,
  cada uno con su motivo (por ejemplo, "devolución del anticipo").
- **Madera:** en esos estados todavía no se descontó (la salida de inventario se registra al pasar a producción), así
  que anular no toca el inventario. Una prueba automática lo verifica, y el servidor además rechaza anular un pedido
  que tenga una salida de madera.
- **Concurrencia optimista:** la ficha envía el estado que mostraba. Si el pedido cambió mientras tanto (por ejemplo,
  alguien inició la producción), la anulación se rechaza y pide actualizar la ficha.
- **Ventas y Taller** no ven el botón, y la API les responde 403.
- Un pedido anulado no recibe pagos ni reuniones y no entra a producción. El cliente tampoco puede pedir la reunión
  desde el asistente.
- En **Ventas**, los anulados no aparecen en la bandeja; se ven con el filtro "Anulados".
- Ventas ya no figura con permiso de "cancelar" en la matriz de roles: anular es solo del Administrador.
- **Sin aviso al cliente:** anular no le envía ningún WhatsApp (decisión del 9 de diciembre). Es una acción interna;
  si corresponde, el asesor habla con el cliente.

**Arreglo de concurrencia encontrado al probarlo:**
- Al bloquear un pedido (`SELECT … FOR UPDATE`) con la consulta que une el pedido con su estado, PostgreSQL descartaba la
  fila si otra transacción cambiaba el estado mientras se esperaba el candado, y la API respondía "no existe".
- Ahora primero se bloquea el pedido y después se lee con sus datos.
- Esto vale para todas las operaciones que bloquean un pedido: pagos, inicio de producción, avance de fases y
  anulación.

**Cifras nuevas:**
- **Endpoint:** `POST /api/ventas/pedidos/:codigo/anular` (solo Administrador). `GET /api/ventas/pedidos` acepta
  `?estado=CANCELADO`.
- **Migraciones:** ninguna (siguen siendo 10).
- **Pruebas del backend:** 184 en 19 suites; 12 nuevas, una por regla. Cubren:
  - los cuatro estados anulables y que la madera no cambia;
  - el motivo obligatorio y los permisos;
  - los pagos vigentes y una vez iniciada la producción;
  - la ficha desactualizada y dos anulaciones simultáneas;
  - que un pedido anulado no se reactive y el filtro de Ventas.
- **Pruebas del asistente:** 51, sin cambios.

---

## 14. Reportes básicos (R-16, historia de usuario 14)

**Afecta a:** requisitos funcionales, casos de uso ("generar reportes"), interfaz (pantalla nueva) y matriz de permisos.

**Qué cambió:**
- Pantalla nueva **Reportes**, solo para el Administrador. Ventas y Taller no la ven en el menú, y la API les responde
  403.
- Se elige el reporte y un rango de fechas (por defecto, el mes actual), con botones "Este mes" y "Mes anterior".
- Los días se toman completos en **hora de Bolivia**: un pago registrado a las 23:45 del 30 de noviembre cuenta en
  noviembre, aunque en UTC ya sea 1 de diciembre.
- La vista previa muestra los totales, el detalle y una nota que explica cómo se calcula cada cifra. Lo que se ve es
  exactamente lo que se exporta.
- **Exportación:** a **Excel (CSV)** y a **PDF**.
  - El CSV usa UTF-8 con BOM, separador ";" y coma decimal, para que Excel en español abra bien las tildes y tome las
    cifras como números.
  - El PDF tiene el mismo estilo que la proforma: hoja horizontal y encabezado de tabla repetido en cada página
    numerada.

**Los tres reportes:**

| Reporte | Qué lista | Totales |
|---|---|---|
| Cobros | Pagos registrados en el rango: fecha, pedido, cliente, método, monto, referencia, quién lo registró y, si se anuló, el motivo | Por método de pago, total cobrado y, aparte, los anulados (no suman) |
| Pedidos | Pedidos creados en el rango: código, fecha, cliente, producto (portón con medidas y madera, o parque), estado actual, precio referencial, precio acordado, pagado y saldo | Por estado, y total sin los anulados (un anulado tiene saldo 0) |
| Consumo de madera | m² que salieron del inventario por tipo de madera: lo que descontaron los pedidos al iniciar su producción y lo que restaron los ajustes manuales | m² por pedidos, cantidad de pedidos, m² por ajustes y total |

**De dónde salen los datos:**
- **Cobros:** la tabla `pagos`.
- **Pedidos:** `pedidos`, con sus pagos vigentes.
- **Consumo de madera:** `movimientos_inventario`.
  - Cada pedido deja una salida (tipo `SALIDA`, con el pedido) cuando inicia su producción.
  - Los ajustes que restaron stock quedan como `AJUSTE` con cantidad negativa.
  - Se suman aparte porque un parque no descuenta madera solo: su madera se registra con un ajuste.

**Cifras nuevas:**
- **Endpoints** (solo Administrador):
  - `GET /api/reportes/:tipo?desde=AAAA-MM-DD&hasta=AAAA-MM-DD` (vista previa; `tipo` = `cobros`, `pedidos` o
    `madera`);
  - `GET /api/reportes/:tipo/csv` y `GET /api/reportes/:tipo/pdf`.
- **Migraciones:** ninguna (siguen siendo 10).
- **Pruebas del backend:** 199 en 20 suites; 15 nuevas. Cubren:
  - los totales de cada reporte con datos conocidos;
  - los pagos anulados;
  - el borde del rango en hora de Bolivia;
  - el formato del CSV (BOM, separador, coma decimal y comillas);
  - el PDF de varias páginas;
  - las fechas inválidas;
  - el acceso denegado a Ventas y Taller.
- **Pruebas del asistente:** 51, sin cambios.

---

## 15. Guía de pruebas de aceptación (UAT) para la validación

**Afecta a:** capítulo de pruebas (plan de pruebas de aceptación) y cronograma del Sprint 7.

**Qué cambió:**
- La guía [docs/UAT_MACHOBOL.md](UAT_MACHOBOL.md) se prepara para la validación con el personal y con clientes, del 14 al
  23 de diciembre, sobre el **sistema desplegado**: el panel en https://machobol.duckdns.org y el asistente en el
  WhatsApp del negocio.
- **UAT-01** (acceso) comprueba el login y la conexión segura: http:// redirige a https://.
- **UAT-07** (asistente) se hace desde un WhatsApp real.
- Los dos conservan su variante local como nota.
- La preparación indica:
  - qué versión anotar (el commit del servidor);
  - que el número de prueba de Meta solo responde a los números autorizados (máximo 5);
  - que los datos de prueba se crean conversando con el asistente, no con scripts de demostración sobre la base de
    producción, y se limpian al terminar.

**Casos nuevos (12):**
- **Anulación de pedidos (UAT-26 a 31):**
  - anular con motivo y verificar el historial, el filtro "Anulados" y que la madera no cambia;
  - intentar sin motivo;
  - intentar con un pago vigente;
  - que no se ofrezca en producción;
  - que Ventas y Taller no vean el botón;
  - una ficha desactualizada en otra pestaña.
- **Reportes (UAT-32 a 37):**
  - filtrar por rango;
  - comparar los totales con lo registrado en las fichas y en el inventario;
  - exportar a Excel y a PDF;
  - que Ventas y Taller no accedan.

**Cifras nuevas:**

| Módulo | Casos |
|---|---|
| Logística y trazabilidad | 9 |
| Asistente (WhatsApp) | 6 |
| Anulación de pedidos | 6 |
| Reportes | 6 |
| Acceso | 3 |
| Inventario | 2 |
| Catálogo (maderas y parques) | 2 |
| Pagos | 2 |
| Ventas | 1 |
| **Total** | **37** |

- **Endpoints, migraciones y pruebas automatizadas:** sin cambios (199 del backend y 51 del asistente).

---

## 16. Pruebas de estrés y de resistencia (objetivo específico 6, R-14)

**Afecta a:** capítulo de pruebas (pruebas no funcionales), cumplimiento del objetivo específico 6 y del requisito R-14.
Hasta ahora solo había pruebas de carga (`npm run pruebas:rendimiento`).

**Qué cambió:** script nuevo `npm run pruebas:estres`, con [autocannon](https://github.com/mcollina/autocannon).
- **Estrés:** sube las conexiones simultáneas por niveles (10, 25, 50, 100, 200 y 400; 20 s cada uno) contra tres
  endpoints:
  - la salud de la API y la base;
  - el cálculo de una cotización;
  - el webhook de WhatsApp, con una firma HMAC válida y un identificador de mensaje distinto en cada solicitud, como
    los que envía Meta.
- **Resistencia:** mantiene una carga moderada durante 5 minutos (10 conexiones por endpoint, los tres a la vez) y mide
  cada minuto por separado, junto con la memoria de la API, para ver si el sistema se degrada con el tiempo.
- **Seguridad:** levanta su propia API contra una base **local** y se niega a correr contra otra.
  - WhatsApp queda en modo simulado, así que no sale ningún mensaje.
  - Rasa queda apagado: el webhook se mide hasta su respuesta 200; la respuesta del bot sigue en segundo plano.
- **Informe:** se guarda en Markdown y escribe las definiciones que usa:
  - **fallidas** = (errores, incluidos los timeouts de 10 s, + respuestas que no son 2xx) / (respuestas + errores);
  - **punto de quiebre** = el primer nivel con más de 1 % de fallidas **o** con el p97,5 por encima del doble del
    umbral de aceptación (2 × 500 ms);
  - **resistencia estable** = ninguna ventana quiebra, el p97,5 final no supera 1,5 veces el inicial y la API sigue
    respondiendo;
  - **integridad del webhook** = cada mensaje aceptado con 200 quedó registrado en la base.

**Resultados** (5 de diciembre de 2026; equipo de desarrollo: Ryzen 5 5600G, 12 hilos, 32 GB, PostgreSQL local; el
cliente de carga y la API corren en el mismo equipo):

| Conexiones | Salud: sol./s · p97,5 | Cotización: sol./s · p97,5 | Webhook: sol./s · p97,5 |
|---|---|---|---|
| 10 | 6.988 · 1 ms | 1.998 · 6 ms | 1.970 · 7 ms |
| 25 | 7.723 · 4 ms | 1.931 · 16 ms | 1.844 · 22 ms |
| 50 | 7.637 · 9 ms | 1.873 · 32 ms | 1.931 · 76 ms |
| 100 | 6.932 · 21 ms | 1.933 · 63 ms | 1.856 · 148 ms |
| 200 | 7.713 · 31 ms | 1.975 · 122 ms | 1.969 · 152 ms |
| 400 | 7.446 · 84 ms | 2.095 · 242 ms | 2.061 · 331 ms |

- **Sin punto de quiebre hasta 400 conexiones** en los tres endpoints, con **0 % de solicitudes fallidas**.
- La capacidad de los endpoints que usan la base se estabiliza en unas **2.000 solicitudes por segundo**. A partir de
  ahí, más conexiones solo aumentan la espera: a 400 conexiones, el p97,5 sigue por debajo de 350 ms, lejos del límite
  de 1.000 ms.
- **Resistencia: estable.**
  - Las 5 ventanas sin fallas y con la memoria de la API plana (unos 505 MB): no hay fuga.
  - En los minutos 3 y 4 el rendimiento bajó a la mitad (p97,5 de hasta 250 ms en la cotización) y en el 5 se
    recuperó. Coincide con el mantenimiento automático de PostgreSQL (autovacuum) sobre la tabla de mensajes, que la
    misma prueba llevó a unas 960.000 filas.
- **Integridad:** los 355.390 webhooks aceptados quedaron registrados, y además todos recibieron su respuesta en segundo
  plano.

**Limitaciones:**
- Son cifras del equipo de desarrollo. El servidor desplegado (EC2 t3.small, 2 vCPU y 2 GB) tiene menos recursos;
  medirlo es tarea del Sprint 7.
- El volumen probado (unas 2.000 solicitudes por segundo) supera en varios órdenes de magnitud el tráfico esperado de
  MACHOBOL.

**Cifras nuevas:**
- **Endpoints:** sin cambios.
- **Migraciones:** sin cambios (10).
- **Pruebas automatizadas:** sin cambios (199 del backend y 51 del asistente en este punto).
- **Script nuevo:** `npm run pruebas:estres`.

---

## 17. Indicadores de la tesis calculados con los datos del sistema

**Afecta a:** capítulo de resultados (Tablas 3 y 4: valores "después"), metodología de medición de los indicadores.

**Qué cambió:** script nuevo `npm run indicadores -- --desde AAAA-MM-DD --hasta AAAA-MM-DD`.
- **Seguridad:** corre en **una transacción de solo lectura** (`REPEATABLE READ READ ONLY`). PostgreSQL rechaza
  cualquier escritura, así que se puede correr contra la base de producción, y además todos los datos salen de la
  misma foto. Una prueba automática lo verifica.
- **Salida:** un informe en Markdown con cada indicador, su definición y su resultado, para copiar a la tesis, y un CSV
  con los mensajes que el asistente no entendió.
- **Valores reales:** salen de correrlo contra Supabase después de la validación (por ejemplo, del 14 al 23 de
  diciembre).

**Definiciones** (el rango toma días completos en hora de Bolivia):

| Indicador | Definición | Cálculo |
|---|---|---|
| **I2, Tabla 3:** tiempo de respuesta del agente | Segundos desde que el sistema recibe un mensaje de un cliente hasta la siguiente respuesta saliente al mismo cliente | Se excluyen las plantillas de aviso (las inicia el sistema, no responden a un mensaje). Sin respuesta en 10 minutos, el mensaje se informa aparte. Se dan promedio, mediana, percentil 95 y n |
| **I1, Tabla 4:** tiempo de generación de una cotización | Desde el inicio de la conversación que terminó en un pedido hasta que se creó el pedido y se envió su proforma | **Inicio de la conversación:** el primer mensaje del cliente, o el primero tras 2 horas sin escribir (la misma regla de sesión del asistente). **Fin:** el envío del documento «Proforma <código>.pdf». Solo pedidos de WhatsApp; los que no tienen proforma se informan aparte |
| **I2, Tabla 4:** índice de quiebres de stock | Porcentaje de los pedidos que intentaron iniciar la producción y quedaron en revisión de stock | Intento = paso de la venta a «En producción» o a «Revisión de stock», según el historial. Quiebre = pasó alguna vez por «Revisión de stock». Cada pedido cuenta una vez, en el período de su primer intento |
| **I3, Tabla 4:** pedidos con trazabilidad completa | Porcentaje de los pedidos creados en el período cuyo historial registra cada cambio de estado y de fase, sin saltos | Ver las cuatro condiciones debajo de esta tabla |

**Condiciones de la trazabilidad completa (I3):**
1. El historial tiene el registro de alta.
2. Cada registro parte del estado y la fase en que terminó el anterior.
3. Las fases cambian de a una (y al entrar a producción, a la fase 1).
4. El último registro coincide con el estado y la fase actuales.

**Datos de contexto que también informa:** conversaciones, clientes únicos, mensajes entrantes y salientes (y cuántos
son plantillas), y pedidos por producto, por canal y anulados.

**Mensajes no entendidos (para reentrenar):**
- Se exportan a CSV, sin teléfonos (el cliente va con su número interno), con columnas vacías para proponer y aprobar
  la intención.
- Ese CSV alimenta el procedimiento de reentrenamiento (sección 18).

**Cómo se registran hoy las fallas del asistente** (lo que se encontró al revisarlo):
- Los **avisos al encargado** ("el asistente no pudo responder a un cliente") **no se guardan en la base**: quedan solo
  en el log de la API, que Docker rota.
- Lo que sí queda es la **respuesta al cliente**, guardada en `mensajes_whatsapp`:
  - «Disculpe, no le entendí», cuando la confianza de la intención queda bajo el umbral (`nlu_fallback`);
  - «Disculpe, en este momento no puedo responderle», cuando Rasa no respondió.
  - Con eso se reconocen hoy.
- **Limitaciones:**
  - la frase «Disculpe, no le entendí.» también aparece dentro de un formulario cuando la intención sí se entendió,
    pero el mensaje no traía el dato pedido;
  - no se guarda qué intención detectó el modelo ni con qué confianza, porque Rasa guarda las conversaciones solo en
    memoria.

**Propuesta para registrarlas mejor:** se eligió la **opción A** (9 de diciembre); está implementada (sección 19).
- **Opción A, recomendada:**
  - Al caer en `nlu_fallback`, el asistente ejecuta una acción que envía a la API la frase y las tres intenciones
    más probables con su confianza. Quedan en una tabla nueva, `mensajes_no_entendidos`, con una migración.
  - Registra exactamente las frases no entendidas, y no cambia la seguridad de Rasa.
  - Exige reentrenar, porque cambia una regla.
- **Opción B:**
  - Guardar en cada mensaje entrante la intención y la confianza que detectó Rasa (dos columnas nuevas), leyéndolas de
    su API después de cada respuesta.
  - Mide todos los mensajes y no exige reentrenar.
  - Pero hay que habilitar la API de Rasa (`--enable-api`, con token, solo en la red interna).

**Cifras nuevas:**
- **Endpoints:** sin cambios.
- **Migraciones:** sin cambios (10).
- **Pruebas del backend:** 214 en 21 suites; 15 nuevas, sobre conversaciones con tiempos conocidos. Cubren cada
  indicador, la revisión de trazabilidad (completa y con cada tipo de falla), las estadísticas, el CSV sin teléfonos y
  que la transacción rechaza escrituras.
- **Pruebas del asistente:** 51 en este punto.
- **Script nuevo:** `npm run indicadores`.

---

## 18. Procedimiento de reentrenamiento del NLU con conversaciones reales

**Afecta a:** mantenimiento del asistente, metodología de mejora continua del NLU y plan de trabajo posterior a la
validación.

**Qué cambió:** queda preparado y documentado el procedimiento
([docs/REENTRENAMIENTO_NLU.md](REENTRENAMIENTO_NLU.md)). Se aplicará cuando haya conversaciones reales de clientes:
después de la validación del 14 al 23 de diciembre y, luego, de forma periódica.

**Pasos:**
1. **Exportar** las frases no entendidas del período con `npm run indicadores` (sección 17). El CSV no lleva
   teléfonos.
2. **Proponer:** el asistente de código propone, para cada frase, una de las intenciones del asistente (o "ninguna",
   si no debe entrenarse) y explica por qué.
3. **Aprobar:** el responsable del proyecto revisa las propuestas y marca en el CSV las que acepta. **Ninguna frase
   entra al entrenamiento sin aprobación.**
4. **Agregar:** `scripts/agregar_ejemplos.py` incorpora a `data/nlu.yml` solo las frases aprobadas.
   - Descarta las que ya existen en cualquier intención y las intenciones inexistentes, y explica cada descarte.
   - Conserva la forma en que escriben los clientes: faltas, abreviaturas, sin tildes.
5. **Validar:**
   - comprobación de los datos (`rasa data validate`), reentrenamiento y validación cruzada de 5 particiones;
   - `scripts/resumen_validacion.py` exige un **F1 ponderado de intenciones de al menos 0,85** y compara cada
     intención con la validación anterior;
   - si no se cumple, el modelo no se despliega.
6. **Registrar y desplegar:** commit de los ejemplos y de las cifras nuevas, y despliegue del modelo.

**Línea base:** F1 ponderado de intenciones de **0,918**, con 16 intenciones y 488 ejemplos (validación cruzada del 2
de diciembre de 2026).

**Cifras nuevas:**
- **Endpoints y migraciones:** sin cambios.
- **Pruebas del asistente:** 58; 7 nuevas. Cubren:
  - que se agreguen solo las frases aprobadas, en su intención y sin alterar el resto del archivo;
  - los descartes de repetidas e intenciones inexistentes;
  - el modo de simulación;
  - un CSV guardado desde Excel;
  - el umbral de 0,85.
- **Pruebas del backend:** 214, sin cambios.

---

## 19. Registro de los mensajes que el asistente no entiende

**Afecta a:** diseño del asistente (manejo de mensajes no entendidos), modelo de datos (tabla nueva), mantenimiento del
NLU y medición de la calidad del asistente.

**Qué cambió** (opción A de la sección 17, elegida el 9 de diciembre):
- Cuando la confianza de la intención queda bajo el umbral (`nlu_fallback`), el asistente sigue respondiendo
  «Disculpe, no le entendí», y además **registra el mensaje en el momento**: la frase, las **tres intenciones que el
  modelo consideró más probables, con su confianza**, y el formulario en curso, si lo había (cotización de un portón o
  confirmación del pedido).
- Lo hace una acción del asistente que envía los datos a la API interna, en la tabla nueva `mensajes_no_entendidos`.
  Los botones no se registran, y si la API no responde, la conversación sigue igual.
- **Indicadores:** `npm run indicadores` toma de ahí los no entendidos.
  - El CSV muestra qué creyó entender el modelo, lo que facilita proponer la intención correcta en el procedimiento de
    reentrenamiento (sección 18).
  - El informe agrega la **tasa de mensajes no entendidos**: no entendidos / mensajes entrantes × 100.
- Se descarta la otra opción, que exigía habilitar la API de Rasa: Rasa sigue sin API expuesta.
- **Anulación de pedidos:** se decidió no avisar al cliente por WhatsApp (sección 13).

**Ejemplo, probado con el simulador:**

| Mensaje | Intención detectada | Otras intenciones | Durante |
|---|---|---|---|
| perro gato casa | consultar_productos (0,23) | consultar_parques (0,13), confirmar (0,11) | — |
| jajaja | elegir_madera (0,34) | consultar_parques (0,34), consultar_productos (0,09) | cotización de portón |

**Limitación:** solo se registran los mensajes con confianza baja.
- Una frase que el modelo clasifica con confianza alta pero en la intención equivocada no se detecta. En la prueba,
  «blablabla ñññ zzz» se tomó como «hablar con asesor».
- Esas frases se descubren revisando conversaciones o con los casos de prueba de aceptación.

**Cifras nuevas:**
- **Migración 11** (`1793620810000_registro-de-no-entendidos`): **17 tablas** del sistema y **11 migraciones**.
  Supabase muestra 18 tablas, con `pgmigrations`.
- **Endpoint interno:** `POST /api/internal/no-entendidos` (solo el asistente, con su token de servicio).
- **Pruebas del backend:** 220 en 21 suites; 6 nuevas. Cubren:
  - el registro con sus intenciones y formulario;
  - las validaciones (cliente desconocido, mensaje vacío, más de 3 intenciones, confianza fuera de 0 a 1);
  - el token de servicio;
  - el CSV con la intención detectada.
- **Pruebas del asistente:** 62; 4 nuevas (las intenciones probables sin `nlu_fallback` y qué textos se registran).
- **Modelo:** reentrenado porque cambiaron 3 reglas. Los datos del NLU no cambiaron, así que el F1 de intenciones
  sigue en 0,918.

---

## 20. Parques por gama, con una tarjeta y foto por modelo

**Afecta a:** diseño del asistente (catálogo de parques en WhatsApp) y casos de prueba (UAT-24).

**Qué cambió** (9 de diciembre, a pedido del negocio):
- **Antes:** la lista de los 8 parques era de texto, y las fotos aparecían recién al elegir un modelo.
- **Ahora:** «Ver parques» pregunta la gama y luego envía una **tarjeta por modelo**: su foto, nombre y precio, con los
  botones **Cotizar este parque**, **Más fotos** y **Otras gamas**. La sección 12 describe el flujo completo.
- **Por qué por gama y no los 8 juntos:** WhatsApp limita cuántos mensajes seguidos recibe un mismo cliente (del orden
  de uno cada 6 segundos, con algo de margen para ráfagas).
  - Ocho fotos de golpe agotarían ese margen, y las respuestas siguientes (la cotización, la proforma) podrían ser
    rechazadas (error 131056 de Meta).
  - Por gama, cada paso envía como máximo 4 tarjetas.
- La aclaración del precio referencial («el precio final, la instalación y el traslado se acuerdan con un asesor») va
  solo en la última tarjeta, para no repetirla en todas.
- Un modelo sin fotos se muestra como tarjeta de texto con los mismos botones.
- **Fotos (22 de diciembre):** se agregaron las del Municipal Mediano, que no tenía, y las del Kinder Grande, que tenía
  una sola; ahora los 8 modelos tienen foto. Son provisorias, autorizadas por el dueño para el proyecto. Las
  definitivas, de mejor calidad, se tomarán antes de la puesta en marcha. Entraron con la migración 12, que solo
  actualiza las fotos de esos dos parques.

**Cifras nuevas:**
- **Endpoints y migraciones:** sin cambios.
- **Pruebas del asistente:** 66. Se reemplazaron las 3 de la lista anterior por 7 nuevas: gamas, búsqueda de la gama
  escrita, pregunta por gama, botones y tarjetas.
- **Pruebas del backend:** 220, sin cambios.
- **Modelo:** reentrenado (entidad nueva `gama`). El NLU no cambió: F1 de intenciones 0,918.
- Probado de punta a punta con el simulador: gama por botón y escrita, «Más fotos», «Otras gamas» y la cotización
  desde una tarjeta.

---

## 21. Cotización de portones por la encargada de ventas

**Afecta a:** proceso de venta (sección 1), requisitos funcionales, casos de uso y diagramas de actividades y de
estados, modelo de datos, diseño del asistente, avisos (sección 3), indicador I1 (sección 17) y casos UAT.

**Qué pidió el dueño** (22 de diciembre):
- Que el asistente **ya no ponga precios automáticos a los portones**: el precio lo fija la encargada de ventas.
- Que el cliente **no sepa si hay poco stock** de madera: es información solo para el personal.
- Que en los accesorios se puedan elegir **los dos a la vez** (motor y puerta de ingreso).
- Los parques no cambian: siguen con su precio fijo de catálogo.

**Nuevo flujo de un portón:**
1. **Catálogo de diseños:** el asistente envía una tarjeta con foto por cada diseño del tipo de portón elegido, y la
   opción «Otro diseño». Si todavía no hay diseños cargados para ese tipo, salta este paso.
2. **Medidas referenciales:** el cliente da el ancho y el alto y el asistente las confirma, como antes. Las medidas
   finales se confirman con el asesor.
3. **Madera:** solo los nombres de las maderas, sin precio ni stock.
4. **Accesorios:** Motor, Puerta de ingreso, Motor y puerta o Ninguno, sin precios.
5. **Ubicación:** el cliente envía su ubicación desde WhatsApp (📎 → Ubicación) o escribe la dirección (barrio, calle,
   número y alguna referencia). Reemplaza la pregunta «¿la instalación es fuera de la ciudad?»: con la ubicación, la
   encargada incluye el traslado en el precio.
6. **Solicitud:** el asistente resume lo pedido y avisa que la encargada de ventas le enviará la proforma con el precio
   por el mismo chat **en menos de 24 horas**. El pedido queda en el estado nuevo **Cotización solicitada**.
7. **Ventas cotiza:** en el panel, la solicitud aparece primera en la bandeja (filtro «Por cotizar»), con su tiempo de
   espera. La ficha muestra un **precio sugerido interno** (la fórmula por m² de siempre, con su desglose), el diseño,
   la dirección y un enlace a Google Maps. La encargada escribe su precio y una nota opcional y pulsa **Enviar
   cotización**.
8. **El cliente recibe** el precio, la proforma en PDF con ese precio y los botones «Sí, agendar», «Tengo dudas» y
   «Ahora no». Si pasaron más de 24 horas desde su último mensaje, WhatsApp solo permite plantillas aprobadas: va la
   plantilla `machobol_cotizacion_lista`, con el botón «Ver proforma».
9. Desde ahí, **todo sigue igual:** reunión con el asesor → anticipo del 50 % → producción.

**Reglas que hace cumplir el sistema:**
- Mientras la solicitud espera el precio, no hay proforma, ni pagos, ni precio acordado (la API responde 409).
- El precio cotizado debe ser mayor que 0 y queda en el historial inmutable, con quién lo envió y cuándo.
- La validez de la cotización (15 días) se cuenta desde que Ventas la envió.
- Concurrencia optimista, como en el resto de la ficha: si otra persona la cotizó mientras se veía, se rechaza.
- El Admin puede anular una solicitud con motivo, igual que una cotización.
- El cliente que pregunta por su pedido ve «solicitud de cotización en revisión», sin precio.

**Modelo de datos (migración 13, `1793620812000_cotizacion-de-portones-por-ventas`):**
- Estado nuevo `COTIZACION_SOLICITADA`, antes de `COTIZADO` (9 estados).
- Tabla nueva `disenos_porton`: código, tipo de portón, nombre, descripción, fotos y si está activo. Tiene RLS, como las
  demás (19 tablas), y empieza vacía hasta que lleguen las fotos de los portones.
- En `pedidos`: diseño elegido, dirección de la instalación, latitud y longitud, precio cotizado, nota, quién cotizó y
  cuándo. `total_exacto` queda como el precio sugerido interno; `total_final` nace igual al precio cotizado.

**Avisos (sección 3):** el encargado recibe «🧾 Nueva solicitud de cotización de portón», con el cliente, lo pedido, la
dirección, el enlace a Google Maps y el precio sugerido (interno). El aviso de reunión indica el precio cotizado.

**Asistente:**
- Intenciones nuevas: `elegir_diseno`, `compartir_ubicacion`, `aceptar_cotizacion` y `ver_cotizacion`.
- Entidades nuevas: `diseno`, `latitud`, `longitud` y `direccion`.
- El servidor convierte la ubicación que envía WhatsApp en un mensaje con sus coordenadas para el asistente.
- La dirección escrita se toma solo cuando el asistente la pidió, y sus números («calle 21») no cambian las medidas.

**Indicador I1 (sección 17):** en un portón cotizado por Ventas, el tiempo de generación de la cotización termina
cuando Ventas la envía; en un parque, al enviar la proforma, como antes. El informe cuenta cuántos pedidos cotizó
Ventas. Conviene explicarlo en la metodología: el tiempo incluye la revisión humana, que es parte del proceso del
negocio.

**Pendiente del negocio:**
- ~~Las fotos de los diseños de portón y las maderas reales~~: llegaron el 23 de diciembre (sección 22).
- Probar el flujo con la encargada de ventas.

**Cifras nuevas:**
- **Migraciones:** 13.
- **Endpoints:** `POST /api/internal/solicitudes-porton` reemplaza a `POST /api/internal/cotizaciones`, y es nuevo
  `POST /api/ventas/pedidos/:codigo/cotizar` (Admin y Ventas).
- **Plantilla nueva de WhatsApp:** `machobol_cotizacion_lista`, con botones de respuesta rápida.
- **Pruebas del backend:** 237 en 22 suites; la suite nueva `cotizacion-porton.test.js` cubre la bandeja, la ficha,
  los bloqueos 409, la validación, el envío dentro y fuera de las 24 horas, el flujo posterior y la anulación.
- **Pruebas del asistente:** 99; 32 de la solicitud de portón (diseños, ubicación, dirección escrita, sin precios ni
  stock, solicitud, «Sí, agendar» y «Ver proforma»).
- **NLU:** 20 intenciones y 547 ejemplos. Validación cruzada de 5 particiones: F1 de intenciones **0,888** (mínimo
  0,85; antes, 0,918 con 16 intenciones) y de entidades 0,898.
  - La intención más baja es `ver_cotizacion` (0,714): a veces se confunde con `aceptar_cotizacion`. Si «acepto la
    proforma» se lee como «ver la proforma», el cliente recibe la proforma con el botón «Sí, agendar», así que no se
    pierde.
  - Un primer intento dio 0,897, pero «de acuerdo» y «confirmo» se leían como aceptar una cotización, y en medio de
    una solicitud eso la cerraba. Se corrigieron los ejemplos (los de aceptar siempre nombran la cotización, la
    proforma, el precio o la reunión) y, si igual pasa al confirmar las medidas, cuenta como confirmación.
- **Guía UAT:** 41 casos (UAT-07 a 09 actualizados; UAT-38 a 41 nuevos).

## 22. Diseños de portón y material de cada diseño

**Afecta a:** catálogo de productos, diseño del asistente, modelo de datos, inventario, proforma y casos UAT.

**Qué envió el dueño** (23 de diciembre):
- Fotos de **cinco diseños** de portón (provisionales: para el lanzamiento se tomarán fotos de mejor calidad):
  - Batientes: «Rombo de madera» y «Vertical de aluminio».
  - Corredizos: «Horizontal de madera con aluminio», «Horizontal de aluminio» y «Vertical de aluminio».
- Una primera lista de **materiales**: aluminio, tajibo, tarara amarilla, tarara morada, mara y roble. El mismo día
  la reemplazó la lista de maderas de la reunión sobre el inventario (sección 23).
- También envió fotos de un portón **elevadizo de paneles**; por decisión del dueño, ese tipo queda fuera por ahora.

**Regla nueva: el diseño define el material.**
- Si el cliente elige un diseño de **aluminio**, el asistente no pregunta el material: ya queda elegido.
- Si elige un diseño de **madera**, solo le ofrece las maderas.
- Si elige «Otro diseño» (o no hay diseños cargados), le ofrece todos los materiales y pregunta «¿En qué material
  quiere su portón?».
- Si el cliente había nombrado antes un material que no corresponde al diseño, el asistente se lo vuelve a preguntar.
- La API lo hace cumplir: una solicitud con un diseño de aluminio y una madera (o al revés) se rechaza.

**Modelo de datos (migración 14, `1793620813000_materiales-y-disenos-de-portones`):**
- Tipo nuevo `tipo_material` (`MADERA` o `ALUMINIO`; 9 tipos enumerados).
- `inventario_madera.material`: el aluminio se lleva en el mismo inventario, en m², como un material más.
- `disenos_porton.material`: el material del diseño (vacío = cualquiera).
- Los cinco diseños con sus fotos, que se sirven desde el panel (`frontend/public/portones`).

**Panel e inventario:** al crear o editar una madera, el Admin elige el **material** (Madera o Aluminio) y sus precios
por m² (internos: forman el precio sugerido). En la tabla de stock el aluminio lleva la etiqueta «aluminio».

**Nombres y proforma:**
- El aluminio se nombra sin espesor («Aluminio», no «Aluminio 1″»): el espesor solo clasifica las maderas.
- Al cliente, el asistente nombra cada material sin espesor, salvo que la misma especie tenga dos espesores.
- La proforma de un portón de aluminio no dice «de madera»; la de uno de madera sigue nombrando la madera elegida.

**Cifras nuevas:**
- **Migraciones:** 14. **Diseños de portón:** 5.
- **Pruebas del backend:** 239 en 22 suites (nuevas: el diseño define el material y el aluminio en el inventario).
- **Pruebas del asistente:** 104 (5 nuevas del material del diseño).
- **NLU:** sin cambios (no hizo falta reentrenar).
- **Guía UAT:** 42 casos (UAT-42 nuevo).

## 23. Situación actual del inventario de madera y maderas del negocio

**Afecta a:** diagnóstico de la situación actual (planteamiento del problema), requisitos del inventario, catálogo de
maderas, diseño del asistente y casos UAT.

**Qué dijo el dueño** (reunión del 23 de diciembre), a la pregunta de cómo se registran los ingresos de madera y el
consumo de la producción:
- **No hay registro** de ninguno de los dos.
- Compra una cantidad de madera y se va usando.
- El personal le avisa cuando se está acabando.

**Dónde va en el documento:** en el diagnóstico de la situación actual. Es el problema que resuelve el módulo de
inventario, que ya estaba en el alcance (Sprint 2) y no cambia:

| Hoy, sin el sistema | Con el sistema |
|---|---|
| La compra de madera no se registra | Cada compra se registra como un ingreso de troca (piezas × ancho en pulgadas × largo en pies), que el sistema convierte a m². Lo hace el Admin o el Taller |
| El consumo no se registra | Cada portón descuenta su madera al iniciar la producción (área × factor de consumo × merma), en una transacción. La madera de un parque se registra con un ajuste, con su motivo |
| No se sabe cuánta madera queda | Stock de cada madera en m², con todos sus movimientos (kardex) y el reporte de consumo de madera |
| El personal avisa cuando se está acabando | Si una madera queda en su stock mínimo o por debajo, después de un pedido o de un ajuste, el sistema avisa al encargado por WhatsApp y el Dashboard la marca |

Además, si al iniciar la producción de un portón falta madera, el pedido queda en «Revisión de stock», se avisa al
encargado. Se reanuda al registrar la compra y pulsar «Iniciar producción» en la ficha del pedido.

**Indicador I2 (quiebres de stock):** como no hay registros anteriores, el valor «antes» del indicador no puede salir
de datos históricos. Conviene tomarlo de la entrevista con el dueño (por ejemplo, cuántas veces al mes se atrasó un
trabajo por falta de madera) y decirlo así en la metodología. El valor «después» sale del sistema (sección 17).

**Puesta en marcha del inventario:**
1. **Inventario inicial:** el Taller cuenta la madera que hay y la registra como un ingreso de troca por cada madera.
2. **Stock mínimo:** el Admin fija el de cada madera, según cuánto tarda en reponerla. Reemplaza el «se está
   acabando» del personal.
3. **Cada compra:** se registra como ingreso de troca el día que llega.
4. **Parques:** la madera usada se registra con un ajuste. Su motivo dice para qué pedido fue.

Si las compras no se registran, el sistema ve menos madera de la que hay, y los portones quedan en «Revisión de
stock» hasta registrarlas. Es el control buscado, pero exige el hábito: va en el manual y en la capacitación del
personal.

**Maderas del negocio:**
- **Portones (10):** tajibo, tarara colorada, tarara amarilla, curupau, paquio, sirari, verdolago, cuta, moradillo y
  roble. Además, el aluminio, para los diseños de aluminio (sección 22).
- **Parques (6):** cuchi, paquio, tarara, tajibo, curupau y cuta.
- **Cómo se cargan:** todas van en el mismo inventario, cada especie una vez. Las que sirven para los dos productos
  (tajibo, paquio, curupau y cuta) comparten el stock.
- **Qué se ofrece en portones:** el asistente ofrece solo las que tienen precio para portones. El cuchi, que es solo
  para parques, se carga sin precios de portón.
- **Cambio de lista:** reemplaza la primera lista (sección 22). Salen la mara y la tarara morada; entran la tarara
  colorada y seis maderas más.

**Cambios en el asistente:**
- **Más de 10 opciones:** una lista de WhatsApp admite 10 opciones, y con «Otro diseño» son 11 (las 10 maderas y el
  aluminio). Antes llegaban como texto numerado, y un número escrito por el cliente podía leerse como una medida.
  - Ahora el asistente pregunta primero «¿Su portón corredizo lo quiere de madera o de aluminio?».
  - Con **Madera**, lista solo las 10 maderas; con **Aluminio**, queda elegido.
  - Con 10 opciones o menos, sigue siendo una sola lista.
- **Nombres a medias:** si el cliente escribe solo «tarara» (o una especie que está en dos espesores), el asistente
  pregunta cuál prefiere, con esas opciones. Antes respondía «No tenemos «tarara»».
- **Tabla de búsqueda del NLU:** se agregaron moradillo, tarara amarilla, tarara colorada, cuta y aluminio. Entran en
  vigor con el próximo reentrenamiento (sección 18). Mientras tanto, el asistente igual las reconoce cuando pregunta
  la madera, porque compara con la base de datos.

**Cambio en el backend:** el aviso «⚠️ Stock bajo» al encargado ahora sale también después de un ajuste que resta
madera, por ejemplo la de un parque. Antes salía solo cuando un pedido descontaba madera.

**Cifras nuevas:**
- **Migraciones y endpoints:** sin cambios.
- **Pruebas del backend:** 240 en 22 suites (nueva: el aviso de stock bajo tras un ajuste).
- **Pruebas del asistente:** 110 (6 nuevas: material primero, nombres a medias y sus funciones).
- **Guía UAT:** 43 casos (UAT-42 actualizado y UAT-43 nuevo: el aviso de stock bajo tras un ajuste).

## 24. Portón elevadizo de paneles y propuesta personalizada de Ventas

**Afecta a:** proceso de venta (secciones 1 y 21), catálogo de productos, requisitos funcionales, casos de uso,
diagrama de actividades de la cotización, diseño del asistente, modelo de datos, proforma y casos UAT.

**Qué pidió el dueño** (23 de diciembre, después de la reunión sobre el inventario):
- **Parques:** que el cliente elija el parque y vea su foto y su precio, sin pedir la madera. El asistente ya
  funcionaba así (secciones 12 y 20) y no cambia. Se mantiene el paso de la gama: WhatsApp limita los mensajes
  seguidos a un mismo cliente, y las 8 tarjetas juntas no llegarían.
- **Portones:** que el cliente vea los tipos (corredizo, batiente y **elevadizo de paneles**), tres portones de ese
  tipo, y que ponga sus medidas. Nada más.
- **Ventas:** la encargada envía en la proforma la propuesta, con los precios, las maderas y lo demás, de forma más
  personalizada.
- Decisiones confirmadas con el dueño: se mantiene la pregunta por la ubicación de la instalación (sirve para el
  traslado), y la proforma lleva **una sola propuesta**; si la encargada quiere ofrecer alternativas (otra madera, otro
  precio), las escribe en el detalle.

**Nuevo flujo de un portón** (reemplaza los pasos 3, 4 y 7 de la sección 21):
1. **Tipo:** tres botones, Corredizo, Batiente y Elevadizo de paneles, con una línea que explica cada uno.
2. **Diseño:** hasta **tres** tarjetas con foto de los diseños de ese tipo, y «Otro diseño».
3. **Medidas referenciales** y su confirmación, como antes.
4. **Ubicación:** como antes.
5. **Solicitud:** el asistente resume lo pedido y avisa que la encargada le enviará, en menos de 24 horas, la proforma
   con su propuesta: la madera, los accesorios y el precio.
6. **Ventas arma la propuesta** en el panel:
   - ve la solicitud: la foto del diseño, las medidas, lo que mencionó el cliente y la ubicación;
   - elige el **material**: solo los que tienen precio por m² para ese tipo de portón, y solo los del material del
     diseño si el diseño lo fija (uno de aluminio, solo aluminio). Si no alcanza el stock, se lo avisa (información
     interna);
   - corrige las **medidas** si ya las conversó con el cliente;
   - marca los **accesorios** compatibles con ese tipo de portón;
   - ve el **precio sugerido** interno (la fórmula por m² con ese material, medidas y accesorios) y puede usarlo;
   - escribe el **precio** y el **detalle de la propuesta** (hasta 1000 caracteres: qué incluye, garantía,
     alternativas), y la envía.
7. **El cliente recibe** el precio y el detalle, la proforma en PDF y los botones de siempre. Desde ahí todo sigue
   igual: reunión → anticipo → producción, que **descuenta la madera que eligió Ventas**, con el área de las medidas
   de la propuesta.

**Si el cliente nombra la madera o un accesorio** («de tajibo», «con motor»), el asistente no lo pregunta ni lo
valida: responde «Lo anoto para nuestra encargada de ventas: ella le propone la madera y los accesorios… en la
proforma» y sigue con la solicitud. Lo anotado llega a Ventas en las observaciones («El cliente mencionó: tajibo,
motor.») y en el aviso al encargado. Si el modelo reconoce que el cliente pide una madera pero no cuál, se anota lo que
escribió, entre comillas.

**Proforma:**
- Un solo renglón con el portón, su material y el precio de Ventas.
- Una sección nueva, **«Detalle de la propuesta»**, con el texto de la encargada, respetando sus saltos de línea.
- En WhatsApp, el mensaje incluye el detalle. Si el mensaje pasa los 1024 caracteres que admite WhatsApp en un mensaje
  con botones, dice «El detalle de la propuesta está en la proforma.». En la plantilla (fuera de las 24 horas), la
  validez va antes del detalle, porque el texto de la plantilla se corta.

**Reglas que hace cumplir el sistema:**
- La solicitud del asistente ya no lleva madera ni accesorios: queda con las medidas, sin madera ni precio por m², y
  sus montos en 0 hasta que Ventas la cotiza.
- La propuesta se rechaza (400) si el material no tiene precio para ese tipo de portón, si no corresponde al material
  del diseño, si un accesorio no es compatible o si una medida queda fuera de 0,30 a 20 m.
- Un portón cotizado siempre tiene material y precio por m² (restricción en la base de datos).
- El historial inmutable registra el precio, el material y el detalle, con quién lo envió y cuándo.
- Lo demás sigue como en la sección 21: sin proforma ni pagos antes de la cotización (409), validez desde el envío y
  concurrencia optimista.

**Modelo de datos (migración 15, `1793620814000_porton-elevadizo-y-propuesta-de-ventas`):**
- `tipo_porton` suma `ELEVADIZO`. El tipo se recrea en lugar de usar `ALTER TYPE … ADD VALUE`, porque las migraciones
  pendientes corren en una sola transacción y un valor agregado así no se puede usar en ella.
- Producto nuevo «Portón Elevadizo de Paneles» (por m²; sus precios por material los fija el Admin en Inventario).
- Diseño nuevo «Paneles color madera», con tres fotos (provisionales, como las demás).
- `ck_pedidos_medidas_completas` permite una solicitud con medidas y sin precio por m²; la nueva
  `ck_pedidos_porton_cotizado` exige material y precio por m² en un portón cotizado.
- Sin tablas nuevas (siguen 19).

**Endpoints:**
- Sale `GET /api/internal/maderas`: el asistente ya no pregunta la madera, y el catálogo que recibe no lista maderas.
- Nuevo `GET /api/cotizaciones/accesorios?tipo_porton=…` (panel): accesorios compatibles (sin precio fijo desde el
  2026-12-27, sección 25).
- `POST /api/ventas/pedidos/:codigo/cotizar` recibe la propuesta completa: material, medidas, accesorios, precio y
  detalle.
- `POST /api/internal/solicitudes-porton` recibe el tipo, las medidas, el diseño, la ubicación y las observaciones.

**Panel:** el formulario de una madera tiene un tercer precio, «Precio portón elevadizo (Bs/m²)», y la tabla de stock
su columna. La ficha de una solicitud muestra «Por cotizar» en el precio hasta que Ventas envía la propuesta.

**Asistente:**
- El formulario pide `tipo_porton`, `diseno`, `ancho`, `alto`, `medidas_confirmadas` y `ubicacion` (antes también
  `tipo_madera` y `accesorios`).
- Slot nuevo `preferencias`, que llena `action_anotar_preferencias` (un mapeo personalizado: Rasa la ejecuta después
  de cada mensaje del cliente, también antes de que empiece la solicitud).
- Salen los slots `tipo_madera`, `madera_id` y `accesorios`, las preguntas de la madera y de los accesorios y el
  módulo que reconocía las maderas de la base de datos. Las intenciones `elegir_madera` y `agregar_accesorio` y sus
  entidades se mantienen, para reconocer lo que el cliente nombra y anotarlo.
- Respuesta nueva `utter_propuesta_de_ventas`.
- NLU: ejemplos y sinónimos del elevadizo («elevadizo de paneles», «de paneles», «seccional», «levadizo») y ejemplos
  con aluminio («que sea de aluminio» se leía como la elección de un parque, y habría cortado la solicitud).
- El catálogo general dice que los portones son corredizos, batientes o elevadizos de paneles, y que la propuesta con
  la madera, los accesorios y el precio la envía Ventas. Ya no lista maderas.
- **Reemplaza** lo que la sección 22 dice del asistente («el diseño define el material»: ahora lo aplica el panel de
  Ventas, y la API lo sigue validando), y los cambios del asistente de la sección 23 («Más de 10 opciones» y «Nombres a
  medias»), que ya no hacen falta.

**Pendiente del negocio:**
- **Precios del elevadizo:** cargarlos en Inventario para cada material. Sin ellos, Ventas no puede proponer un
  elevadizo: no hay material con precio para ese tipo.
- **Fotos:** hay 3 diseños de corredizo, 2 de batiente y 1 de elevadizo. Para mostrar tres por tipo faltan 1 de
  batiente y 2 de elevadizo.
- **Motor del elevadizo:** el catálogo no lo tiene (solo la puerta de ingreso es compatible). Si se vende, se agrega
  como accesorio con una migración; desde la sección 25, sin precio.

**Figuras:** actualizar el diagrama de actividades de la cotización de un portón (sin las preguntas de madera y
accesorios; con «armar la propuesta» de Ventas) y el caso de uso «cotizar portón» del cliente y «enviar propuesta» de
Ventas.

**Cifras nuevas:**
- **Migraciones:** 15. **Productos:** 11 (3 portones y 8 parques). **Diseños de portón:** 6. **Tipos de portón:** 3.
- **Pruebas del backend:** 241 en 22 suites (`cotizacion-porton.test.js` reescrita para la propuesta: material,
  medidas corregidas, detalle largo, plantilla y descuento de la madera elegida por Ventas).
- **Pruebas del asistente:** 103 (salen las de la pregunta de la madera y de los accesorios; nuevas: los tres tipos,
  tres diseños por tipo, lo que el cliente nombra y la solicitud sin madera).
- **NLU:** 20 intenciones y 566 ejemplos. Validación cruzada de 5 particiones: F1 de intenciones **0,892** (mínimo
  0,85; antes, 0,888) y de entidades 0,901 (antes, 0,898). La más baja es ahora `consultar_productos` (0,765), y
  `ver_cotizacion` subió a 0,769.
- **Guía UAT:** 45 casos (UAT-06 a 08, 38, 39 y 42 actualizados; UAT-44 y 45 nuevos).

## 25. Accesorios sin precio fijo

**Afecta a:** cotizador de portones (sección 2.1 del plan), modelo de datos, panel de Ventas, proforma y casos UAT.

**Qué pidió el dueño** (27 de diciembre): que el motor, la puerta peatonal y los demás accesorios no tengan precios
establecidos, porque «eso igual varía».

**Qué cambió:**
- Los accesorios siguen en el catálogo y Ventas los sigue marcando en la propuesta: salen en la proforma («Con motor
  para portón corredizo») y en la ficha del pedido, para que el taller sepa qué lleva el portón. Lo que ya no tienen
  es precio: su costo lo incluye la encargada en el precio que cotiza.
- El precio sugerido (interno) es solo el del portón: área × precio por m² del material. Junto a cada accesorio
  marcado dice «sin precio fijo, no está sumado».
- Si más adelante un accesorio vuelve a tener precio, el cotizador lo suma solo, sin cambiar el código.
- Los pedidos anteriores conservan el precio del accesorio con que se cotizaron.

**Modelo de datos:** migración 16 (`1793620815000_accesorios-sin-precio-fijo`). `accesorios.precio` y
`pedido_accesorios.precio_aplicado` pasan a admitir NULL (sin precio fijo) y se borran los precios de los tres
accesorios (motor corredizo, motor batiente y puerta de ingreso). La reversión vuelve a poner los precios de ejemplo.

**Reemplaza** los precios de accesorios de la sección 2.1 del plan (motor corredizo 1.740, motor batiente 2.088 y
puerta de ingreso 696 Bs): quedan solo como ejemplo en las pruebas unitarias del cotizador.

**Cifras nuevas:**
- **Migraciones:** 16.
- **Pruebas del backend:** 243 en 22 suites (nuevas: un accesorio sin precio no suma, y uno que vuelve a tener precio
  se suma).
- **Guía UAT:** 45 casos (UAT-38 actualizado).

## 26. Inventario inicial con los materiales del dueño

**Afecta a:** puesta en marcha del inventario (sección 23), datos de la demostración y de la validación.

**Qué dijo el dueño** (27 de diciembre): en el taller siempre hay sobrestock de madera.

**Qué se cargó:** los 12 materiales de sus listas (sección 23): las 10 maderas de portones, el aluminio y el cuchi de
los parques. Se cargan con [docs/supabase/cargar-inventario-inicial.sql](supabase/cargar-inventario-inicial.sql), en el
SQL Editor de Supabase:
- **Un solo stock por material.** Cada material tiene su propio stock en m², porque cada uno tiene su precio y no se
  reemplazan entre sí. Al iniciar la producción, el sistema descuenta el área del portón del material que eligió Ventas.
- **Conteo inicial:** a cada material se le registra un ingreso de troca de 250 piezas de 8″ × 10 pies, que equivale a
  154,84 m², con el motivo «Inventario inicial». Un portón típico (4 × 2,2 m) gasta 9,68 m² con la merma del 10 %, y
  uno grande (5 × 2,5 m), 13,75 m², así que cada material alcanza para unos 10 portones grandes. Son cantidades de
  demostración, acordes con el sobrestock, no un conteo real.
- **Stock mínimo:** 30 m² en todos, unos 3 portones. Con este sobrestock casi nunca se llega al mínimo: el aviso de
  stock bajo se demuestra con un ajuste (UAT-43).
- **Precios provisionales:** donde faltaba precio, se puso el de referencia de gerencia (corredizo 2.470 y batiente
  2.500 Bs/m²). El elevadizo lleva 2.500, igual que el batiente, hasta que el dueño dé el suyo. No se pisan los precios
  que el Admin ya había cargado, como los del tajibo. Se cambian en Inventario › Editar. El cuchi no lleva precios de
  portón: es solo para parques.
- **Cedro:** queda inactivo, porque no está en las listas del dueño.

**Se puede volver a ejecutar:** solo registra el conteo en los materiales con menos de 100 m², así que no duplica el
stock. Después de `limpiar-datos-de-prueba.sql`, que deja el stock en 0, se vuelve a ejecutar.

**Cifras nuevas:** sin cambios en migraciones, endpoints ni pruebas. Es una carga de datos, no un cambio del sistema.
