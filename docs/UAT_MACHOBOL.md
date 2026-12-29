# Pruebas técnicas y de aceptación (UAT) — MACHOBOL

Guía para ejecutar las pruebas de aceptación de usuario y medir los tiempos de respuesta de la API.
Cada caso tiene pasos y un resultado esperado; quien prueba marca **✔** o **✘** y anota lo que observe.

## 1. Preparar el entorno

La validación del Sprint 7, antes de la primera defensa, se hace sobre el **sistema desplegado**: el panel en
<https://machobol.duckdns.org> y el asistente en el WhatsApp del negocio. La jornada con clientes simulados, con sus
guiones y el formulario, está en [JORNADA_DE_PRUEBAS.md](JORNADA_DE_PRUEBAS.md).

1. **Versión:** el servidor tiene la última versión desplegada. Anota en el registro (sección 5) el commit que muestra
   `cat /opt/machobol/actual/VERSION` en el servidor.
2. **Base de datos al día:** migraciones y datos base aplicados en Supabase (`npm run db:migrate` y `npm run db:seed` en
   `backend`, una vez por versión que traiga cambios de base).
3. **Usuarios:** el Admin, y desde **Usuarios** una cuenta de **Taller** y otra de **Ventas** para el personal que prueba.
4. **Madera con precio y stock:** en **Inventario → Editar madera**, el precio por m² y una troca registrada.
5. **Configuración:** el WhatsApp del encargado, para recibir los avisos.
6. **Clientes que prueban por WhatsApp:**
   - Con el número de prueba de Meta, solo responden los números de la lista de destinatarios permitidos (máximo 5).
     Agrega el de cada persona antes de que escriba.
   - Con un número real del negocio no hay límite.
7. **Datos de prueba:** los pedidos se crean conversando con el asistente, como lo haría un cliente. No se corre
   `npm run demo:pedidos` contra Supabase: crea pedidos y consume madera, y el historial inmutable no deja borrarlos.
   Al terminar la validación se limpian con `docs/supabase/limpiar-datos-de-prueba.sql`. El inventario se carga con
   `docs/supabase/cargar-inventario-inicial.sql`, antes de la validación y otra vez después de la limpieza.

**Variante local (desarrollo):**
- Levanta los servicios como dice el [README](../README.md): API, panel y, para los casos del asistente, Rasa y el
  servidor de acciones.
- El panel queda en http://localhost:5173 y el chat se simula con `npm run whatsapp:simular` en `backend`. En modo
  simulado, los avisos quedan en el log de la API.
- Usa una base local: con `DATABASE_URL` apuntando a Supabase, el simulador y `demo:pedidos` escriben en producción.

## 2. Casos de prueba

| ID | Módulo | Rol | Pasos | Resultado esperado | ✔ / ✘ | Observaciones |
|---|---|---|---|---|---|---|
| UAT-01 | Acceso | Todos | Abrir https://machobol.duckdns.org sin sesión; luego, la misma dirección con http:// | Lleva al login con el candado de conexión segura; no se ve el menú; http:// redirige a https:// (local: http://localhost:5173) | | |
| UAT-02 | Acceso | Admin | Entrar con una contraseña incorrecta | "Correo o contraseña incorrectos." y no entra | | |
| UAT-03 | Acceso | Taller / Ventas | Entrar con cada cuenta | Cada rol ve su menú y su Dashboard; Ventas y Taller no ven **Usuarios** | | |
| UAT-04 | Inventario | Admin / Taller | Registrar una troca de 10 piezas de 8″ × 10′ | Antes de guardar muestra 6,1935 m²; el stock sube eso mismo | | |
| UAT-05 | Inventario | Admin | Ajuste que dejaría el stock en negativo | El sistema no lo permite y el stock no cambia | | |
| UAT-43 | Inventario | Admin | Con el **WhatsApp del encargado** cargado en **Configuración**, fijar el stock mínimo de una madera y registrar un ajuste que la deje en ese mínimo o por debajo (motivo: «Madera del parque …») | El encargado recibe por WhatsApp «⚠️ Stock bajo» con la madera, el stock que quedó, el mínimo y el motivo; el Dashboard la marca bajo el mínimo. Un ajuste que suma no avisa | | |
| UAT-06 | Catálogo | Admin | Editar una madera y fijar sus precios de portón corredizo y elevadizo | La tabla muestra los precios (columnas por tipo de portón); la madera aparece en la propuesta de Ventas para esos tipos. El asistente no ofrece maderas | | |
| UAT-07 | Asistente | Cliente | Desde un WhatsApp autorizado, escribir al número del negocio "quiero cotizar un portón"; elegir **Corredizo**, un diseño y escribir "4 por 2,20" | El asistente responde en segundos y ofrece tres tipos: **Corredizo**, **Batiente** y **Elevadizo de paneles**. Envía hasta tres tarjetas con foto de los diseños de ese tipo y «Otro diseño»; después confirma 4,00 × 2,20 m (8,80 m²) como **medidas referenciales**, con botones para aceptar o corregir (local: `npm run whatsapp:simular`) | | |
| UAT-08 | Asistente | Cliente | Continuar: a la pregunta de accesorios, tocar **Motor y puerta**; antes de dar la ubicación, escribir "de tajibo"; al final, enviar la ubicación (📎 → Ubicación) o escribir la dirección | Tras las medidas pregunta los accesorios, sin precios: Motor, Puerta de ingreso, Motor y puerta o Ninguno. No pregunta la madera: a "de tajibo" responde que la anota para la encargada de ventas y repite la pregunta. Llega el resumen de la solicitud (código MCH-…, con «Con motor para portón corredizo y puerta de ingreso peatonal» y «Le paso a ventas lo que me comentó: tajibo») y el aviso de que la encargada enviará la proforma con su propuesta (madera y precio) en menos de 24 horas. El encargado recibe por WhatsApp «Nueva solicitud de cotización de portón», con lo que mencionó el cliente y el enlace a Google Maps, sin precio. Nunca aparece un QR | | |
| UAT-38 | Ventas | Ventas / Admin | En **Ventas**, filtro **Por cotizar**: abrir la solicitud y revisar el diseño (con su foto), las medidas, lo que mencionó el cliente y la ubicación («Ver en Google Maps»). Armar la propuesta: elegir el **Material**, revisar los **Accesorios** (vienen marcados los que eligió el cliente; sin precio fijo), revisar el precio sugerido, escribir el **Precio a cotizar** y el **Detalle de la propuesta** (por ejemplo, «Incluye la instalación»), y **Enviar cotización** → **Enviar al cliente** | La solicitud está primera en la bandeja, con su tiempo de espera. El material avisa si falta stock. Los accesorios no muestran precio y el sugerido no los suma (dice «sin precio fijo, no está sumado»): su costo va en el precio a cotizar. Tras confirmar, el cliente recibe por WhatsApp el precio, el detalle, la proforma PDF (con el material, el precio y la sección «Detalle de la propuesta») y los botones «Sí, agendar», «Tengo dudas» y «Ahora no». El pedido pasa a **Cotizado** y el historial registra el precio, el material, el detalle y quién lo envió. En la ficha, **Descargar proforma** baja el mismo PDF | | |
| UAT-39 | Ventas | Ventas / Admin | En una solicitud todavía **Por cotizar**: buscar **Descargar proforma**, **Registrar pago** y **Acordar precio**; intentar enviar la cotización sin material, o con precio 0 o vacío | No están disponibles hasta enviar la cotización (la API responde 409); sin material, o con un precio que no sea mayor que 0, **Enviar cotización** no se habilita | | |
| UAT-40 | Asistente | Cliente | Antes de que Ventas responda, preguntar "¿cómo va mi pedido?" y escribir "acepto la cotización" | «Solicitud de cotización en revisión…», sin precio ni saldo; no se agenda nada todavía | | |
| UAT-09 | Asistente | Cliente | En la cotización que envió Ventas, pulsar **Sí, agendar** (en un parque: «sí» a agendar la reunión) y dar un horario | "Registramos su solicitud de reunión…"; el pedido aparece en **Ventas** como reunión solicitada, con el precio cotizado | | |
| UAT-41 | Asistente | Cliente | Si Ventas envía la cotización más de 24 horas después del último mensaje del cliente: pulsar **Ver proforma** en la plantilla que llega | Llega la proforma PDF y la pregunta por la reunión con sus botones (requiere la plantilla `machobol_cotizacion_lista` aprobada por Meta) | | |
| UAT-42 | Ventas | Cliente / Ventas | Pedir un portón corredizo con el diseño **Vertical de aluminio**; en otra solicitud, con **Horizontal de madera con aluminio**; en una tercera, con **Otro diseño**. Abrir cada una en **Ventas** | El asistente nunca pregunta el material. En la propuesta, con el diseño de aluminio solo se puede elegir aluminio; con el de madera, solo maderas; con «Otro diseño», todos los materiales con precio para ese tipo de portón | | |
| UAT-44 | Asistente / Ventas | Cliente / Ventas | Con los precios de elevadizo cargados en Inventario (UAT-06), pedir un portón **Elevadizo de paneles** de 3 por 2,40 y enviar la ubicación; armar la propuesta en **Ventas** | El asistente muestra el diseño «Paneles color madera» con su foto y, como accesorio, solo ofrece la puerta de ingreso (Puerta de ingreso o Ninguno). En la propuesta solo aparecen los materiales con precio de elevadizo y, como accesorio, la puerta de ingreso. La proforma dice «Portón Elevadizo de Paneles» | | |
| UAT-45 | Ventas / Pagos | Ventas / Admin | En una propuesta, cambiar el ancho (por ejemplo, de 4 a 4,50) y escribir un detalle largo, con alternativas en otras maderas; enviarla; luego, con el anticipo, **Iniciar producción** | La proforma usa las medidas nuevas y muestra el detalle completo, con sus saltos de línea. Si el mensaje de WhatsApp quedara demasiado largo, dice «El detalle de la propuesta está en la proforma.». Al iniciar la producción se descuenta la madera que eligió Ventas, con el área de las medidas nuevas | | |
| UAT-10 | Ventas | Ventas / Admin | Agendar la reunión en la ficha; luego, como Admin, registrar el precio acordado | El cliente recibe la fecha; el cambio de precio queda en el historial con el anterior | | |
| UAT-11 | Pagos | Admin | Con menos del 50 % pagado, intentar **Iniciar producción** sin motivo; luego escribir un motivo (o registrar el anticipo) y repetir | Sin anticipo ni motivo no se puede; con cualquiera de los dos pasa a **En producción, fase 1**, el motivo queda en el historial y el stock baja una sola vez | | |
| UAT-21 | Asistente | Cliente | Preguntar "¿dónde están?" y "¿aceptan cheque?" | Dirección con el mapa, y formas de pago con el anticipo; sin ningún cobro | | |
| UAT-22 | Asistente | Cliente | Preguntar "¿cómo va mi pedido?" | Estado, etapa y saldo reales de sus pedidos (nunca los de otro cliente) | | |
| UAT-23 | Pagos | Admin | Avanzar a **Entregado** un pedido con saldo; registrar el saldo y repetir | Con saldo no se cierra; con todo pagado queda entregado | | |
| UAT-24 | Asistente | Cliente | Pulsar **Ver parques**, elegir **Gama Kinder**, pulsar **Más fotos** en un modelo y luego **Cotizar este parque** | Pregunta la gama con cuántos modelos tiene y desde qué precio; llega una tarjeta con foto, nombre y precio por cada modelo de la gama; «Más fotos» trae las demás; luego la cotización con su proforma PDF y la pregunta por la reunión | | |
| UAT-46 | Catálogo | Ventas / Taller | Abrir **Portones** | Los diseños que muestra el asistente, por tipo (corredizos, batientes, elevadizos), con sus fotos y su material; abajo, el precio por m² de cada material, el mismo de **Inventario**. Solo el Admin ve **Editar en Inventario** | | |
| UAT-47 | Inventario de parques | Taller | En **Parques infantiles**, en un modelo, **Registrar llegada** de 3; luego **Registrar salida** de 1 con el motivo «Entregado» | El modelo pasa a «En stock: 3» y luego a «En stock: 2»; el total de arriba cambia igual; **Movimientos de parques** muestra la llegada (+3) y la salida (−1) con su motivo y el usuario. No deja sacar más de los que hay | | |
| UAT-48 | Inventario de parques | Admin / Cliente | Con un modelo en stock, el cliente lo cotiza por WhatsApp; registrar el anticipo y pulsar **Iniciar producción** | El cliente nunca ve el stock. Al iniciar la producción, el modelo baja en uno y el movimiento dice «Venta: pedido MCH-…»; el historial del pedido lo anota. Sin stock, la producción empieza igual y el historial dice que no se descontó | | |
| UAT-25 | Catálogo | Admin / Ventas | Abrir **Parques infantiles**; como Admin, cambiar un precio y desactivar un modelo | Ventas ve los parques sin poder editarlos; el modelo inactivo ya no aparece en WhatsApp; las cotizaciones anteriores conservan su precio | | |
| UAT-26 | Anulación | Admin | En la ficha de un pedido en **Reunión agendada** y sin pagos, pulsar **Anular pedido**, escribir un motivo y confirmar | Pasa a **Cancelado**; la ficha dice quién lo anuló, cuándo y por qué; el historial lo registra; sale de la bandeja de Ventas y aparece con el filtro **Anulados**; el stock de madera no cambia | | |
| UAT-27 | Anulación | Admin | Abrir el diálogo de **Anular pedido** e intentar confirmar sin motivo, o con menos de 5 caracteres | El botón del diálogo no se habilita y el pedido no cambia | | |
| UAT-28 | Anulación | Admin | Intentar anular un pedido que tiene un pago registrado; anular ese pago con su motivo (sección Pagos) y repetir | Con el pago vigente, el diálogo avisa que primero hay que anular los pagos y no deja anular; después de anular el pago, el pedido se anula | | |
| UAT-29 | Anulación | Admin | Abrir un pedido **En producción** | No aparece **Anular pedido**: una vez iniciada la producción ya no se puede anular | | |
| UAT-30 | Anulación | Ventas / Taller | Abrir la ficha de un pedido en etapa de venta | No ven **Anular pedido** | | |
| UAT-31 | Anulación | Admin | Abrir un pedido en dos pestañas; iniciar su producción en una y, en la otra (sin recargar), intentar anularlo | Se rechaza: "cambió mientras lo veías"; el pedido sigue en producción | | |
| UAT-12 | Logística | Admin / Taller | Abrir **Logística y trazabilidad** | Tablero con los pedidos pagados por etapa; la vista Calendario los ordena por fecha de instalación. Admin y Ventas ven arriba las reuniones próximas y, en **Reuniones pasadas**, las anteriores con la etapa actual del pedido | | |
| UAT-13 | Logística | Taller | Abrir un pedido en fase 1, escribir una observación y **Avanzar** | Pasa a la fase 2; el historial muestra fecha y hora exactas, el usuario y la observación | | |
| UAT-14 | Logística | Taller | Avanzar un pedido que está en la fase 10 | Pasa a **En ruta / instalación** (fase 11); el cliente recibe el aviso por WhatsApp | | |
| UAT-15 | Logística | Admin | Avanzar un pedido en ruta | Queda **Entregado / instalado**; ya no se puede avanzar | | |
| UAT-16 | Logística | Admin | Retroceder un pedido sin motivo, y luego con motivo | Sin motivo no se puede; con motivo vuelve un paso y el motivo queda en el historial | | |
| UAT-17 | Logística | Taller / Ventas | Abrir un pedido | Taller no ve "Retroceder"; Ventas solo consulta (sin acciones) | | |
| UAT-18 | Logística | Admin / Taller | Programar la fecha de instalación | La fecha aparece en la tarjeta y ordena el calendario; no acepta fechas pasadas | | |
| UAT-19 | Trazabilidad | Admin | Abrir un pedido con la ficha en dos pestañas; avanzar en una y luego en la otra | La segunda se rechaza ("cambió mientras lo veías"): nunca se saltan fases | | |
| UAT-20 | Trazabilidad | Técnico | En PostgreSQL: `UPDATE historial_pedido SET motivo = 'x';` | Error: "El historial de pedidos es inmutable" | | |
| UAT-32 | Reportes | Admin | Abrir **Reportes** → **Cobros** y elegir un rango (por ejemplo, **Mes anterior**, o las fechas de la validación) | Solo aparecen los pagos registrados en esas fechas, con totales por método; los anulados se ven en gris y no suman | | |
| UAT-33 | Reportes | Admin | Elegir dos pedidos del rango y comparar con sus fichas: lo pagado (sección Pagos) en el reporte **Pedidos**, y sus pagos en **Cobros** | Montos, pagado y saldo coinciden con las fichas; los totales por estado suman lo que se ve en el detalle y no incluyen los anulados | | |
| UAT-34 | Reportes | Admin | **Consumo de madera** en el rango en que se inició la producción de un pedido | Muestra los m² descontados por ese pedido, los mismos que su movimiento en **Inventario** (Últimos movimientos) | | |
| UAT-35 | Reportes | Admin | Pulsar **Exportar a Excel (CSV)** y abrir el archivo en Excel | Se abre con las tildes bien, una columna por dato y los montos como números (se pueden sumar); debajo, los totales | | |
| UAT-36 | Reportes | Admin | Pulsar **Exportar a PDF** | Descarga un PDF con la marca, el rango, los totales, el detalle, cómo se calcula y el número de página | | |
| UAT-37 | Reportes | Ventas / Taller | Buscar **Reportes** en el menú; luego abrir https://machobol.duckdns.org/reportes escribiendo la dirección | No aparece en el menú; la dirección lleva al Dashboard (la API responde 403) | | |

## 3. Tiempos de respuesta

Con la API levantada, en `backend`:

```bash
npm run pruebas:rendimiento                                           # 10 s por endpoint, 10 conexiones simultáneas
npm run pruebas:rendimiento -- --segundos 30 --conexiones 50 --umbral-ms 300
```

Carga cada endpoint principal con [autocannon](https://github.com/mcollina/autocannon): salud, inicio de sesión,
inventario, tablero logístico, catálogo del bot, cálculo de cotización y detalle de un pedido con su historial.
Solo usa endpoints de lectura o de cálculo: no crea pedidos, pagos ni mensajes.

- **Métricas:** peticiones por segundo y latencias p50, p90, p97,5, p99 y máxima, en milisegundos.
- **Criterio de aceptación:** sin errores y **p97,5 ≤ 500 ms** (configurable con `--umbral-ms`). El inicio de sesión tiene su
  propio umbral de 1.500 ms y se mide con 2 conexiones: bcrypt es lento a propósito, para dificultar ataques de fuerza bruta.
- **Informe:** se imprime en la consola y se guarda en `backend/pruebas/resultados/rendimiento-AAAAMMDD-HHMM.md`
  (fuera de git; copia los que sirvan como evidencia). El comando termina con error si algún endpoint no cumple.
- **En uso real:** cada petición queda en el log de la API con su `responseTime` (ms).

Referencias (10 conexiones):
- API y base local (2026-12-01): p97,5 de 2 a 7 ms en las consultas y el cálculo de la cotización, 22 ms en el detalle
  de un pedido con su historial; inicio de sesión ≈ 230 ms. Todos los endpoints cumplen.
- Base en Supabase São Paulo con la API en el equipo local (2026-11-18): cada consulta ≈ 106 ms de ida y vuelta;
  p50 entre 103 y 412 ms. Con la API desplegada junto a la base (Sprint 6, parte B) se espera ≈ 1–2 ms por consulta.

## 4. Estrés y resistencia

Las pruebas de rendimiento de arriba miden la carga normal. Las de estrés suben la carga hasta encontrar el límite, y
las de resistencia mantienen una carga moderada durante 5 minutos para ver si el sistema se degrada. En `backend`:

```bash
npm run pruebas:estres -- --base-pruebas            # unos 12 minutos; usa TEST_DATABASE_URL
npm run pruebas:estres -- --base-pruebas --rapido   # versión corta (~1 min), para probar que todo funciona
```

- **Seguridad:** el script levanta su propia API en el puerto 4100 contra una base **local**, y se niega a correr si el
  host de la base no es `localhost` o `127.0.0.1`.
  - WhatsApp queda en modo simulado: no sale ningún mensaje.
  - Rasa queda apagado: el webhook se mide hasta su respuesta 200.
  - Escribe clientes y mensajes de prueba, que `npm test` borra en la base de pruebas. No corras `npm test` mientras
    tanto.
- **Estrés:** 10, 25, 50, 100, 200 y 400 conexiones simultáneas, 20 s por nivel, contra tres endpoints:
  - `GET /api/health`;
  - `POST /api/cotizaciones/calcular`;
  - `POST /api/webhooks/whatsapp`, con firma HMAC válida y un `wa_message_id` distinto en cada solicitud.
- **Punto de quiebre:** el primer nivel con más de 1 % de solicitudes fallidas (errores, timeouts o respuestas que no
  son 2xx) **o** con el p97,5 por encima del doble del umbral (2 × 500 ms).
- **Resistencia:** 5 ventanas de 1 minuto con 10 conexiones por endpoint, los tres a la vez.
  - Es estable si ninguna ventana quiebra y el p97,5 de la última no supera 1,5 veces el de la primera.
  - También se registra la memoria de la API.
- **Integridad:** al final compara los webhooks respondidos con 200 con los mensajes registrados en la base. Ninguno
  aceptado puede perderse.
- **Informe:** `backend/pruebas/resultados/estres-AAAAMMDD-HHMM.md`, con las definiciones escritas.

## 5. Registro

| Fecha | Quién probó (rol) | Versión (commit del servidor) | Casos ✔ | Casos ✘ | Observaciones |
|---|---|---|---|---|---|
| | | | | | |
