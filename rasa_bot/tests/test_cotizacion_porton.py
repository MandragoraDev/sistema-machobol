"""Pruebas de la solicitud de cotización de portones (pedidos del dueño, 2026-12-22 y 2026-12-23; accesorios,
2026-12-28): el bot no da precios ni dice si hay stock, y no pregunta la madera. Arma la solicitud con el tipo
(corredizo, batiente o elevadizo de paneles), uno de los diseños del catálogo (tres por tipo), las medidas referenciales,
los accesorios que elige el cliente (uno, los dos o ninguno) y la ubicación; la madera que nombre se anota para Ventas,
que envía la proforma con su propuesta.

Ejecutar desde rasa_bot/:  .venv\\Scripts\\python -m unittest discover -s tests -v
"""
import asyncio
import json
import unittest
from unittest.mock import AsyncMock, patch

from rasa_sdk import Tracker
from rasa_sdk.events import SlotSet
from rasa_sdk.executor import CollectingDispatcher

from actions import backend, portones
from actions.actions import (
    MAX_PREFERENCIA,
    SLOTS_COTIZACION,
    ActionAceptarCotizacion,
    ActionAnotarPreferencias,
    ActionMostrarCatalogo,
    ActionPreguntarAccesorios,
    ActionPreguntarDiseno,
    ActionPreguntarUbicacion,
    ActionRecibirUbicacion,
    ActionResponderAccesorio,
    ActionSolicitarCotizacion,
    ActionVerCotizacion,
    ValidarFormularioConfirmarPedido,
    ValidarFormularioCotizacion,
    _normalizar_accesorios,
    _normalizar_tipo,
)

# Como lo devuelve GET /api/internal/catalogo: sin precios de portones ni de accesorios.
DISENOS = [
    {"codigo": "CLASICO", "tipo_porton": "CORREDIZO", "nombre": "Clásico", "descripcion": "Tablas verticales.",
     "material": "MADERA", "fotos": ["https://machobol.test/portones/clasico-1.jpg"]},
    {"codigo": "MODERNO", "tipo_porton": "CORREDIZO", "nombre": "Moderno", "descripcion": None, "material": "ALUMINIO",
     "fotos": []},
    {"codigo": "RUSTICO", "tipo_porton": "BATIENTE", "nombre": "Rústico", "descripcion": None, "material": None, "fotos": []},
    {"codigo": "ELEVADIZO_PANELES", "tipo_porton": "ELEVADIZO", "nombre": "Paneles color madera",
     "descripcion": "Sube y queda bajo el techo.", "material": None, "fotos": ["https://machobol.test/portones/elevadizo-1.jpg"]},
]
ACCESORIOS = [
    {"codigo": "MOTOR_CORREDIZO", "nombre": "Motor para portón corredizo", "tipo_adicional": "ACCESORIO", "tipo_porton_compatible": "CORREDIZO"},
    {"codigo": "MOTOR_BATIENTE", "nombre": "Motor para portón batiente", "tipo_adicional": "ACCESORIO", "tipo_porton_compatible": "BATIENTE"},
    {"codigo": "PUERTA_INGRESO", "nombre": "Puerta de ingreso peatonal", "tipo_adicional": "ACCESORIO", "tipo_porton_compatible": None},
]
CATALOGO = {
    "categorias": [{
        "nombre": "Portones",
        "productos": [
            {"nombre": "Portón Corredizo", "modo_precio": "POR_M2", "tipo_porton": "CORREDIZO", "fotos": []},
            {"nombre": "Portón Batiente", "modo_precio": "POR_M2", "tipo_porton": "BATIENTE", "fotos": []},
            {"nombre": "Portón Elevadizo de Paneles", "modo_precio": "POR_M2", "tipo_porton": "ELEVADIZO", "fotos": []},
        ],
    }],
    "disenos": DISENOS,
    "accesorios": ACCESORIOS,
}
SIN_DISENOS = {**CATALOGO, "disenos": []}
PIN = [{"entity": "latitud", "value": -17.8058}, {"entity": "longitud", "value": -63.2072}]
FORMULARIO = ["tipo_porton", "diseno", "ancho", "alto", "medidas_confirmadas", "accesorios", "ubicacion"]


def tracker(slots, texto="", entidades=None, pregunta=None, intent=None, eventos=None, formulario="formulario_cotizacion"):
    return Tracker(
        "59170000001", {**slots, "requested_slot": pregunta},
        {"text": texto, "entities": entidades or [], "intent": {"name": intent} if intent else {}},
        eventos if eventos is not None else [{"event": "user", "text": texto}], False, None, {"name": formulario}, None,
    )


def correr(corutina):
    return asyncio.run(corutina)


def con_catalogo(catalogo=CATALOGO):
    return patch("actions.backend.obtener_catalogo", AsyncMock(return_value=catalogo))


def slots_de(eventos):
    return {e["name"]: e["value"] for e in eventos if e.get("event") == "slot"}


class TiposDePorton(unittest.TestCase):
    def test_los_tres_tipos_y_sus_sinonimos(self):
        casos = {
            "corredizo": "corredizo", "corredera": "corredizo", "de riel": "corredizo",
            "batiente": "batiente", "abatible": "batiente", "de dos hojas": "batiente",
            "elevadizo": "elevadizo", "Elevadizo de paneles": "elevadizo", "de paneles": "elevadizo",
            "seccional": "elevadizo", "levadizo": "elevadizo", "elevadiso": "elevadizo",
        }
        for texto, tipo in casos.items():
            self.assertEqual(_normalizar_tipo(texto), tipo, texto)
        self.assertIsNone(_normalizar_tipo("dos"))
        self.assertIsNone(_normalizar_tipo(None))

    def test_valida_el_elevadizo_y_rechaza_otro_tipo(self):
        formulario = ValidarFormularioCotizacion()
        t = tracker({}, "elevadizo de paneles", pregunta="tipo_porton", intent="elegir_tipo_porton")
        self.assertEqual(correr(formulario.validate_tipo_porton("elevadizo", CollectingDispatcher(), t, {})),
                         {"tipo_porton": "elevadizo"})
        dispatcher = CollectingDispatcher()
        t = tracker({}, "uno de vidrio", pregunta="tipo_porton", intent="elegir_tipo_porton")
        self.assertEqual(correr(formulario.validate_tipo_porton("vidrio", dispatcher, t, {})), {"tipo_porton": None})
        self.assertEqual(dispatcher.messages[0]["response"], "utter_tipo_porton_invalido")

    def test_el_formulario_pregunta_los_accesorios_y_no_la_madera(self):
        formulario = ValidarFormularioCotizacion()
        with con_catalogo():
            slots = correr(formulario.required_slots(FORMULARIO, CollectingDispatcher(), tracker({"tipo_porton": "elevadizo"}), {}))
        self.assertEqual(slots, FORMULARIO)


class Catalogo(unittest.TestCase):
    def test_el_catalogo_no_da_precios_ni_maderas_de_portones(self):
        dispatcher = CollectingDispatcher()
        with con_catalogo():
            correr(ActionMostrarCatalogo().run(dispatcher, tracker({}, formulario=None), {}))
        texto = dispatcher.messages[0]["text"]
        self.assertIn("• Portón Corredizo: a medida", texto)
        self.assertIn("• Portón Elevadizo de Paneles: a medida", texto)
        self.assertIn("corredizos, batientes o elevadizos de paneles", texto)
        self.assertIn("le envía la propuesta con la madera, los accesorios y el precio", texto)
        self.assertNotIn("Bs", texto)
        self.assertNotIn("Cedro", texto)


class Accesorios(unittest.TestCase):
    """El bot pregunta los accesorios (2026-12-28): uno, los dos o ninguno, los del catálogo para ese tipo de portón."""

    def test_motor_y_puerta_a_la_vez(self):
        self.assertEqual(_normalizar_accesorios("ambos"), ["motor", "puerta_ingreso"])
        self.assertEqual(_normalizar_accesorios(["los dos"]), ["motor", "puerta_ingreso"])
        self.assertEqual(_normalizar_accesorios(["motor", "puerta"]), ["motor", "puerta_ingreso"])
        self.assertEqual(_normalizar_accesorios("motor"), ["motor"])
        self.assertEqual(_normalizar_accesorios(["rejas"]), [])

    def preguntar(self, tipo, catalogo=CATALOGO, error=None):
        dispatcher = CollectingDispatcher()
        obtener = AsyncMock(return_value=catalogo, side_effect=error)
        with patch("actions.backend.obtener_catalogo", obtener):
            correr(ActionPreguntarAccesorios().run(dispatcher, tracker({"tipo_porton": tipo}, pregunta="accesorios"), {}))
        self.assertEqual(len(dispatcher.messages), 1)
        mensaje = dispatcher.messages[0]
        return mensaje["text"], [(b["title"], b["payload"]) for b in mensaje["buttons"]]

    def test_la_pregunta_ofrece_los_del_catalogo_para_ese_tipo_sin_precios(self):
        texto, botones = self.preguntar("corredizo")
        self.assertEqual(texto, "\n".join([
            "¿Desea agregar algún accesorio a su portón corredizo?",
            "• Motor para portón corredizo",
            "• Puerta de ingreso peatonal",
            "Puede elegir uno, los dos o ninguno.",
        ]))
        self.assertEqual(botones, [
            ("Motor", '/agregar_accesorio{"accesorio": "motor"}'),
            ("Puerta de ingreso", '/agregar_accesorio{"accesorio": "puerta_ingreso"}'),
            ("Motor y puerta", '/agregar_accesorio{"accesorio": "ambos"}'),
            ("Ninguno", "/negar"),
        ])
        self.assertNotIn("Bs", texto)
        self.assertIn("• Motor para portón batiente", self.preguntar("batiente")[0])

    def test_el_elevadizo_solo_lleva_la_puerta_de_ingreso(self):
        texto, botones = self.preguntar("elevadizo")
        self.assertEqual(texto, "\n".join([
            "¿Desea agregar algún accesorio a su portón elevadizo de paneles?",
            "• Puerta de ingreso peatonal",
            "Elija «Puerta de ingreso» o «Ninguno».",
        ]))
        self.assertEqual([t for t, _ in botones], ["Puerta de ingreso", "Ninguno"])

    def test_si_el_catalogo_falla_pregunta_igual(self):
        texto, botones = self.preguntar("corredizo", error=backend.ErrorBackend("caído"))
        self.assertIn("motor o una puerta de ingreso", texto)
        self.assertEqual([t for t, _ in botones], ["Motor", "Puerta de ingreso", "Motor y puerta", "Ninguno"])

    def test_los_dos_o_ninguno_como_respuesta(self):
        formulario = ValidarFormularioCotizacion()

        def extraer(texto, intent, pregunta="accesorios", entidades=None):
            t = tracker({}, texto, entidades, pregunta=pregunta, intent=intent)
            return correr(formulario.extract_accesorios(CollectingDispatcher(), t, {}))

        self.assertEqual(extraer("los dos", "confirmar"), {"accesorios": ["motor", "puerta_ingreso"]})
        self.assertEqual(extraer("/negar", "negar"), {"accesorios": []})  # el botón «Ninguno»
        self.assertEqual(extraer("no, nada", "negar"), {"accesorios": []})
        self.assertEqual(extraer("ninguno gracias", "nlu_fallback"), {"accesorios": []})
        self.assertEqual(extraer("solo la puertita peatonal", "nlu_fallback"), {"accesorios": ["puerta_ingreso"]})
        # Lo que separó el modelo lo toma el mapeo from_entity; y fuera de la pregunta, "no" no es "ninguno".
        self.assertEqual(extraer("con motor", "agregar_accesorio", entidades=[{"entity": "accesorio", "value": "motor"}]), {})
        self.assertEqual(extraer("no", "negar", pregunta="medidas_confirmadas"), {})
        self.assertEqual(extraer("sí", "confirmar"), {})

    def test_solo_cuenta_lo_que_responde_a_la_pregunta(self):
        # Prueba del 2026-12-30: "3 por 3 es mi puerta" anotaba la puerta de ingreso y el bot ya no preguntaba.
        formulario = ValidarFormularioCotizacion()
        puerta = [{"entity": "accesorio", "value": "puerta_ingreso"}]

        def extraer(texto, intent, pregunta, slots=None, entidades=puerta):
            t = tracker(slots or {}, texto, entidades, pregunta=pregunta, intent=intent)
            return correr(formulario.extract_accesorios(CollectingDispatcher(), t, {}))

        self.assertEqual(extraer("3 por 3 es mi puerta", "informar_medidas", "ancho"), {})
        self.assertEqual(extraer("con la puerta", "agregar_accesorio", "diseno"), {})
        # Ya respondió (aunque fuera «Ninguno»): "y también la puerta" se suma.
        self.assertEqual(extraer("y también la puerta", "agregar_accesorio", "ubicacion", {"accesorios": ["motor"]}),
                         {"accesorios": ["puerta_ingreso"]})
        self.assertEqual(extraer("mejor con puerta", "agregar_accesorio", "ubicacion", {"accesorios": []}),
                         {"accesorios": ["puerta_ingreso"]})
        # La dirección escrita no es un accesorio.
        self.assertEqual(extraer("calle 3, frente a la puerta del mercado", "agregar_accesorio", "ubicacion",
                                 {"accesorios": []}), {})

    def test_el_dominio_solo_toma_el_accesorio_como_respuesta_a_su_pregunta(self):
        import pathlib
        import yaml
        dominio = yaml.safe_load((pathlib.Path(__file__).parents[1] / "domain.yml").read_text(encoding="utf-8"))
        de_entidad = [m for m in dominio["slots"]["accesorios"]["mappings"] if m["type"] == "from_entity"]
        self.assertEqual(len(de_entidad), 1)
        self.assertEqual(de_entidad[0]["conditions"],
                         [{"active_loop": "formulario_cotizacion", "requested_slot": "accesorios"}])
        self.assertIn("accesorios", dominio["forms"]["formulario_cotizacion"]["required_slots"])

    def test_un_accesorio_antes_de_su_pregunta(self):
        def responder(slots, pregunta):
            dispatcher = CollectingDispatcher()
            correr(ActionResponderAccesorio().run(dispatcher, tracker(slots, "con motor", pregunta=pregunta), {}))
            return dispatcher.messages[0]

        self.assertEqual(responder({}, "diseno")["text"], "Los accesorios se los pregunto en un momento.")
        self.assertEqual(responder({}, "accesorios")["response"], "utter_accesorio_desconocido")
        self.assertEqual(responder({"accesorios": []}, "ubicacion")["response"], "utter_accesorio_desconocido")

    def validar(self, valor, slots=None, pregunta="accesorios", intent="agregar_accesorio", eventos=None, texto="x"):
        dispatcher = CollectingDispatcher()
        t = tracker({"tipo_porton": "corredizo", **(slots or {})}, texto, pregunta=pregunta, intent=intent, eventos=eventos)
        with con_catalogo():
            resultado = correr(ValidarFormularioCotizacion().validate_accesorios(valor, dispatcher, t, {}))
        return resultado, dispatcher.messages

    def test_valida_lo_que_elige(self):
        self.assertEqual(self.validar(["motor"]), ({"accesorios": ["motor"]}, []))
        self.assertEqual(self.validar(["ambos"]), ({"accesorios": ["motor", "puerta_ingreso"]}, []))
        self.assertEqual(self.validar([], intent="negar"), ({"accesorios": []}, []))
        # "También con puerta" se suma a lo que ya eligió, y el bot lo confirma.
        eventos = [{"event": "slot", "name": "accesorios", "value": ["motor"]}, {"event": "user", "text": "y la puerta"}]
        resultado, mensajes = self.validar(["puerta_ingreso"], pregunta="ubicacion", eventos=eventos)
        self.assertEqual(resultado, {"accesorios": ["motor", "puerta_ingreso"]})
        self.assertEqual(mensajes[0]["text"], "Listo, le sumo la puerta de ingreso.")

    def test_un_accesorio_que_no_ofrecemos(self):
        resultado, mensajes = self.validar(["rejas"])
        self.assertEqual(resultado, {"accesorios": None})
        self.assertEqual(mensajes[0]["response"], "utter_accesorio_desconocido")
        # Si no era la pregunta, no cambia lo que ya eligió ni responde.
        eventos = [{"event": "slot", "name": "accesorios", "value": []}, {"event": "user", "text": "rejas"}]
        self.assertEqual(self.validar(["rejas"], pregunta="ubicacion", eventos=eventos), ({"accesorios": []}, []))

    def test_el_motor_no_va_en_el_elevadizo(self):
        resultado, mensajes = self.validar(["ambos"], {"tipo_porton": "elevadizo"})
        self.assertEqual(resultado, {"accesorios": ["puerta_ingreso"]})
        self.assertEqual(mensajes[0]["text"], "Para el portón elevadizo de paneles no ofrecemos motor.")
        # Solo el motor: vuelve a preguntar, ya con la puerta de ingreso como opción.
        self.assertEqual(self.validar(["motor"], {"tipo_porton": "elevadizo"})[0], {"accesorios": None})

    def test_la_direccion_no_cambia_los_accesorios(self):
        eventos = [{"event": "slot", "name": "accesorios", "value": ["motor"]},
                   {"event": "user", "text": "calle 3, frente a la puerta del mercado"}]
        resultado, mensajes = self.validar(["puerta"], pregunta="ubicacion", intent="nlu_fallback", eventos=eventos,
                                           texto="calle 3, frente a la puerta del mercado")
        self.assertEqual((resultado, mensajes), ({"accesorios": ["motor"]}, []))


class Preferencias(unittest.TestCase):
    """La madera que nombra el cliente: no se pregunta, se anota para Ventas. Los accesorios no: se preguntan."""

    def anotar(self, t):
        dispatcher = CollectingDispatcher()
        eventos = correr(ActionAnotarPreferencias().run(dispatcher, t, {}))
        self.assertEqual(dispatcher.messages, [])  # la respuesta la dan las reglas (utter_propuesta_de_ventas)
        return eventos

    def test_lo_que_nombra_al_pedir_el_porton(self):
        entidades = [{"entity": "tipo_porton", "value": "corredizo"}, {"entity": "tipo_madera", "value": "Tajibo"},
                     {"entity": "accesorio", "value": "motor"}]
        t = tracker({}, "quiero un portón corredizo de tajibo con motor", entidades, intent="cotizar_porton", formulario=None)
        self.assertEqual(self.anotar(t), [SlotSet("preferencias", ["tajibo"])])

    def test_durante_la_solicitud_suma_sin_repetir(self):
        t = tracker({"preferencias": ["tajibo"]}, "o de cedro", [{"entity": "tipo_madera", "value": "cedro"}],
                    pregunta="ancho", intent="elegir_madera")
        self.assertEqual(self.anotar(t), [SlotSet("preferencias", ["tajibo", "cedro"])])
        # Un accesorio no se anota: es la respuesta a su pregunta.
        accesorio = tracker({}, "y con motor y puerta", [{"entity": "accesorio", "value": "ambos"}],
                            pregunta="ancho", intent="agregar_accesorio")
        self.assertEqual(self.anotar(accesorio), [])
        repetida = tracker({"preferencias": ["tajibo"]}, "en Tajibo", [{"entity": "tipo_madera", "value": "Tajibo"}],
                           pregunta="ancho", intent="elegir_madera")
        self.assertEqual(self.anotar(repetida), [])

    def test_una_madera_que_el_modelo_no_separa_se_anota_como_la_escribio(self):
        t = tracker({}, "la  quiero de palo santo", pregunta="alto", intent="elegir_madera")
        self.assertEqual(self.anotar(t), [SlotSet("preferencias", ["«la quiero de palo santo»"])])
        larga = tracker({}, "x" * 100, pregunta="alto", intent="elegir_madera")
        anotada = self.anotar(larga)[0]["value"][0]
        self.assertEqual(len(anotada), MAX_PREFERENCIA + 2)  # entre comillas
        self.assertTrue(anotada.endswith("…»"))
        # Un botón o un mensaje de otra intención sin madera no anota nada.
        self.assertEqual(self.anotar(tracker({}, "/agregar_accesorio", pregunta="alto", intent="agregar_accesorio")), [])
        self.assertEqual(self.anotar(tracker({}, "4 por 2", pregunta="ancho", intent="informar_medidas")), [])

    def test_la_direccion_no_es_una_madera(self):
        t = tracker({}, "calle Los Cedros 12, Equipetrol", [{"entity": "tipo_madera", "value": "cedros"}],
                    pregunta="ubicacion", intent="elegir_madera")
        self.assertEqual(self.anotar(t), [])

    def test_fuera_de_un_porton_no_anota(self):
        t = tracker({}, "el parque de tajibo", [{"entity": "tipo_madera", "value": "tajibo"}],
                    intent="cotizar_parque", formulario=None)
        self.assertEqual(self.anotar(t), [])


class Disenos(unittest.TestCase):
    def test_solo_se_pregunta_el_diseno_si_hay_disenos_de_ese_tipo(self):
        formulario = ValidarFormularioCotizacion()
        with con_catalogo():
            con = correr(formulario.required_slots(FORMULARIO, CollectingDispatcher(), tracker({"tipo_porton": "corredizo"}), {}))
        with con_catalogo(SIN_DISENOS):
            sin = correr(formulario.required_slots(FORMULARIO, CollectingDispatcher(), tracker({"tipo_porton": "corredizo"}), {}))
        with patch("actions.backend.obtener_catalogo", AsyncMock(side_effect=backend.ErrorBackend("caído"))):
            caido = correr(formulario.required_slots(FORMULARIO, CollectingDispatcher(), tracker({"tipo_porton": "corredizo"}), {}))
        self.assertEqual(con, FORMULARIO)
        self.assertNotIn("diseno", sin)
        self.assertNotIn("diseno", caido)  # sin catálogo, la solicitud sigue sin el diseño
        self.assertEqual(len(sin), len(FORMULARIO) - 1)

    def test_la_pregunta_muestra_una_tarjeta_por_diseno_del_tipo_y_otro_diseno(self):
        dispatcher = CollectingDispatcher()
        with con_catalogo():
            eventos = correr(ActionPreguntarDiseno().run(dispatcher, tracker({"tipo_porton": "corredizo"}, pregunta="diseno"), {}))
        self.assertEqual(eventos, [])
        tarjetas = [m["custom"]["tarjeta"] for m in dispatcher.messages[:-1]]
        self.assertEqual([t["texto"] for t in tarjetas], ["*Clásico*\nTablas verticales.", "*Moderno*"])  # sin el batiente
        self.assertEqual(tarjetas[0]["imagen"], "https://machobol.test/portones/clasico-1.jpg")
        self.assertIsNone(tarjetas[1]["imagen"])
        self.assertEqual(json.loads(tarjetas[0]["botones"][0]["payload"][len("/elegir_diseno"):]), {"diseno": "CLASICO"})
        self.assertEqual(dispatcher.messages[-1]["buttons"], [portones.BOTON_OTRO_DISENO])
        self.assertNotIn("Bs", json.dumps(dispatcher.messages, ensure_ascii=False))

    def test_muestra_tres_disenos_por_tipo(self):
        corredizos = [
            {"codigo": f"C{i}", "tipo_porton": "CORREDIZO", "nombre": f"Diseño {i}", "descripcion": None, "material": None,
             "fotos": []}
            for i in range(1, 6)
        ]
        dispatcher = CollectingDispatcher()
        with con_catalogo({**CATALOGO, "disenos": corredizos}):
            correr(ActionPreguntarDiseno().run(dispatcher, tracker({"tipo_porton": "corredizo"}, pregunta="diseno"), {}))
        tarjetas = [m["custom"]["tarjeta"]["texto"] for m in dispatcher.messages if m.get("custom")]
        self.assertEqual(tarjetas, ["*Diseño 1*", "*Diseño 2*", "*Diseño 3*"])
        self.assertEqual(dispatcher.messages[-1]["buttons"], [portones.BOTON_OTRO_DISENO])

    def test_el_elevadizo_muestra_sus_disenos(self):
        dispatcher = CollectingDispatcher()
        with con_catalogo():
            correr(ActionPreguntarDiseno().run(dispatcher, tracker({"tipo_porton": "elevadizo"}, pregunta="diseno"), {}))
        self.assertEqual(dispatcher.messages[0]["custom"]["tarjeta"]["texto"], "*Paneles color madera*\nSube y queda bajo el techo.")
        self.assertIn("portón elevadizo", dispatcher.messages[-1]["text"])

    def test_al_repetir_la_pregunta_no_reenvia_las_fotos(self):
        primera = CollectingDispatcher()
        with con_catalogo():
            correr(ActionPreguntarDiseno().run(primera, tracker({"tipo_porton": "corredizo"}, pregunta="diseno"), {}))
        eventos = [
            {"event": "slot", "name": "requested_slot", "value": "tipo_porton"},
            {"event": "slot", "name": "requested_slot", "value": "diseno"},
            *({"event": "bot", "text": m.get("text"), "data": {"custom": m.get("custom")}} for m in primera.messages),
            {"event": "user", "text": "el de la foto"},
        ]
        segunda = CollectingDispatcher()
        with con_catalogo():
            correr(ActionPreguntarDiseno().run(segunda, tracker({"tipo_porton": "corredizo"}, pregunta="diseno", eventos=eventos), {}))
        self.assertEqual(len(segunda.messages), 1)
        self.assertIn("debajo de la foto", segunda.messages[0]["text"])
        # En una solicitud nueva (el formulario pidió otro dato desde entonces) sí se muestran de nuevo.
        self.assertFalse(portones.ya_mostro_disenos(eventos + [{"event": "slot", "name": "requested_slot", "value": None}]))

    def test_si_el_catalogo_falla_al_preguntar_no_queda_en_silencio(self):
        dispatcher = CollectingDispatcher()
        with patch("actions.backend.obtener_catalogo", AsyncMock(side_effect=backend.ErrorBackend("caído"))):
            eventos = correr(ActionPreguntarDiseno().run(dispatcher, tracker({"tipo_porton": "corredizo"}, pregunta="diseno"), {}))
        self.assertEqual(eventos, [])  # no inventa «otro diseño»
        self.assertEqual(dispatcher.messages[0]["response"], "utter_error_backend")
        sin = CollectingDispatcher()
        with con_catalogo(SIN_DISENOS):
            correr(ActionPreguntarDiseno().run(sin, tracker({"tipo_porton": "corredizo"}, pregunta="diseno"), {}))
        self.assertEqual(sin.messages[0]["buttons"], [portones.BOTON_OTRO_DISENO])

    def test_el_boton_el_nombre_o_pedir_otro_diseno(self):
        formulario = ValidarFormularioCotizacion()
        casos = [
            (tracker({"tipo_porton": "corredizo"}, "/elegir_diseno", [{"entity": "diseno", "value": "MODERNO"}]), {"diseno": "MODERNO"}),
            (tracker({"tipo_porton": "corredizo"}, "me gusta el clásico", pregunta="diseno"), {"diseno": "CLASICO"}),
            (tracker({"tipo_porton": "corredizo"}, "tengo mi propio diseño", pregunta="diseno"), {"diseno": "OTRO"}),
            (tracker({"tipo_porton": "corredizo"}, "ninguno de esos", pregunta="diseno", intent="negar"), {"diseno": "OTRO"}),
            (tracker({"tipo_porton": "corredizo"}, "el de la foto", pregunta="diseno"), {}),
            # Si no se está preguntando el diseño, un texto no lo cambia.
            (tracker({"tipo_porton": "corredizo"}, "el clásico", pregunta="ancho"), {}),
        ]
        with con_catalogo():
            for t, esperado in casos:
                self.assertEqual(correr(formulario.extract_diseno(CollectingDispatcher(), t, {})), esperado, t.latest_message["text"])

    def test_valida_que_el_diseno_sea_de_ese_tipo_de_porton(self):
        formulario = ValidarFormularioCotizacion()
        dispatcher = CollectingDispatcher()
        with con_catalogo():
            bien = correr(formulario.validate_diseno("CLASICO", dispatcher, tracker({"tipo_porton": "corredizo"}), {}))
            aluminio = correr(formulario.validate_diseno("MODERNO", dispatcher, tracker({"tipo_porton": "corredizo"}), {}))
            otro = correr(formulario.validate_diseno("OTRO", dispatcher, tracker({"tipo_porton": "corredizo"}), {}))
            batiente = correr(formulario.validate_diseno("RUSTICO", dispatcher, tracker({"tipo_porton": "corredizo"}), {}))
        self.assertEqual(bien, {"diseno": "CLASICO"})
        self.assertEqual(aluminio, {"diseno": "MODERNO"})  # el material lo propone Ventas: no se pregunta
        self.assertEqual(otro, {"diseno": "OTRO"})
        self.assertEqual(batiente, {"diseno": None})
        self.assertIn("ya no está en nuestro catálogo", dispatcher.messages[0]["text"])


class Ubicacion(unittest.TestCase):
    def test_la_ubicacion_de_whatsapp_se_toma_en_cualquier_momento(self):
        formulario = ValidarFormularioCotizacion()
        entidades = PIN + [{"entity": "direccion", "value": "Casa Pérez, Urb. Las Palmas"}]
        for pregunta in ("ubicacion", "ancho", None):
            resultado = correr(formulario.extract_ubicacion(
                CollectingDispatcher(), tracker({}, "/compartir_ubicacion", entidades, pregunta=pregunta, intent="compartir_ubicacion"), {}
            ))
            self.assertEqual(resultado, {"ubicacion": {"lat": -17.8058, "lng": -63.2072, "direccion": "Casa Pérez, Urb. Las Palmas"}})

    def test_la_direccion_escrita_solo_cuando_se_la_pidio(self):
        formulario = ValidarFormularioCotizacion()
        direccion = "Barrio Las Palmas, calle 3 #45, frente al colegio"
        casos = [
            (tracker({}, direccion, pregunta="ubicacion", intent="informar_medidas"), {"ubicacion": {"direccion": direccion}}),
            (tracker({}, "Plan 3000, cerca del mercado", pregunta="ubicacion", intent="nlu_fallback"),
             {"ubicacion": {"direccion": "Plan 3000, cerca del mercado"}}),
            (tracker({}, "Los Lotes", pregunta="ubicacion", intent="nlu_fallback"), {"ubicacion": {"direccion": "Los Lotes"}}),
            (tracker({}, direccion, pregunta="medidas_confirmadas", intent="informar_medidas"), {}),
            # Otra cosa, no una dirección: "con motor", un botón, "le mando mi ubicación" sin la ubicación.
            (tracker({}, "con motor", pregunta="ubicacion", intent="agregar_accesorio"), {}),
            (tracker({}, "/hablar_con_asesor", pregunta="ubicacion", intent="hablar_con_asesor"), {}),
            (tracker({}, "le mando mi ubicación", pregunta="ubicacion", intent="compartir_ubicacion"), {}),
            (tracker({}, "sí", pregunta="ubicacion", intent="confirmar"), {}),
        ]
        for t, esperado in casos:
            self.assertEqual(correr(formulario.extract_ubicacion(CollectingDispatcher(), t, {})), esperado, t.latest_message["text"])

    def test_los_numeros_de_la_direccion_no_cambian_las_medidas_ni_el_tipo(self):
        formulario = ValidarFormularioCotizacion()
        eventos = [
            {"event": "slot", "name": "ancho", "value": 4.0},
            {"event": "slot", "name": "alto", "value": 2.2},
            {"event": "slot", "name": "tipo_porton", "value": "corredizo"},
            {"event": "user", "text": "calle 21 y 3er anillo, casa de rejas"},
        ]
        t = tracker({"ancho": 21.0, "alto": 3.0, "tipo_porton": "batiente"},
                    "calle 21 y 3er anillo, casa de rejas", pregunta="ubicacion", intent="informar_medidas", eventos=eventos)
        dispatcher = CollectingDispatcher()
        self.assertEqual(formulario.validate_ancho(21.0, dispatcher, t, {}), {"ancho": 4.0})
        self.assertEqual(formulario.validate_alto(3.0, dispatcher, t, {}), {"alto": 2.2})
        self.assertEqual(correr(formulario.validate_tipo_porton("batiente", dispatcher, t, {})), {"tipo_porton": "corredizo"})
        self.assertEqual(dispatcher.messages, [])  # ni "la medida debe estar entre…" ni otros avisos

    def test_de_acuerdo_leido_como_aceptar_confirma_las_medidas(self):
        formulario = ValidarFormularioCotizacion()
        leido_mal = tracker({}, "de acuerdo", pregunta="medidas_confirmadas", intent="aceptar_cotizacion")
        boton = tracker({}, "/aceptar_cotizacion", [{"entity": "codigo_pedido", "value": "MCH-2026-0050"}],
                        pregunta="medidas_confirmadas", intent="aceptar_cotizacion")
        otra_pregunta = tracker({}, "de acuerdo", pregunta="ubicacion", intent="aceptar_cotizacion")
        self.assertEqual(correr(formulario.extract_medidas_confirmadas(CollectingDispatcher(), leido_mal, {})),
                         {"medidas_confirmadas": True})
        self.assertEqual(correr(formulario.extract_medidas_confirmadas(CollectingDispatcher(), boton, {})), {})
        self.assertEqual(correr(formulario.extract_medidas_confirmadas(CollectingDispatcher(), otra_pregunta, {})), {})

    def test_le_mando_mi_ubicacion_durante_la_solicitud_explica_como(self):
        dispatcher = CollectingDispatcher()
        correr(ActionRecibirUbicacion().run(dispatcher, tracker({}, "le mando mi ubicación", pregunta="ancho"), {}))
        self.assertEqual(dispatcher.messages[0]["response"], "utter_como_enviar_ubicacion")
        with patch("actions.actions.ActionInformarNegocio.run", AsyncMock(return_value=[])) as informar:
            correr(ActionRecibirUbicacion().run(CollectingDispatcher(), tracker({}, "mándeme su ubicación", pregunta="ancho"), {}))
        informar.assert_awaited_once()

    def test_valida_la_ubicacion(self):
        formulario = ValidarFormularioCotizacion()
        t = tracker({})
        self.assertEqual(formulario.validate_ubicacion({"lat": -17.8, "lng": -63.2}, CollectingDispatcher(), t, {}),
                         {"ubicacion": {"lat": -17.8, "lng": -63.2}})
        self.assertEqual(formulario.validate_ubicacion({"direccion": "Calle 3"}, CollectingDispatcher(), t, {}),
                         {"ubicacion": {"direccion": "Calle 3"}})
        self.assertEqual(formulario.validate_ubicacion({}, CollectingDispatcher(), t, {}), {"ubicacion": None})
        self.assertEqual(formulario.validate_ubicacion("x", CollectingDispatcher(), t, {}), {"ubicacion": None})

    def test_la_pregunta_explica_las_dos_formas(self):
        dispatcher = CollectingDispatcher()
        correr(ActionPreguntarUbicacion().run(dispatcher, tracker({}), {}))
        self.assertIn("Ubicación", dispatcher.messages[0]["text"])
        self.assertIn("escríbame la dirección", dispatcher.messages[0]["text"])

    def test_coordenadas_invalidas_no_son_una_ubicacion(self):
        self.assertIsNone(portones.ubicacion_compartida([{"entity": "latitud", "value": 120}, {"entity": "longitud", "value": -63.2}]))
        self.assertIsNone(portones.ubicacion_compartida([{"entity": "latitud", "value": "-17.8"}, {"entity": "longitud", "value": -63.2}]))
        self.assertIsNone(portones.ubicacion_compartida([{"entity": "latitud", "value": True}, {"entity": "longitud", "value": -63.2}]))
        self.assertEqual(portones.ubicacion_compartida(PIN), {"lat": -17.8058, "lng": -63.2072})

    def test_fuera_de_la_solicitud(self):
        dispatcher = CollectingDispatcher()
        correr(ActionRecibirUbicacion().run(dispatcher, tracker({}, "/compartir_ubicacion", PIN, intent="compartir_ubicacion", formulario=None), {}))
        self.assertTrue(dispatcher.messages[0]["text"].startswith("Recibí su ubicación."))
        # "Mándeme su ubicación" pregunta dónde está el negocio.
        with patch("actions.actions.ActionInformarNegocio.run", AsyncMock(return_value=[])) as informar:
            correr(ActionRecibirUbicacion().run(CollectingDispatcher(), tracker({}, "mándeme su ubicación", formulario=None), {}))
        informar.assert_awaited_once()


SOLICITUD = {
    "tipo_porton": "corredizo", "diseno": "CLASICO", "ancho": 5.0, "alto": 2.4, "medidas_confirmadas": True,
    "accesorios": ["motor", "puerta_ingreso"],
    "ubicacion": {"lat": -17.8058, "lng": -63.2072, "direccion": "Urb. Las Palmas, calle 3 #45"},
    "preferencias": ["tajibo"],
}
AVISO_PROPUESTA = (
    "Nuestra encargada de ventas le enviará por este chat, en menos de 24 horas, la proforma con su propuesta: "
    "la madera y el precio."
)


class Solicitud(unittest.TestCase):
    def solicitar(self, slots, catalogo=CATALOGO, respuesta=None, error=None):
        dispatcher = CollectingDispatcher()
        enviar = AsyncMock(return_value=respuesta or {"codigo": "MCH-2026-0050", "estado": "COTIZACION_SOLICITADA"}, side_effect=error)
        with con_catalogo(catalogo), patch("actions.backend.solicitar_cotizacion_porton", enviar):
            eventos = correr(ActionSolicitarCotizacion().run(dispatcher, tracker(slots, formulario=None), {}))
        return dispatcher, enviar, eventos

    def test_envia_la_solicitud_a_ventas_sin_madera_ni_precio(self):
        dispatcher, enviar, eventos = self.solicitar(SOLICITUD)
        enviar.assert_awaited_once_with({
            "wa_id": "59170000001", "tipo_porton": "CORREDIZO", "ancho_m": 5.0, "alto_m": 2.4, "diseno": "CLASICO",
            "accesorios": ["MOTOR_CORREDIZO", "PUERTA_INGRESO"],
            "observaciones": "El cliente mencionó: tajibo.",
            "direccion": "Urb. Las Palmas, calle 3 #45", "ubicacion": {"lat": -17.8058, "lng": -63.2072},
        })
        self.assertEqual(dispatcher.messages[0]["text"], "\n".join([
            "¡Listo! Registré su solicitud de cotización *MCH-2026-0050*:",
            "• Portón corredizo «Clásico» de 5,00 m × 2,40 m (medidas referenciales)",
            "• Con motor para portón corredizo y puerta de ingreso peatonal",
            "• Instalación: Urb. Las Palmas, calle 3 #45 (y la ubicación que me envió)",
            "• Le paso a ventas lo que me comentó: tajibo",
            AVISO_PROPUESTA,
        ]))
        self.assertEqual(len(dispatcher.messages), 1)  # sin proforma: la envía Ventas con su propuesta
        self.assertNotIn("\n\n", dispatcher.messages[0]["text"])
        reiniciados = slots_de(eventos)
        self.assertTrue(all(reiniciados[s] is None for s in SLOTS_COTIZACION))
        self.assertIn("preferencias", reiniciados)

    def test_un_porton_elevadizo_sin_preferencias(self):
        # El motor que nombró antes de elegir el elevadizo no va: el catálogo no tiene uno para ese tipo.
        slots = {**SOLICITUD, "tipo_porton": "elevadizo", "diseno": "ELEVADIZO_PANELES", "preferencias": None}
        dispatcher, enviar, _ = self.solicitar(slots)
        datos = enviar.await_args.args[0]
        self.assertEqual(datos["tipo_porton"], "ELEVADIZO")
        self.assertEqual(datos["diseno"], "ELEVADIZO_PANELES")
        self.assertEqual(datos["accesorios"], ["PUERTA_INGRESO"])
        self.assertNotIn("observaciones", datos)
        texto = dispatcher.messages[0]["text"]
        self.assertIn("• Portón elevadizo de paneles «Paneles color madera» de 5,00 m × 2,40 m", texto)
        self.assertIn("• Con puerta de ingreso peatonal\n", texto)
        self.assertNotIn("Le paso a ventas", texto)
        self.assertTrue(texto.endswith(AVISO_PROPUESTA))

    def test_otro_diseno_y_solo_la_ubicacion_de_whatsapp(self):
        slots = {**SOLICITUD, "diseno": "OTRO", "accesorios": [], "ubicacion": {"lat": -17.8, "lng": -63.2}}
        dispatcher, enviar, _ = self.solicitar(slots)
        datos = enviar.await_args.args[0]
        self.assertNotIn("diseno", datos)
        self.assertNotIn("direccion", datos)
        self.assertEqual(datos["accesorios"], [])
        self.assertEqual(datos["ubicacion"], {"lat": -17.8, "lng": -63.2})
        self.assertEqual(datos["observaciones"], "Quiere otro diseño, que no está en el catálogo: conversarlo con el cliente. "
                                                 "El cliente mencionó: tajibo.")
        self.assertIn("• Portón corredizo de 5,00 m", dispatcher.messages[0]["text"])
        self.assertIn("• Sin accesorios\n", dispatcher.messages[0]["text"])
        self.assertIn("• Instalación: la ubicación que me envió", dispatcher.messages[0]["text"])

    def test_las_observaciones_caben_en_lo_que_admite_el_backend(self):
        slots = {**SOLICITUD, "preferencias": [f"«preferencia número {i} del cliente»" for i in range(40)]}
        _, enviar, _ = self.solicitar(slots)
        observaciones = enviar.await_args.args[0]["observaciones"]
        self.assertLessEqual(len(observaciones), 500)
        self.assertTrue(observaciones.endswith("…"))

    def test_sin_disenos_en_el_catalogo_y_solo_la_direccion(self):
        slots = {**SOLICITUD, "diseno": None, "preferencias": [], "ubicacion": {"direccion": "Calle Los Cedros 12, Equipetrol"}}
        _, enviar, _ = self.solicitar(slots, catalogo=SIN_DISENOS)
        datos = enviar.await_args.args[0]
        self.assertNotIn("diseno", datos)
        self.assertNotIn("observaciones", datos)
        self.assertNotIn("ubicacion", datos)
        self.assertEqual(datos["direccion"], "Calle Los Cedros 12, Equipetrol")

    def test_si_el_backend_falla_conserva_los_datos(self):
        dispatcher, _, eventos = self.solicitar(SOLICITUD, error=backend.ErrorBackend("caído"))
        self.assertEqual(dispatcher.messages[0]["response"], "utter_error_backend")
        self.assertEqual(eventos, [SlotSet("pedido_codigo", None)])


def pedido(codigo, estado):
    return {"codigo": codigo, "estado": estado, "estado_nombre": estado.title(), "fase": None, "fecha_reunion": None,
            "fecha_instalacion": None, "precio": None, "pagado": "0.00", "saldo": None}


class RespuestaALaCotizacion(unittest.TestCase):
    def aceptar(self, pedidos, texto="/aceptar_cotizacion", entidades=None):
        dispatcher = CollectingDispatcher()
        with patch("actions.backend.estado_pedidos", AsyncMock(return_value=pedidos)) as estado:
            eventos = correr(ActionAceptarCotizacion().run(
                dispatcher, tracker({}, texto, entidades, intent="aceptar_cotizacion", formulario=None), {}
            ))
        return dispatcher, slots_de(eventos), estado

    def test_si_agendar_deja_lista_la_pregunta_del_horario(self):
        entidades = [{"entity": "codigo_pedido", "value": "MCH-2026-0050"}]
        dispatcher, slots, estado = self.aceptar([pedido("MCH-2026-0050", "COTIZADO")], entidades=entidades)
        estado.assert_awaited_once_with("59170000001", "MCH-2026-0050")
        self.assertEqual(slots, {"pedido_codigo": "MCH-2026-0050", "pedido_confirmado": True, "preferencia_reunion": None})
        self.assertEqual(dispatcher.messages, [])

    def test_sin_codigo_acepta_la_ultima_cotizada(self):
        pedidos = [pedido("MCH-2026-0051", "COTIZACION_SOLICITADA"), pedido("MCH-2026-0050", "COTIZADO")]
        _, slots, _ = self.aceptar(pedidos, texto="acepto la cotización")
        self.assertEqual(slots["pedido_codigo"], "MCH-2026-0050")

    def test_una_solicitud_en_revision_todavia_no_se_acepta(self):
        dispatcher, slots, _ = self.aceptar([pedido("MCH-2026-0051", "COTIZACION_SOLICITADA")], texto="acepto")
        self.assertIn("todavía está en revisión", dispatcher.messages[0]["text"])
        self.assertIsNone(slots["pedido_codigo"])

    def test_ya_pidio_la_reunion_o_no_hay_cotizacion(self):
        dispatcher, slots, _ = self.aceptar([pedido("MCH-2026-0050", "REUNION_SOLICITADA")], texto="acepto MCH-2026-0050")
        self.assertIn("reunión solicitada", dispatcher.messages[0]["text"])
        self.assertIsNone(slots["pedido_codigo"])
        dispatcher, slots, _ = self.aceptar([], texto="acepto la cotización")
        self.assertIn("No encuentro una cotización a su nombre", dispatcher.messages[0]["text"])
        self.assertIsNone(slots["pedido_codigo"])

    def test_ver_proforma_la_adjunta_y_ofrece_la_reunion(self):
        dispatcher = CollectingDispatcher()
        entidades = [{"entity": "codigo_pedido", "value": "MCH-2026-0050"}]
        with patch("actions.backend.estado_pedidos", AsyncMock(return_value=[pedido("MCH-2026-0050", "COTIZADO")])):
            correr(ActionVerCotizacion().run(dispatcher, tracker({}, "/ver_cotizacion", entidades, intent="ver_cotizacion", formulario=None), {}))
        self.assertEqual(dispatcher.messages[0]["custom"], {"adjunto": "proforma", "pedido": "MCH-2026-0050"})
        botones = dispatcher.messages[1]["buttons"]
        self.assertEqual([b["title"] for b in botones], ["Sí, agendar", "Tengo dudas", "Ahora no"])
        self.assertEqual(botones[0]["payload"], '/aceptar_cotizacion{"codigo_pedido": "MCH-2026-0050"}')

    def test_ver_proforma_de_una_solicitud_en_revision(self):
        dispatcher = CollectingDispatcher()
        with patch("actions.backend.estado_pedidos", AsyncMock(return_value=[pedido("MCH-2026-0051", "COTIZACION_SOLICITADA")])):
            correr(ActionVerCotizacion().run(dispatcher, tracker({}, "quiero ver mi proforma", intent="ver_cotizacion", formulario=None), {}))
        self.assertEqual(len(dispatcher.messages), 1)
        self.assertIn("todavía está en revisión", dispatcher.messages[0]["text"])

    def test_si_agendar_de_otra_cotizacion_mientras_confirma_un_parque(self):
        formulario = ValidarFormularioConfirmarPedido()
        entidades = [{"entity": "codigo_pedido", "value": "MCH-2026-0050"}]
        t = tracker({"pedido_codigo": "MCH-2026-0049"}, "/aceptar_cotizacion", entidades, pregunta="pedido_confirmado",
                    intent="aceptar_cotizacion", formulario="formulario_confirmar_pedido")
        self.assertEqual(formulario.validate_pedido_confirmado(True, CollectingDispatcher(), t, {}),
                         {"pedido_confirmado": True, "pedido_codigo": "MCH-2026-0050"})
        mismo = tracker({"pedido_codigo": "MCH-2026-0049"}, "sí", pregunta="pedido_confirmado", intent="confirmar",
                        formulario="formulario_confirmar_pedido")
        self.assertEqual(formulario.validate_pedido_confirmado(True, CollectingDispatcher(), mismo, {}), {"pedido_confirmado": True})

    def test_un_boton_no_es_el_horario_de_la_reunion(self):
        formulario = ValidarFormularioConfirmarPedido()
        t = tracker({}, formulario="formulario_confirmar_pedido")
        self.assertEqual(formulario.validate_preferencia_reunion("/hablar_con_asesor", CollectingDispatcher(), t, {}),
                         {"preferencia_reunion": None})
        self.assertEqual(formulario.validate_preferencia_reunion("el jueves en la tarde", CollectingDispatcher(), t, {}),
                         {"preferencia_reunion": "el jueves en la tarde"})


if __name__ == "__main__":
    unittest.main()
