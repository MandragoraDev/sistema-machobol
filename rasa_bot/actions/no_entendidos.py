"""Mensajes que el asistente no entendió (nlu_fallback): qué se registra de cada uno para reentrenar el NLU.

Se guardan la frase, las intenciones que el modelo consideró más probables (sin `nlu_fallback`, que no es una
intención real sino la marca de "confianza bajo el umbral") y el formulario activo, si había.
"""
from typing import Any, Dict, List, Optional

MAX_INTENCIONES = 3
FALLBACK = "nlu_fallback"


def intenciones_probables(mensaje: Dict[str, Any], maximo: int = MAX_INTENCIONES) -> List[Dict[str, Any]]:
    """[{"intencion": "consultar_parques", "confianza": 0.3121}, …] a partir del intent_ranking del mensaje."""
    probables = []
    for candidata in mensaje.get("intent_ranking") or []:
        nombre = candidata.get("name")
        if not nombre or nombre == FALLBACK:
            continue
        confianza = min(max(float(candidata.get("confidence") or 0), 0.0), 1.0)
        probables.append({"intencion": nombre, "confianza": round(confianza, 4)})
        if len(probables) == maximo:
            break
    return probables


def texto_a_registrar(mensaje: Dict[str, Any]) -> Optional[str]:
    """El texto que escribió el cliente, o None si no hay nada que aprender (vacío o un botón con payload "/…")."""
    texto = (mensaje.get("text") or "").strip()
    if not texto or texto.startswith("/"):
        return None
    return texto[:1000]
