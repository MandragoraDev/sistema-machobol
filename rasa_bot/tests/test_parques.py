"""Pruebas del catálogo de parques: reconocer el modelo que nombra el cliente y los mensajes del asistente.

Ejecutar desde rasa_bot/:  .venv\\Scripts\\python -m unittest discover -s tests -v
"""
import json
import unittest

from actions.parques import (
    AVISO_PRECIO,
    botones_gamas,
    botones_resumen,
    botones_tarjeta,
    buscar_gama,
    buscar_parque,
    de_la_gama,
    gamas,
    parques_del_catalogo,
    resumen_para_catalogo,
    texto_gamas,
    texto_resumen,
    texto_tarjeta,
)


def _parque(codigo, nombre, linea, precio, descripcion=None, fotos=1):
    slug = codigo.lower().replace("_", "-")
    return {
        "codigo": codigo,
        "nombre": nombre,
        "linea": linea,
        "descripcion": descripcion,
        "tipo_porton": None,
        "modo_precio": "FIJO",
        "precio_fijo": f"{precio}.00",
        "fotos": [f"https://machobol.duckdns.org/parques/{slug}-{i + 1}.jpg" for i in range(fotos)],
        "precios": [],
    }


# Como lo devuelve GET /api/internal/catalogo (el catálogo real cargado por el seed).
PARQUES = [
    _parque("MINI_KINDER", "Parque Mini Kinder", "Gama Kinder", 8000, fotos=3),
    _parque("KINDER_ESPECIAL", "Parque Kinder Especial", "Gama Kinder", 15000),
    _parque("KINDER_MEDIANO", "Parque Kinder Mediano", "Gama Kinder", 25000),
    _parque("KINDER_GRANDE", "Parque Kinder Grande", "Gama Kinder", 45000),
    _parque("ESTANDAR_MEDIANO", "Parque Estándar Mediano", "Estándar / Especial", 20000),
    _parque("ESTANDAR_GRANDE", "Parque Estándar Grande", "Estándar / Especial", 28000),
    _parque("ESPECIAL_MEDIANO", "Parque Especial Mediano", "Estándar / Especial", 22000),
    _parque("MUNICIPAL_MEDIANO", "Parque Municipal Mediano", "Parques municipales", 58000, "Con resbalines de plancha.", 0),
]
CATALOGO = {
    "categorias": [
        {
            "nombre": "Portones",
            "productos": [{"nombre": "Portón Corredizo", "codigo": None, "modo_precio": "POR_M2", "tipo_porton": "CORREDIZO"}],
        },
        {"nombre": "Parques infantiles", "productos": PARQUES},
    ],
    "accesorios": [],
}


def _codigo(texto):
    parque = buscar_parque(texto, PARQUES)
    return parque["codigo"] if parque else None


class BuscarParque(unittest.TestCase):
    def test_el_codigo_de_los_botones(self):
        self.assertEqual(_codigo("MINI_KINDER"), "MINI_KINDER")
        self.assertEqual(_codigo("municipal_mediano"), "MUNICIPAL_MEDIANO")

    def test_el_nombre_que_escribe_el_cliente(self):
        self.assertEqual(_codigo("me interesa el mini kinder"), "MINI_KINDER")
        self.assertEqual(_codigo("Parque Kinder Grande"), "KINDER_GRANDE")
        self.assertEqual(_codigo("el estandar mediano"), "ESTANDAR_MEDIANO")
        self.assertEqual(_codigo("ESTÁNDAR GRANDE"), "ESTANDAR_GRANDE")

    def test_no_confunde_modelos_con_palabras_en_comun(self):
        # "especial" está en dos modelos y "mediano" en cuatro: deciden todas las palabras del nombre.
        self.assertEqual(_codigo("kinder especial"), "KINDER_ESPECIAL")
        self.assertEqual(_codigo("el especial mediano"), "ESPECIAL_MEDIANO")
        self.assertEqual(_codigo("kinder mediano"), "KINDER_MEDIANO")

    def test_una_palabra_que_solo_tiene_un_modelo(self):
        self.assertEqual(_codigo("info del municipal"), "MUNICIPAL_MEDIANO")
        self.assertEqual(_codigo("el mini"), "MINI_KINDER")

    def test_ambiguo_o_desconocido(self):
        self.assertIsNone(_codigo("el kinder"))
        self.assertIsNone(_codigo("un parque grande"))
        self.assertIsNone(_codigo("un mirador"))
        self.assertIsNone(_codigo(""))
        self.assertIsNone(_codigo(None))
        self.assertIsNone(buscar_parque("mini kinder", []))


class Catalogo(unittest.TestCase):
    def test_solo_los_productos_de_precio_fijo_con_codigo(self):
        self.assertEqual([p["codigo"] for p in parques_del_catalogo(CATALOGO)], [p["codigo"] for p in PARQUES])
        self.assertEqual(parques_del_catalogo({"categorias": []}), [])

    def test_resumen_para_el_catalogo_general(self):
        self.assertEqual(resumen_para_catalogo(PARQUES), "• 8 modelos, desde 8.000 Bs")
        self.assertEqual(resumen_para_catalogo(PARQUES[-1:]), "• 1 modelo, desde 58.000 Bs")


class Gamas(unittest.TestCase):
    def test_gamas_en_el_orden_de_la_lista_de_precios(self):
        self.assertEqual(gamas(PARQUES), ["Gama Kinder", "Estándar / Especial", "Parques municipales"])
        self.assertEqual([p["codigo"] for p in de_la_gama(PARQUES, "Estándar / Especial")], ["ESTANDAR_MEDIANO", "ESTANDAR_GRANDE", "ESPECIAL_MEDIANO"])

    def test_buscar_la_gama_del_boton_o_del_texto(self):
        self.assertEqual(buscar_gama("Gama Kinder", PARQUES), "Gama Kinder")
        self.assertEqual(buscar_gama("estándar / especial", PARQUES), "Estándar / Especial")
        self.assertEqual(buscar_gama("quiero ver los parques kinder", PARQUES), "Gama Kinder")
        self.assertEqual(buscar_gama("tienen parques municipales?", PARQUES), "Parques municipales")
        self.assertEqual(buscar_gama("los estandar", PARQUES), "Estándar / Especial")

    def test_sin_gama_o_ambiguo(self):
        self.assertIsNone(buscar_gama("quiero ver los parques", PARQUES))
        self.assertIsNone(buscar_gama("kinder especial", PARQUES))  # nombra dos gamas
        self.assertIsNone(buscar_gama(None, PARQUES))

    def test_pregunta_por_la_gama_con_cuantos_modelos_y_desde_que_precio(self):
        texto = texto_gamas(PARQUES)
        self.assertIn("• *Gama Kinder*: 4 modelos, desde 8.000 Bs", texto)
        self.assertIn("• *Estándar / Especial*: 3 modelos, desde 20.000 Bs", texto)
        self.assertIn("• *Parques municipales*: 1 modelo, 58.000 Bs", texto)
        self.assertIn("miradores", texto)
        self.assertNotIn("\n\n", texto)  # el canal REST de Rasa partiría el mensaje

    def test_un_boton_por_gama_que_cabe_en_whatsapp(self):
        botones = botones_gamas(PARQUES)
        self.assertEqual([b["title"] for b in botones], ["Gama Kinder", "Estándar / Especial", "Parques municipales"])
        self.assertTrue(all(len(b["title"]) <= 20 for b in botones))  # título de un botón
        self.assertEqual(json.loads(botones[1]["payload"].removeprefix("/consultar_parques")), {"gama": "Estándar / Especial"})
        # Con menos de 3 gamas, el tercer botón es "Hablar con asesor".
        self.assertEqual(botones_gamas(PARQUES[:1])[-1]["payload"], "/hablar_con_asesor")


class Mensajes(unittest.TestCase):
    def test_tarjeta_resumida_de_cada_modelo(self):
        self.assertEqual(texto_resumen(PARQUES[0]), "*Parque Mini Kinder*\nPrecio referencial: *8.000 Bs*")
        con_aviso = texto_resumen(PARQUES[-1], aviso=True)
        self.assertEqual(con_aviso, f"*Parque Municipal Mediano*\nCon resbalines de plancha.\nPrecio referencial: *58.000 Bs*\n{AVISO_PRECIO}")

    def test_botones_de_la_tarjeta_resumida(self):
        # Con más de una foto: cotizar, más fotos y otras gamas.
        botones = botones_resumen(PARQUES[0])
        self.assertEqual([b["title"] for b in botones], ["Cotizar este parque", "Más fotos", "Otras gamas"])
        self.assertEqual(json.loads(botones[0]["payload"].removeprefix("/cotizar_parque")), {"parque": "MINI_KINDER"})
        self.assertEqual(json.loads(botones[1]["payload"].removeprefix("/elegir_parque")), {"parque": "MINI_KINDER"})
        self.assertEqual(botones[2]["payload"], "/consultar_parques")
        # Con una foto o ninguna, no hay "Más fotos": el tercero es el asesor.
        self.assertEqual([b["title"] for b in botones_resumen(PARQUES[-1])], ["Cotizar este parque", "Otras gamas", "Hablar con asesor"])
        self.assertTrue(all(len(b["title"]) <= 20 for b in botones))

    def test_tarjeta_con_precio_y_descripcion(self):
        texto = texto_tarjeta(PARQUES[-1])
        self.assertTrue(texto.startswith("*Parque Municipal Mediano* · Parques municipales\nCon resbalines de plancha."))
        self.assertIn("Precio referencial: *58.000 Bs*.", texto)
        self.assertNotIn("None", texto_tarjeta(PARQUES[0]))

    def test_botones_de_la_tarjeta(self):
        botones = botones_tarjeta(PARQUES[0])
        self.assertEqual(len(botones), 3)  # botones de respuesta: máximo 3
        self.assertTrue(all(len(b["title"]) <= 20 for b in botones))
        self.assertEqual(json.loads(botones[0]["payload"].removeprefix("/cotizar_parque")), {"parque": "MINI_KINDER"})
        self.assertEqual(botones[1]["payload"], "/consultar_parques")


if __name__ == "__main__":
    unittest.main()
