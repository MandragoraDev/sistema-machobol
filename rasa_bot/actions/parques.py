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

# Tarjetas que se envían de una vez (una gama). WhatsApp limita los mensajes seguidos a un mismo cliente (unos 6 s
# por mensaje, con algo de margen para ráfagas): por eso los parques se muestran por gama y no todos juntos.
MAX_TARJETAS = 6
# Fotos por parque que se envían: la primera va de cabecera de la tarjeta con los botones.
MAX_FOTOS = 3
NOTA_A_MEDIDA = "Los parques con accesorios de fibra y los miradores se cotizan con un asesor, según lo que necesite."
AVISO_PRECIO = "El precio final, la instalación y el traslado se acuerdan con un asesor, en una reunión sin costo."
BOTON_ASESOR = {"title": "Hablar con asesor", "payload": "/hablar_con_asesor"}
BOTON_OTRAS_GAMAS = {"title": "Otras gamas", "payload": "/consultar_parques"}
OTROS_MODELOS = "Otros modelos"
# Palabras de los nombres de gama que no la distinguen ("Gama Kinder", "Parques municipales").
_PALABRAS_DE_GAMA = {"gama", "linea", "modelos", "otros"}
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


def payload_gama(gama: str) -> str:
    return "/consultar_parques" + json.dumps({"gama": gama}, ensure_ascii=False)


def gamas(parques: List[Parque]) -> List[str]:
    """Las gamas (líneas) en el orden de la lista de precios."""
    vistas: List[str] = []
    for parque in parques:
        gama = parque.get("linea") or OTROS_MODELOS
        if gama not in vistas:
            vistas.append(gama)
    return vistas


def de_la_gama(parques: List[Parque], gama: str) -> List[Parque]:
    return [p for p in parques if (p.get("linea") or OTROS_MODELOS) == gama]


def buscar_gama(texto: Optional[str], parques: List[Parque]) -> Optional[str]:
    """La gama que nombra el texto ("Gama Kinder" de un botón, "los parques kinder", "municipales"). None si no nombra
    ninguna o si es ambiguo ("kinder especial" nombra dos)."""
    if not texto:
        return None
    todas = gamas(parques)
    normal = normalizar_texto(texto).strip()
    for gama in todas:
        if normalizar_texto(gama) == normal:
            return gama
    palabras = set(_palabras(texto))
    coinciden = [g for g in todas if set(p for p in _palabras(g) if p not in _PALABRAS_DE_GAMA and len(p) >= 4) & palabras]
    return coinciden[0] if len(coinciden) == 1 else None


def _desde(grupo: List[Parque]) -> str:
    return formatear_bs(min((p["precio_fijo"] for p in grupo), key=lambda precio: Decimal(str(precio))))


def texto_gamas(parques: List[Parque]) -> str:
    """La pregunta por la gama, con cuántos modelos tiene cada una y desde qué precio. Sin líneas en blanco: el canal
    REST de Rasa parte el texto en varios mensajes en cada "\n\n"."""
    lineas = ["*Parques infantiles de madera.* ¿Qué tipo de parque busca?"]
    for gama in gamas(parques):
        grupo = de_la_gama(parques, gama)
        modelos = f"1 modelo, {_desde(grupo)} Bs" if len(grupo) == 1 else f"{len(grupo)} modelos, desde {_desde(grupo)} Bs"
        lineas.append(f"• *{gama}*: {modelos}")
    lineas.append(NOTA_A_MEDIDA)
    return "\n".join(lineas)


def botones_gamas(parques: List[Parque]) -> List[Dict[str, str]]:
    botones = [{"title": gama, "payload": payload_gama(gama)} for gama in gamas(parques)]
    return botones + [BOTON_ASESOR] if len(botones) < 3 else botones


def texto_resumen(parque: Parque, aviso: bool = False) -> str:
    """La tarjeta de un modelo dentro de su gama: nombre, descripción y precio. Con `aviso`, también la aclaración del
    precio referencial (va en la última tarjeta, para no repetirla en todas)."""
    lineas = [f"*{parque['nombre']}*"]
    if parque.get("descripcion"):
        lineas.append(parque["descripcion"])
    lineas.append(f"Precio referencial: *{formatear_bs(parque['precio_fijo'])} Bs*")
    if aviso:
        lineas.append(AVISO_PRECIO)
    return "\n".join(lineas)


def botones_resumen(parque: Parque) -> List[Dict[str, str]]:
    """Cotizar, ver más fotos (si las hay) y volver a las gamas: hasta 3 botones, el máximo de WhatsApp."""
    botones = [{"title": "Cotizar este parque", "payload": payload("cotizar_parque", parque)}]
    if len(parque.get("fotos") or []) > 1:
        botones.append({"title": "Más fotos", "payload": payload("elegir_parque", parque)})
    botones.append(BOTON_OTRAS_GAMAS)
    if len(botones) < 3:
        botones.append(BOTON_ASESOR)
    return botones


def texto_tarjeta(parque: Parque) -> str:
    """Lo que acompaña a las fotos de un parque: nombre, gama, descripción y precio referencial."""
    encabezado = f"*{parque['nombre']}*" + (f" · {parque['linea']}" if parque.get("linea") else "")
    lineas = [encabezado]
    if parque.get("descripcion"):
        lineas.append(parque["descripcion"])
    lineas.append(f"Precio referencial: *{formatear_bs(parque['precio_fijo'])} Bs*.")
    lineas.append(AVISO_PRECIO)
    return "\n".join(lineas)


def botones_tarjeta(parque: Parque) -> List[Dict[str, str]]:
    return [
        {"title": "Cotizar este parque", "payload": payload("cotizar_parque", parque)},
        BOTON_OTRAS_GAMAS,
        BOTON_ASESOR,
    ]


def resumen_para_catalogo(parques: List[Parque]) -> str:
    """Una línea para el catálogo general: "8 modelos, desde 8.000 Bs"."""
    desde = min((p["precio_fijo"] for p in parques), key=lambda precio: Decimal(str(precio)))
    modelos = "1 modelo" if len(parques) == 1 else f"{len(parques)} modelos"
    return f"• {modelos}, desde {formatear_bs(desde)} Bs"
