"""Cliente del backend de MACHOBOL: endpoints /api/internal/*, autenticados con el header X-Service-Token.

Rasa nunca calcula precios ni toca la base de datos (PLAN §1): todo lo pide aquí. Desde el 2026-12-22 tampoco recibe
precios de portones: los envía Ventas, con la proforma.
"""
import asyncio
import os
import time
from typing import Any, Dict, List, Optional
from urllib.parse import urlencode

import aiohttp

API_URL = os.environ.get("MACHOBOL_API_URL", "http://localhost:4000/api").rstrip("/")
SERVICE_TOKEN = os.environ.get("SERVICE_TOKEN", "")
_TIEMPO_MAXIMO = aiohttp.ClientTimeout(total=10)
# El catálogo (productos, diseños y accesorios) cambia poco: un minuto de caché evita pedirlo en cada pregunta.
_VIGENCIA_CATALOGO_S = 60

_catalogo: Optional[Dict[str, Any]] = None
_catalogo_leido_en = 0.0


class ErrorBackend(Exception):
    """El backend no respondió (status None) o rechazó la solicitud (status HTTP y mensaje del backend)."""

    def __init__(self, mensaje: str, status: Optional[int] = None):
        super().__init__(mensaje)
        self.status = status


async def _solicitar(metodo: str, ruta: str, cuerpo: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
    if not SERVICE_TOKEN:
        raise ErrorBackend("Falta SERVICE_TOKEN en rasa_bot/.env")
    try:
        async with aiohttp.ClientSession(timeout=_TIEMPO_MAXIMO) as sesion:
            async with sesion.request(
                metodo, f"{API_URL}{ruta}", json=cuerpo, headers={"X-Service-Token": SERVICE_TOKEN}
            ) as respuesta:
                datos = await respuesta.json(content_type=None)
                if respuesta.status >= 400:
                    raise ErrorBackend(f"{metodo} {ruta} → {respuesta.status}: {datos}", respuesta.status)
                return datos
    # En Python 3.10, asyncio.TimeoutError (el que lanza aiohttp al vencer el plazo) no es el TimeoutError estándar.
    except (aiohttp.ClientError, asyncio.TimeoutError, ValueError) as error:
        raise ErrorBackend(f"{metodo} {ruta} falló: {error!r}") from error


async def obtener_catalogo() -> Dict[str, Any]:
    global _catalogo, _catalogo_leido_en
    if _catalogo is None or time.monotonic() - _catalogo_leido_en > _VIGENCIA_CATALOGO_S:
        _catalogo = await _solicitar("GET", "/internal/catalogo")
        _catalogo_leido_en = time.monotonic()
    return _catalogo


async def maderas_disponibles(tipo_porton: str, diseno: Optional[str] = None) -> List[Dict[str, Any]]:
    """Materiales en que se fabrica ese tipo de portón: nombre y material (MADERA o ALUMINIO), ni precios ni stock. Con
    el código de un diseño del catálogo, solo los de su material (un diseño de aluminio se hace en aluminio)."""
    parametros = {"tipo_porton": tipo_porton.upper(), **({"diseno": diseno} if diseno else {})}
    return await _solicitar("GET", f"/internal/maderas?{urlencode(parametros)}")


async def solicitar_cotizacion_porton(datos: Dict[str, Any]) -> Dict[str, Any]:
    """Deja la solicitud de cotización del portón para Ventas (sin precio). Devuelve { codigo, estado, estado_nombre }."""
    return await _solicitar("POST", "/internal/solicitudes-porton", datos)


async def cotizar_parque(wa_id: str, codigo: str) -> Dict[str, Any]:
    """Crea el pedido COTIZADO de un parque del catálogo, con su precio fijo vigente."""
    return await _solicitar("POST", "/internal/cotizaciones/parque", {"wa_id": wa_id, "parque": codigo})


_negocio: Optional[Dict[str, Any]] = None
_negocio_leido_en = 0.0


async def obtener_negocio() -> Dict[str, Any]:
    """Datos del negocio que responde el bot (ubicación, horario, formas de pago, anticipo…). Un minuto de caché."""
    global _negocio, _negocio_leido_en
    if _negocio is None or time.monotonic() - _negocio_leido_en > _VIGENCIA_CATALOGO_S:
        _negocio = await _solicitar("GET", "/internal/negocio")
        _negocio_leido_en = time.monotonic()
    return _negocio


async def solicitar_reunion(codigo: str, wa_id: str, preferencia: Optional[str]) -> Dict[str, Any]:
    """El cliente acepta la cotización y pide una reunión con un asesor (el backend avisa al encargado)."""
    cuerpo = {"wa_id": wa_id, **({"preferencia": preferencia} if preferencia else {})}
    return await _solicitar("POST", f"/internal/pedidos/{codigo}/reunion", cuerpo)


async def solicitar_asesor(wa_id: str, motivo: Optional[str]) -> Dict[str, Any]:
    """El cliente pide hablar con un asesor: el backend avisa al encargado con sus datos, su consulta y su último pedido."""
    cuerpo = {"wa_id": wa_id, **({"motivo": motivo} if motivo else {})}
    return await _solicitar("POST", "/internal/asesor", cuerpo)


async def registrar_no_entendido(
    wa_id: str, texto: str, intenciones: List[Dict[str, Any]], formulario: Optional[str]
) -> Dict[str, Any]:
    """Guarda un mensaje que el asistente no entendió, con las intenciones más probables (para reentrenar el NLU)."""
    cuerpo = {"wa_id": wa_id, "texto": texto, "intenciones": intenciones, "formulario": formulario}
    return await _solicitar("POST", "/internal/no-entendidos", cuerpo)


async def estado_pedidos(wa_id: str, codigo: Optional[str] = None) -> List[Dict[str, Any]]:
    """Pedidos recientes del cliente (o uno, por su código) con su estado, fase y saldo."""
    consulta = {"wa_id": wa_id, **({"codigo": codigo} if codigo else {})}
    return (await _solicitar("GET", f"/internal/pedidos/estado?{urlencode(consulta)}"))["pedidos"]
