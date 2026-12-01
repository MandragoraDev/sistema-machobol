# MACHOBOL: cambios para incorporar al documento del proyecto de grado

**Fecha de corte:** 1 de diciembre de 2026 (Sprint 6 terminado, Sprint 7 pendiente).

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
- 13 intenciones y 417 ejemplos de entrenamiento.
- Validación cruzada de 5 particiones: **F1 de intenciones = 0,918**.
- Las métricas completas y la figura están en `docs/Diccionario_de_datos_y_validacion_NLU.docx`.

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
- 16 tablas del sistema, creadas con **9 migraciones versionadas**. Supabase muestra 17 porque cuenta también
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
| Ventas | Admin, Ventas | Bandeja de reuniones, agendar, precio acordado, pagos, iniciar producción (con motivo si falta el anticipo) |
| Logística | Todos | Calendario de reuniones e instalaciones, tablero por fases, ficha del pedido (venta, pagos, etapa, historial) |
| Inventario | Todos (lo que cada uno puede editar depende de su rol) | Madera y stock |
| Usuarios | Admin | Gestión de usuarios y resumen de qué puede hacer cada rol |
| Configuración | Admin | Datos del negocio que responde el asistente, anticipo, número para avisos y estado del sistema (API y base de datos) |

---

## 9. Pruebas y resultados medidos

**Afecta a:** capítulo de pruebas y resultados.

**Pruebas automatizadas:**
- **Backend:** 158 pruebas automatizadas en 17 suites (Jest + Supertest), todas aprobadas. Incluyen:
  - la concurrencia por la última madera;
  - la inmutabilidad de pagos e historial;
  - la firma de los webhooks;
  - la ventana de 24 h y las plantillas;
  - los avisos al encargado.
- **Asistente:** 39 pruebas unitarias de las acciones, todas aprobadas. La validación de los datos de entrenamiento de
  Rasa no encontró conflictos entre historias.
- **NLU:** F1 de intenciones de 0,918 (sección 2).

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
| 7 (propuesto) | — | Pruebas finales, catálogo de parques infantiles, reentrenamiento, limpieza de datos de prueba y documentación final |

---

## 11. Figuras y tablas que conviene actualizar o agregar

- **Diagrama de despliegue:** servidor EC2 con los 5 contenedores, Supabase, Meta (WhatsApp) y el navegador del
  usuario (sección 6).
- **Diagrama de estados del pedido:** con los 8 estados (sección 1).
- **Diagrama de secuencia de un mensaje de WhatsApp:** con el recorrido de la sección 6.
- **Casos de uso:**
  - quitar "pagar reserva por QR";
  - agregar "solicitar reunión", "hablar con un asesor", "agendar reunión", "acordar precio", "registrar / anular
    pago", "iniciar producción" y "configurar datos del negocio".
- **Modelo entidad-relación:** con `pagos` y `configuracion_negocio`; sin `pagos_qr`.
- **Cronograma:** sección 10.
