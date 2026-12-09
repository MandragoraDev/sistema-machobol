"""Catálogo de parques infantiles: reconoce el modelo que nombra el cliente y arma los mensajes del asistente.

Los parques no están fijos en el bot: salen del catálogo del backend (GET /api/internal/catalogo), con su código, su
gama (línea), su precio fijo y los enlaces de sus fotos. Si el Admin agrega o desactiva un modelo, el bot lo refleja.
"""
import json
import re
from decimal import Decimal
from typing import Any, Dict, List, Optional

from .formato import formatear_bs
from .medidas import normalizar_texto

Parque = Dict[str, Any]

# Filas de una lista de WhatsApp: hasta 10; una queda para "Hablar con asesor".
MAX_PARQUES_EN_LISTA = 9
# Fotos por parque que se envían: la primera va de cabecera de la tarjeta con los botones.
MAX_FOTOS = 3
NOTA_A_MEDIDA = "Los parques con accesorios de fibra y los miradores se cotizan con un asesor, según lo que necesite."
BOTON_ASESOR = {"title": "Hablar con asesor", "payload": "/hablar_con_asesor"}
_PALABRAS_GENERICAS = {"parque", "parques", "infantil", "infantiles", "de", "el", "la"}


def parques_del_catalogo(catalogo: Dict[str, Any]) -> List[Parque]:
    """Productos de precio fijo con código (los parques), en el orden de la lista de precios."""
    return [
        producto
        for categoria in catalogo.get("categorias", [])
        for producto in categoria.get("productos", [])
        if producto.get("modo_precio") == "FIJO" and producto.get("codigo")
    ]


def _palabras(texto: str) -> List[str]:
    return [p for p in re.findall(r"[a-z0-9]+", normalizar_texto(texto)) if p not in _PALABRAS_GENERICAS]


def buscar_parque(texto: Optional[str], parques: List[Parque]) -> Optional[Parque]:
    """El parque que nombra el texto ("MINI_KINDER", "el kinder grande", "estandar mediano"). None si no nombra
    ninguno o si es ambiguo ("el kinder": hay cuatro)."""
    if not texto or not parques:
        return None
    codigo = texto.strip().upper()
    for parque in parques:
        if parque["codigo"] == codigo:
            return parque

    palabras = set(_palabras(texto))
    if not palabras:
        return None
    # Todas las palabras del nombre: "kinder especial" es el Kinder Especial y no el Especial Mediano.
    completos = [p for p in parques if set(_palabras(p["nombre"])) <= palabras]
    if completos:
        mayor = max(len(_palabras(p["nombre"])) for p in completos)
        mejores = [p for p in completos if len(_palabras(p["nombre"])) == mayor]
        return mejores[0] if len(mejores) == 1 else None
    # Una palabra que solo tiene un modelo: "el municipal", "el mini".
    unicos = []
    for parque in parques:
        propias = set(_palabras(parque["nombre"])) - {
            palabra for otro in parques if otro is not parque for palabra in _palabras(otro["nombre"])
        }
        if propias & palabras:
            unicos.append(parque)
    return unicos[0] if len(unicos) == 1 else None


def payload(intent: str, parque: Parque) -> str:
    return f"/{intent}" + json.dumps({"parque": parque["codigo"]})


def texto_lista(parques: List[Parque]) -> str:
    """Los modelos agrupados por gama, con su precio. Sin líneas en blanco: el canal REST de Rasa parte el texto en
    varios mensajes en cada "\\n\\n"."""
    lineas = ["*Parques infantiles de madera* (precios referenciales):"]
    linea_actual = None
    for parque in parques[:MAX_PARQUES_EN_LISTA]:
        if parque.get("linea") != linea_actual:
            linea_actual = parque.get("linea")
            if linea_actual:
                lineas.append(f"*{linea_actual}*")
        lineas.append(f"• {parque['nombre']}: {formatear_bs(parque['precio_fijo'])} Bs")
    lineas.append(NOTA_A_MEDIDA)
    lineas.append("Elija un modelo para ver sus fotos.")
    return "\n".join(lineas)


def botones_lista(parques: List[Parque]) -> List[Dict[str, str]]:
    return [{"title": p["nombre"], "payload": payload("elegir_parque", p)} for p in parques[:MAX_PARQUES_EN_LISTA]] + [
        BOTON_ASESOR
    ]


def texto_tarjeta(parque: Parque) -> str:
    """Lo que acompaña a las fotos de un parque: nombre, gama, descripción y precio referencial."""
    encabezado = f"*{parque['nombre']}*" + (f" · {parque['linea']}" if parque.get("linea") else "")
    lineas = [encabezado]
    if parque.get("descripcion"):
        lineas.append(parque["descripcion"])
    lineas.append(f"Precio referencial: *{formatear_bs(parque['precio_fijo'])} Bs*.")
    lineas.append("El precio final, la instalación y el traslado se acuerdan con un asesor, en una reunión sin costo.")
    return "\n".join(lineas)


def botones_tarjeta(parque: Parque) -> List[Dict[str, str]]:
    return [
        {"title": "Cotizar este parque", "payload": payload("cotizar_parque", parque)},
        {"title": "Ver otros parques", "payload": "/consultar_parques"},
        BOTON_ASESOR,
    ]


def resumen_para_catalogo(parques: List[Parque]) -> str:
    """Una línea para el catálogo general: "8 modelos, desde 8.000 Bs"."""
    desde = min((p["precio_fijo"] for p in parques), key=lambda precio: Decimal(str(precio)))
    modelos = "1 modelo" if len(parques) == 1 else f"{len(parques)} modelos"
    return f"• {modelos}, desde {formatear_bs(desde)} Bs"
