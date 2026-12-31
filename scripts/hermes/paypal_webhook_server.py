#!/usr/bin/env python3
"""
paypal_webhook_server.py — Receptor HTTPS de Webhooks PayPal (Hermes VPS)
Solo stdlib Python 3. Se ejecuta detrás de Caddy en 127.0.0.1:8789.

Seguridad (fail-closed):
  - Verifica criptográficamente cada POST mediante PayPal
    `POST /v1/notifications/verify-webhook-signature` (rechaza con 401 si falla).
  - Reutiliza las reglas estrictas de `paypal_pro_activator.py`:
      * Solo 4.99 EUR (pro_monthly, +31 días) y 29.99 EUR (pro_annual, +366 días).
      * Ignora cafés de 5.00 EUR, Sentinel-IA de 149.00 EUR y otras divisas.
  - Deduplica `CHECKOUT.ORDER.COMPLETED` y `PAYMENT.CAPTURE.COMPLETED` usando
    `order_id` canónico en el ledger atómico compartido.
"""

from __future__ import annotations

import argparse
import http.server
import json
import os
import sys
import threading
import urllib.error
import urllib.request
from typing import Any, Callable, Dict, Optional

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
if SCRIPT_DIR not in sys.path:
    sys.path.insert(0, SCRIPT_DIR)

import paypal_pro_activator as ppa  # noqa: E402

SUPPORTED_EVENTS = frozenset(
    {
        "PAYMENT.CAPTURE.COMPLETED",
        "CHECKOUT.ORDER.COMPLETED",
        "PAYMENT.SALE.COMPLETED",
    }
)
MAX_BODY_BYTES = 1024 * 1024
_LEDGER_LOCK = threading.Lock()


def _fetch_paypal_order(api_base: str, token: str, order_id: str) -> Dict[str, Any]:
    req = urllib.request.Request(
        f"{api_base.rstrip('/')}/v2/checkout/orders/{order_id}",
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
            "User-Agent": ppa.USER_AGENT,
        },
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=15.0) as resp:
        return json.loads(resp.read().decode("utf-8"))


def _extract_email_from_order(order_obj: Dict[str, Any]) -> Optional[str]:
    if not isinstance(order_obj, dict):
        return None
    for pu in order_obj.get("purchase_units") or []:
        if not isinstance(pu, dict):
            continue
        for field in (pu.get("custom_id"), pu.get("description"), pu.get("invoice_id")):
            email = ppa.extract_email_from_text(str(field or ""))
            if email:
                return email
        note = str(pu.get("note_to_payee") or "")
        email = ppa.extract_email_from_text(note)
        if email:
            return email
        for item in pu.get("items") or []:
            if isinstance(item, dict):
                email = ppa.extract_email_from_text(str(item.get("description") or ""))
                if email:
                    return email
    payer = order_obj.get("payer") or {}
    if isinstance(payer, dict):
        return ppa.extract_email_from_text(str(payer.get("email_address") or ""))
    return None


def extract_webhook_payment_info(
    event: Dict[str, Any],
    fetch_order_fn: Optional[Callable[[str], Dict[str, Any]]] = None,
) -> Optional[Dict[str, Any]]:
    event_type = str(event.get("event_type") or "").strip().upper()
    if event_type not in SUPPORTED_EVENTS:
        return None

    resource = event.get("resource") or {}
    if not isinstance(resource, dict):
        return None

    amount_val: Any = None
    currency = ""
    canonical_tx_id = ""
    order_id = ""
    email: Optional[str] = None

    if event_type == "CHECKOUT.ORDER.COMPLETED":
        order_id = str(resource.get("id") or "").strip()
        canonical_tx_id = order_id
        units = resource.get("purchase_units") or []
        if units and isinstance(units[0], dict):
            amt = units[0].get("amount") or {}
            amount_val = amt.get("value")
            currency = str(amt.get("currency_code") or "")
        email = _extract_email_from_order(resource)

    elif event_type == "PAYMENT.CAPTURE.COMPLETED":
        capture_id = str(resource.get("id") or "").strip()
        related = (resource.get("supplementary_data") or {}).get("related_ids") or {}
        order_id = str(related.get("order_id") or "").strip()
        canonical_tx_id = order_id or capture_id
        amt = resource.get("amount") or {}
        amount_val = amt.get("value")
        currency = str(amt.get("currency_code") or "")
        for field in (
            resource.get("custom_id"),
            resource.get("invoice_id"),
            resource.get("note_to_payer"),
        ):
            email = ppa.extract_email_from_text(str(field or ""))
            if email:
                break
        if not email and order_id and fetch_order_fn is not None:
            try:
                order_obj = fetch_order_fn(order_id)
                email = _extract_email_from_order(order_obj)
            except Exception as exc:
                print(f"[WARN] Order lookup failed for {order_id}: {exc}", file=sys.stderr, flush=True)

    elif event_type == "PAYMENT.SALE.COMPLETED":
        canonical_tx_id = str(resource.get("id") or "").strip()
        amt = resource.get("amount") or {}
        amount_val = amt.get("total") if amt.get("total") is not None else amt.get("value")
        currency = str(amt.get("currency") or amt.get("currency_code") or "")
        for field in (resource.get("custom"), resource.get("invoice_number")):
            email = ppa.extract_email_from_text(str(field or ""))
            if email:
                break

    if not canonical_tx_id:
        return None

    classified = ppa.classify_paypal_pro_payment(amount_val, currency)
    if not classified:
        return None

    plan, days = classified
    return {
        "event_type": event_type,
        "tx_id": canonical_tx_id,
        "order_id": order_id,
        "plan": plan,
        "days": days,
        "amount": amount_val,
        "currency": currency.upper(),
        "email": email,
    }


def _header_value(headers: Any, name: str) -> str:
    if hasattr(headers, "get"):
        val = headers.get(name)
        if val:
            return str(val).strip()
        lower = name.lower()
        for k, v in getattr(headers, "items", lambda: [])():
            if str(k).lower() == lower:
                return str(v).strip()
    return ""


def verify_paypal_webhook_signature(
    headers: Any,
    webhook_event: Dict[str, Any],
    webhook_id: str,
    api_base: str,
    client_id: str,
    client_secret: str,
) -> bool:
    if not webhook_id or not client_id or not client_secret:
        return False

    auth_algo = _header_value(headers, "PAYPAL-AUTH-ALGO")
    cert_url = _header_value(headers, "PAYPAL-CERT-URL")
    transmission_id = _header_value(headers, "PAYPAL-TRANSMISSION-ID")
    transmission_sig = _header_value(headers, "PAYPAL-TRANSMISSION-SIG")
    transmission_time = _header_value(headers, "PAYPAL-TRANSMISSION-TIME")

    if not all((auth_algo, cert_url, transmission_id, transmission_sig, transmission_time)):
        return False

    try:
        token = ppa._paypal_get_token(api_base, client_id, client_secret)
        payload = {
            "auth_algo": auth_algo,
            "cert_url": cert_url,
            "transmission_id": transmission_id,
            "transmission_sig": transmission_sig,
            "transmission_time": transmission_time,
            "webhook_id": webhook_id,
            "webhook_event": webhook_event,
        }
        req = urllib.request.Request(
            f"{api_base.rstrip('/')}/v1/notifications/verify-webhook-signature",
            data=json.dumps(payload).encode("utf-8"),
            headers={
                "Authorization": f"Bearer {token}",
                "Content-Type": "application/json",
                "User-Agent": ppa.USER_AGENT,
            },
            method="POST",
        )
        with urllib.request.urlopen(req, timeout=15.0) as resp:
            data = json.loads(resp.read().decode("utf-8"))
        return data.get("verification_status") == "SUCCESS"
    except Exception as exc:
        print(f"[WARN] PayPal signature verify error: {type(exc).__name__}: {exc}", file=sys.stderr, flush=True)
        return False


class WebhookHandler(http.server.BaseHTTPRequestHandler):
    def log_message(self, format: str, *args: Any) -> None:
        # Logging estructurado mínimo sin filtrar cabeceras ni secretos
        return

    def _send_json(self, status_code: int, body: Dict[str, Any]) -> None:
        raw = json.dumps(body).encode("utf-8")
        self.send_response(status_code)
        self.send_header("Content-Type", "application/json")
        self.send_header("Content-Length", str(len(raw)))
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        if self.path.split("?", 1)[0] in ("/health", "/camper-paypal-health"):
            self._send_json(
                200,
                {
                    "status": "ok",
                    "service": "campersites-paypal-webhook",
                    "webhook_configured": bool(os.environ.get("PAYPAL_WEBHOOK_ID", "").strip()),
                },
            )
            return
        self._send_json(404, {"error": "not_found"})

    def do_POST(self) -> None:
        route = self.path.split("?", 1)[0]
        if route != "/camper-paypal-webhook":
            self._send_json(404, {"error": "not_found"})
            return

        try:
            length = int(self.headers.get("Content-Length", "0"))
        except ValueError:
            length = 0
        if length <= 0 or length > MAX_BODY_BYTES:
            self._send_json(400, {"error": "invalid_content_length"})
            return

        raw_bytes = self.rfile.read(length)
        try:
            event = json.loads(raw_bytes.decode("utf-8"))
        except Exception:
            self._send_json(400, {"error": "invalid_json"})
            return
        if not isinstance(event, dict):
            self._send_json(400, {"error": "invalid_payload"})
            return

        api_base = os.environ.get("PAYPAL_API_BASE", "https://api-m.paypal.com").strip().rstrip("/")
        client_id = os.environ.get("PAYPAL_CLIENT_ID", "").strip()
        client_secret = os.environ.get("PAYPAL_CLIENT_SECRET", "").strip()
        webhook_id = os.environ.get("PAYPAL_WEBHOOK_ID", "").strip()

        if not verify_paypal_webhook_signature(
            self.headers, event, webhook_id, api_base, client_id, client_secret
        ):
            print(f"[DENY] Invalid signature for event={event.get('event_type')}", flush=True)
            self._send_json(401, {"error": "invalid_signature"})
            return

        def fetch_order(oid: str) -> Dict[str, Any]:
            tok = ppa._paypal_get_token(api_base, client_id, client_secret)
            return _fetch_paypal_order(api_base, tok, oid)

        info = extract_webhook_payment_info(event, fetch_order_fn=fetch_order)
        if not info:
            print(f"[IGNORE] event={event.get('event_type')} id={event.get('id')}", flush=True)
            self._send_json(200, {"status": "ok", "outcome": "ignored"})
            return

        if not info.get("email"):
            print(f"[IGNORE_NO_EMAIL] tx={info['tx_id']} plan={info['plan']}", flush=True)
            ppa.send_telegram_message(
                f"⚠️ Pago Pro recibido por webhook ({info['plan']}, {info['amount']} {info['currency']}, TX {info['tx_id']}) sin email identificable. Revisa PayPal."
            )
            self._send_json(200, {"status": "ok", "outcome": "ignored_no_email"})
            return

        try:
            supa_url, service_key = ppa._get_supabase_admin_env()
            ledger_path = os.environ.get("PAYPAL_LEDGER_PATH", ppa.DEFAULT_LEDGER_PATH)
            with _LEDGER_LOCK:
                ledger = ppa.load_ledger(ledger_path)
                outcome = ppa._process_pro_payment(
                    ledger,
                    info["tx_id"],
                    str(info["email"]),
                    info["plan"],
                    int(info["days"]),
                    supa_url,
                    service_key,
                    dry_run=False,
                    notify=True,
                )
                ppa.save_ledger(ledger_path, ledger)
            print(f"[OK] tx={info['tx_id']} outcome={outcome} plan={info['plan']}", flush=True)
            self._send_json(200, {"status": "ok", "outcome": outcome})
        except Exception as exc:
            print(f"[ERR] tx={info['tx_id']} {type(exc).__name__}: {exc}", file=sys.stderr, flush=True)
            self._send_json(500, {"error": "processing_error"})


def run_self_test() -> int:
    # 1. PAYMENT.CAPTURE.COMPLETED (4.99 EUR) con lookup de orden para email
    capture_ev = {
        "event_type": "PAYMENT.CAPTURE.COMPLETED",
        "resource": {
            "id": "CAP-123",
            "amount": {"value": "4.99", "currency_code": "EUR"},
            "supplementary_data": {"related_ids": {"order_id": "ORD-999"}},
        },
    }
    info1 = extract_webhook_payment_info(
        capture_ev,
        fetch_order_fn=lambda oid: {
            "id": oid,
            "purchase_units": [{"description": "Cuenta: Camper.Test@gmail.com"}],
            "payer": {"email_address": "otro@gmail.com"},
        },
    )
    assert info1 is not None
    assert info1["tx_id"] == "ORD-999"
    assert info1["plan"] == "pro_monthly"
    assert info1["email"] == "camper.test@gmail.com"

    # 2. CHECKOUT.ORDER.COMPLETED (29.99 EUR) comparte mismo order_id canónico
    order_ev = {
        "event_type": "CHECKOUT.ORDER.COMPLETED",
        "resource": {
            "id": "ORD-999",
            "purchase_units": [{"amount": {"value": "29.99", "currency_code": "EUR"}}],
            "payer": {"email_address": "anual@gmail.com"},
        },
    }
    info2 = extract_webhook_payment_info(order_ev)
    assert info2 is not None
    assert info2["tx_id"] == "ORD-999"
    assert info2["plan"] == "pro_annual"
    assert info2["email"] == "anual@gmail.com"

    # 3. Ignorar café (5.00 EUR) y Sentinel-IA (149.00 EUR)
    for bad_amt in ("5.00", "149.00"):
        ev = {
            "event_type": "PAYMENT.CAPTURE.COMPLETED",
            "resource": {"id": "CAP-X", "amount": {"value": bad_amt, "currency_code": "EUR"}},
        }
        assert extract_webhook_payment_info(ev) is None

    # 4. Verificación fail-closed ante cabeceras ausentes
    assert verify_paypal_webhook_signature({}, capture_ev, "WH-1", "https://api-m.paypal.com", "cid", "csec") is False

    print("SELF-TEST OK (paypal_webhook_server.py)")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="CamperSites Pro PayPal Webhook Receiver")
    parser.add_argument("--self-test", action="store_true")
    parser.add_argument("--host", default="127.0.0.1")
    parser.add_argument("--port", type=int, default=int(os.environ.get("WEBHOOK_PORT", "8789")))
    args = parser.parse_args()

    if args.self_test:
        return run_self_test()

    server = http.server.ThreadingHTTPServer((args.host, args.port), WebhookHandler)
    print(f"CamperSites Pro PayPal webhook listening on {args.host}:{args.port}", flush=True)
    server.serve_forever()
    return 0


if __name__ == "__main__":
    sys.exit(main())
