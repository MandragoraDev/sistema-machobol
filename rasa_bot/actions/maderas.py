"""Reconoce la madera que nombra el cliente entre las que ofrece el backend.

Las maderas no están fijas en el bot: salen de la base de datos (GET /api/internal/maderas), así que el
reconocimiento compara contra esa lista y funciona también con especies que el modelo NLU nunca vio.
"""
import re
from decimal import Decimal
from typing import Any, Dict, Iterable, List, Optional

from .medidas import normalizar_texto

Madera = Dict[str, Any]

# Materiales de los portones (tipo_material en la base de datos), en el orden en que el bot los ofrece.
NOMBRES_MATERIAL = {"MADERA": "Madera", "ALUMINIO": "Aluminio"}


def material_de(madera: Madera) -> str:
    return madera.get("material") or "MADERA"


def nombre_material(material: str) -> str:
    return NOMBRES_MATERIAL.get(material, material.capitalize())


def por_material(maderas: List[Madera]) -> Dict[str, List[Madera]]:
    """Las opciones agrupadas por material, en el orden de NOMBRES_MATERIAL (y después cualquier otro)."""
    presentes = {material_de(m) for m in maderas}
    orden = [m for m in NOMBRES_MATERIAL if m in presentes] + sorted(presentes - set(NOMBRES_MATERIAL))
    return {material: [m for m in maderas if material_de(m) == material] for material in orden}


def material_nombrado(texto: Optional[str], materiales: Iterable[str], exacto: bool = False) -> Optional[str]:
    """El material de `materiales` que nombra el texto ("quiero de madera", el botón «Madera»). Con `exacto`, el texto
    debe ser solo el material, con "de" o "en" delante o sin nada, y no una frase que lo menciona."""
    if not isinstance(texto, str):
        return None
    normal = normalizar_texto(texto).strip()
    for material in materiales:
        palabra = re.escape(normalizar_texto(nombre_material(material)))
        if re.fullmatch(rf"(?:de |en )?{palabra}", normal) if exacto else re.search(rf"\b{palabra}\b", normal):
            return material
    return None


def _espesor(madera: Madera) -> str:
    """"30.00" → "30"; "1.50" → "1.5"."""
    return f"{Decimal(str(madera['espesor_pulg'])):f}".rstrip("0").rstrip(".")


def buscar_madera(texto: Optional[str], maderas: List[Madera]) -> Optional[Madera]:
    """La madera que nombra el texto ("de tajibo", "Tajibo 30″", "cedro 1"). None si no nombra ninguna o es ambiguo."""
    if not texto:
        return None
    normal = normalizar_texto(texto).strip()

    # Botones: el texto es exactamente el nombre que ofreció el bot.
    for madera in maderas:
        if normalizar_texto(madera["nombre"]) == normal:
            return madera

    candidatas = [m for m in maderas if re.search(rf"\b{re.escape(normalizar_texto(m['especie']))}\b", normal)]
    if len(candidatas) == 1:
        return candidatas[0]
    if len(candidatas) > 1:
        # La misma especie en varios espesores: decide el número que haya escrito el cliente.
        numeros = {n.replace(",", ".") for n in re.findall(r"\d+(?:[.,]\d+)?", normal)}
        por_espesor = [m for m in candidatas if _espesor(m) in numeros]
        if len(por_espesor) == 1:
            return por_espesor[0]
    return None


def parecidas(texto: Optional[str], maderas: List[Madera]) -> List[Madera]:
    """Las opciones que el texto nombra a medias, si son varias: "tarara" (amarilla y colorada), "cedro" (1″ y 2″).
    Lista vacía si nombra una sola o ninguna."""
    if not isinstance(texto, str):
        return []
    normal = normalizar_texto(texto)
    nombradas = [m for m in maderas if re.search(rf"\b{re.escape(normalizar_texto(m['especie']).split()[0])}\b", normal)]
    return nombradas if len(nombradas) > 1 else []
