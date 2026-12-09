"""Pruebas de lo que se registra de cada mensaje no entendido (nlu_fallback).

Ejecutar desde rasa_bot/:  .venv\\Scripts\\python -m unittest discover -s tests -v
"""
import unittest

from actions.no_entendidos import intenciones_probables, texto_a_registrar

# Como queda latest_message cuando FallbackClassifier no alcanza el umbral: nlu_fallback va primero en el ranking.
MENSAJE = {
    "text": "tienen juegos pa la escuela",
    "intent": {"name": "nlu_fallback", "confidence": 0.4},
    "intent_ranking": [
        {"name": "nlu_fallback", "confidence": 0.4},
        {"name": "consultar_parques", "confidence": 0.31214},
        {"name": "consultar_productos", "confidence": 0.2876},
        {"name": "cotizar_porton", "confidence": 0.1},
        {"name": "saludar", "confidence": 0.05},
    ],
}


class Intenciones(unittest.TestCase):
    def test_las_tres_mas_probables_sin_nlu_fallback(self):
        self.assertEqual(intenciones_probables(MENSAJE), [
            {"intencion": "consultar_parques", "confianza": 0.3121},
            {"intencion": "consultar_productos", "confianza": 0.2876},
            {"intencion": "cotizar_porton", "confianza": 0.1},
        ])

    def test_sin_ranking_o_con_valores_raros(self):
        self.assertEqual(intenciones_probables({"text": "hola"}), [])
        raro = {"intent_ranking": [{"name": "saludar", "confidence": 1.7}, {"name": None, "confidence": 0.5}, {"name": "despedir"}]}
        self.assertEqual(intenciones_probables(raro), [
            {"intencion": "saludar", "confianza": 1.0},
            {"intencion": "despedir", "confianza": 0.0},
        ])


class Texto(unittest.TestCase):
    def test_registra_lo_que_escribio_el_cliente(self):
        self.assertEqual(texto_a_registrar(MENSAJE), "tienen juegos pa la escuela")
        self.assertEqual(len(texto_a_registrar({"text": "a" * 1500})), 1000)

    def test_no_registra_vacios_ni_botones(self):
        self.assertIsNone(texto_a_registrar({"text": "   "}))
        self.assertIsNone(texto_a_registrar({}))
        self.assertIsNone(texto_a_registrar({"text": '/elegir_parque{"parque": "X"}'}))


if __name__ == "__main__":
    unittest.main()
