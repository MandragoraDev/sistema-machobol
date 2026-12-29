# Jornada de pruebas — MACHOBOL

Prueba piloto con **pedidos simulados**. Varias personas hacen de clientes con un mismo celular, uno tras otro, y el
personal atiende los pedidos en el panel. Los casos completos están en [UAT_MACHOBOL.md](UAT_MACHOBOL.md).

## Antes de empezar

- El celular «Cliente de prueba» está en la lista de números de Meta, y su perfil de WhatsApp tiene ese nombre.
- El inventario está cargado y en Configuración está el WhatsApp del encargado.
- La encargada de ventas tiene el panel abierto en **Ventas › Por cotizar**.

## Cómo se hace

1. Cada persona recibe **un guion** y escribe con sus propias palabras, como lo haría por WhatsApp.
2. Termina su conversación: le llega la proforma o la propuesta de Ventas, o pulsa «Ahora no».
3. Llena el formulario y **recién entonces** pasa el celular. Entre una persona y otra tienen que pasar al menos 15
   minutos sin escribir. Si no, los indicadores la cuentan como la misma conversación.

## Guiones

1. **Parque para un kínder.** Dirige un kínder y quiere un parque. Pregunte qué parques hay, vea las fotos de un modelo
   y pida la cotización. Si le gusta, pida una reunión para el sábado en la mañana.
2. **Portón corredizo.** Quiere un portón corredizo de unos 4 metros por 2,20 para su casa. Elija un diseño, pida el
   motor y la puerta de ingreso, y envíe su ubicación (📎 → Ubicación). Espere la propuesta de Ventas y acéptela.
3. **Portón batiente con preferencias.** Quiere un portón batiente. En algún momento diga que lo quiere de tajibo y con
   motor. Espere la propuesta y pregunte lo que quiera con «Tengo dudas».
4. **Portón elevadizo.** Quiere un portón elevadizo para su garaje, de 3 por 2,40, sin accesorios. Escriba la dirección
   en vez de enviar la ubicación. Espere la propuesta y pulse «Ahora no».
5. **Consultas.** Pregunte dónde están, el horario de atención, si aceptan cheque y cuánto tardan en fabricar.
6. **Su pedido y un asesor.** Pregunte cómo va su pedido y después pida hablar con un asesor.

## El personal

- **Ventas:** arma y envía la propuesta de cada portón en cuanto llega la solicitud.
- **Admin:** agenda las reuniones, registra el precio acordado y los pagos, y luego inicia la producción.
- **Taller:** avanza las fases de los pedidos hasta «Entregado».
- Quien coordina marca en la guía UAT los casos que se cumplieron.

## Formulario (Google Forms)

1. ¿Qué guion hizo? (1 a 6)
2. ¿Pudo hacer lo que pedía el guion? Sí / En parte / No
3. ¿El asistente le entendió? 1 a 5
4. ¿Las respuestas llegaron rápido? 1 a 5
5. ¿La información (precios, fotos y proforma) fue clara? 1 a 5
6. ¿Usaría este WhatsApp para pedir un producto de verdad? Sí / Tal vez / No
7. ¿Qué no le gustó o qué le faltó? (texto libre)

## Al terminar

- Los indicadores se calculan solo para los días de la jornada, en `backend`:
  `npm run indicadores -- --desde AAAA-MM-DD --hasta AAAA-MM-DD`. El script solo lee la base.
- Del formulario salen el promedio de cada pregunta de 1 a 5 y el porcentaje de «Sí».
- Las frases que el asistente no entendió quedan en el CSV del informe, para reentrenarlo
  ([REENTRENAMIENTO_NLU.md](REENTRENAMIENTO_NLU.md)).
