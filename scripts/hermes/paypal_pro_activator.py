#!/usr/bin/env python3
"""
paypal_pro_activator.py — Gestión automática de licencias Pro (Hermes VPS)
Solo stdlib Python 3 (sin dependencias externas).

Modos:
  --sync-paypal                           : Sincroniza pagos PayPal (4.99 EUR / 29.99 EUR) -> Supabase Auth app_metadata
  --process-tx                            : Procesa una única transacción PayPal de forma idempotente (para MCP)
  --retry-pending                         : Reintenta pagos guardados como pending_user en el ledger
  --activate-email EMAIL --plan PLAN      : Activa o renueva un usuario manualmente (pro_monthly | pro_annual | lifetime)
  --check-email EMAIL                     : Consulta el estado Pro actual de un usuario
  --revoke-email EMAIL                    : Revoca el acceso Pro y vuelve a plan free
  --list-pro                              : Lista usuarios con plan Pro activo
  --self-test                             : Pruebas unitarias locales sin red
"""

from __future__ import annotations

import argparse
import base64
import datetime as dt
import json
import os
import re
import sys
import tempfile
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Dict, List, Optional, Tuple

USER_AGENT = "CamperSitesPro-PayPalSync/1.0 (https://camper.nexusaiholding.com; campersites-pro@nexusaiholding.com)"
DEFAULT_LEDGER_PATH = os.path.expanduser("~/.hermes/profiles/OptimizadorCamper/cron/paypal_ledger.json")
EMAIL_RE = re.compile(r"[A-Za-z0-9._%+\-]+@[A-Za-z0-9.\-]+\.[A-Za-z]{2,}")
PRO_PLANS = ("pro", "premium", "pro_monthly", "pro_annual", "lifetime", "lifetime_vip")
IGNORED_NOTE_EMAILS = ("campersites-pro@nexusaiholding.com", "contacto@nexusaiholding.com")


def extract_email_from_text(text: str) -> Optional[str]:
    if not text:
        return None
    for match in EMAIL_RE.findall(text):
        candidate = match.strip().strip(".,;:!?()[]<>\"'").lower()
        if candidate not in IGNORED_NOTE_EMAILS:
            return candidate
    return None


def classify_paypal_pro_payment(amount_val: Any, currency: str) -> Optional[Tuple[str, int]]:
    """
    Solo activa pagos exactos de Plan Pro (al céntimo):
      - 4.99 EUR  -> ('pro_monthly', 31)
      - 29.99 EUR -> ('pro_annual', 366)
    Ignora expresamente cafés (5.00 EUR), Sentinel-IA (149.00 EUR) u otras divisas.
    """
    if (currency or "").strip().upper() != "EUR":
        return None
    try:
        amount = round(float(str(amount_val).strip().replace(",", ".")), 2)
    except (TypeError, ValueError):
        return None

    if amount == 4.99:
        return ("pro_monthly", 31)
    if amount == 29.99:
        return ("pro_annual", 366)
    return None


def _parse_iso_utc(value: Optional[str]) -> Optional[dt.datetime]:
    if not value or not isinstance(value, str):
        return None
    cleaned = value.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    try:
        parsed = dt.datetime.fromisoformat(cleaned)
    except ValueError:
        return None
    if parsed.tzinfo is None:
        parsed = parsed.replace(tzinfo=dt.timezone.utc)
    return parsed.astimezone(dt.timezone.utc)


def _format_iso_utc(value: dt.datetime) -> str:
    return value.astimezone(dt.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")


def compute_new_expiry(
    existing_expiry_iso: Optional[str],
    duration_days: int,
    now_utc: Optional[dt.datetime] = None,
) -> str:
    base = (now_utc or dt.datetime.now(dt.timezone.utc)).astimezone(dt.timezone.utc)
    current_expiry = _parse_iso_utc(existing_expiry_iso)
    if current_expiry and current_expiry > base:
        base = current_expiry
    return _format_iso_utc(base + dt.timedelta(days=duration_days))


def is_active_pro_metadata(app_meta: Dict[str, Any], now_utc: Optional[dt.datetime] = None) -> bool:
    plan = str(app_meta.get("plan") or "").strip().lower()
    if plan not in PRO_PLANS:
        return False
    expires_raw = app_meta.get("plan_expires_at")
    if not expires_raw:
        return True
    parsed = _parse_iso_utc(str(expires_raw))
    if not parsed:
        return False
    return parsed > (now_utc or dt.datetime.now(dt.timezone.utc))


def load_ledger(path: str) -> Dict[str, Any]:
    if not os.path.exists(path):
        return {"processed": {}, "pending_user": {}}
    try:
        with open(path, "r", encoding="utf-8") as fh:
            data = json.load(fh)
        if not isinstance(data, dict):
            return {"processed": {}, "pending_user": {}}
        data.setdefault("processed", {})
        data.setdefault("pending_user", {})
        return data
    except Exception:
        return {"processed": {}, "pending_user": {}}


def save_ledger(path: str, ledger: Dict[str, Any]) -> None:
    parent = os.path.dirname(os.path.abspath(path))
    os.makedirs(parent, exist_ok=True)
    fd, tmp_path = tempfile.mkstemp(prefix=".paypal_ledger_", dir=parent)
    try:
        with os.fdopen(fd, "w", encoding="utf-8") as fh:
            json.dump(ledger, fh, indent=2, sort_keys=True)
            fh.write("\n")
        os.chmod(tmp_path, 0o600)
        os.replace(tmp_path, path)
    finally:
        if os.path.exists(tmp_path):
            os.unlink(tmp_path)


def send_telegram_message(text: str) -> bool:
    token = os.environ.get("TELEGRAM_BOT_TOKEN", "").strip()
    chat_id = os.environ.get("TELEGRAM_CHAT_ID", "").strip()
    if not token or not chat_id:
        return False
    url = f"https://api.telegram.org/bot{token}/sendMessage"
    payload = json.dumps({"chat_id": chat_id, "text": text[:3900]}).encode("utf-8")
    req = urllib.request.Request(
        url,
        data=payload,
        headers={"Content-Type": "application/json", "User-Agent": USER_AGENT},
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=10.0) as resp:
            return 200 <= getattr(resp, "status", 200) < 300
    except Exception as exc:
        print(f"[WARN] Telegram notify failed: {exc}", file=sys.stderr)
        return False


def _supabase_request(
    supa_url: str,
    service_key: str,
    path: str,
    method: str = "GET",
    payload: Optional[Dict[str, Any]] = None,
) -> Any:
    url = f"{supa_url.rstrip('/')}{path}"
    headers = {
        "apikey": service_key,
        "Authorization": f"Bearer {service_key}",
        "Accept": "application/json",
        "User-Agent": USER_AGENT,
    }
    data: Optional[bytes] = None
    if payload is not None:
        data = json.dumps(payload).encode("utf-8")
        headers["Content-Type"] = "application/json"
    req = urllib.request.Request(url, data=data, headers=headers, method=method)
    with urllib.request.urlopen(req, timeout=15.0) as resp:
        raw = resp.read().decode("utf-8")
        return json.loads(raw) if raw else {}


def _get_supabase_admin_env() -> Tuple[str, str]:
    supa_url = os.environ.get("SUPABASE_URL", "").strip().rstrip("/")
    service_key = os.environ.get("SUPABASE_SERVICE_ROLE_KEY", "").strip()
    if not supa_url or not service_key:
        raise RuntimeError("Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY en el entorno.")
    return supa_url, service_key


def _iter_all_users(supa_url: str, service_key: str) -> List[Dict[str, Any]]:
    users: List[Dict[str, Any]] = []
    page = 1
    per_page = 100
    while page <= 50:
        resp = _supabase_request(
            supa_url,
            service_key,
            f"/auth/v1/admin/users?page={page}&per_page={per_page}",
        )
        batch = resp.get("users", []) if isinstance(resp, dict) else []
        if not batch:
            break
        users.extend(batch)
        if len(batch) < per_page:
            break
        page += 1
    return users


def find_user_by_email(supa_url: str, service_key: str, email: str) -> Optional[Dict[str, Any]]:
    target = email.strip().lower()
    for user in _iter_all_users(supa_url, service_key):
        if str(user.get("email") or "").strip().lower() == target:
            return user
    return None


def list_pro_users(supa_url: str, service_key: str) -> List[Dict[str, Any]]:
    now_utc = dt.datetime.now(dt.timezone.utc)
    result: List[Dict[str, Any]] = []
    for user in _iter_all_users(supa_url, service_key):
        app_meta = user.get("app_metadata") or {}
        if isinstance(app_meta, dict) and is_active_pro_metadata(app_meta, now_utc):
            result.append(user)
    return result


def update_user_plan(
    supa_url: str,
    service_key: str,
    user: Dict[str, Any],
    plan: str,
    expires_at: Optional[str],
    tx_id: Optional[str] = None,
) -> Dict[str, Any]:
    existing_meta = dict(user.get("app_metadata") or {})
    existing_meta["plan"] = plan
    if expires_at:
        existing_meta["plan_expires_at"] = expires_at
    else:
        existing_meta.pop("plan_expires_at", None)
    existing_meta["plan_updated_at"] = _format_iso_utc(dt.datetime.now(dt.timezone.utc))
    if tx_id:
        existing_meta["paypal_last_tx_id"] = tx_id
    return _supabase_request(
        supa_url,
        service_key,
        f"/auth/v1/admin/users/{urllib.parse.quote(str(user['id']), safe='')}",
        method="PUT",
        payload={"app_metadata": existing_meta},
    )


def revoke_user_plan(supa_url: str, service_key: str, user: Dict[str, Any]) -> Dict[str, Any]:
    existing_meta = dict(user.get("app_metadata") or {})
    existing_meta["plan"] = "free"
    existing_meta.pop("plan_expires_at", None)
    existing_meta["plan_updated_at"] = _format_iso_utc(dt.datetime.now(dt.timezone.utc))
    return _supabase_request(
        supa_url,
        service_key,
        f"/auth/v1/admin/users/{urllib.parse.quote(str(user['id']), safe='')}",
        method="PUT",
        payload={"app_metadata": existing_meta},
    )


def _paypal_get_token(api_base: str, client_id: str, client_secret: str) -> str:
    creds = base64.b64encode(f"{client_id}:{client_secret}".encode("utf-8")).decode("ascii")
    req = urllib.request.Request(
        f"{api_base.rstrip('/')}/v1/oauth2/token",
        data=b"grant_type=client_credentials",
        headers={
            "Authorization": f"Basic {creds}",
            "Content-Type": "application/x-www-form-urlencoded",
            "User-Agent": USER_AGENT,
        },
        method="POST",
    )
    with urllib.request.urlopen(req, timeout=15.0) as resp:
        data = json.loads(resp.read().decode("utf-8"))
    token = data.get("access_token")
    if not token:
        raise RuntimeError("PayPal OAuth no devolvió access_token.")
    return str(token)


def _extract_email_from_tx(detail: Dict[str, Any]) -> Optional[str]:
    tx_info = detail.get("transaction_info") or {}
    cart_info = detail.get("cart_info") or {}
    payer_info = detail.get("payer_info") or {}

    candidate_fields: List[str] = [
        str(tx_info.get("transaction_note") or ""),
        str(tx_info.get("custom_field") or ""),
        str(tx_info.get("invoice_id") or ""),
        str(tx_info.get("transaction_subject") or ""),
        json.dumps(cart_info) if cart_info else "",
    ]
    for field in candidate_fields:
        email = extract_email_from_text(field)
        if email:
            return email

    payer_email = str(payer_info.get("email_address") or "").strip().lower()
    if payer_email and EMAIL_RE.fullmatch(payer_email):
        return payer_email
    return None


def _process_pro_payment(
    ledger: Dict[str, Any],
    tx_id: str,
    email: str,
    plan: str,
    duration_days: int,
    supa_url: str,
    service_key: str,
    dry_run: bool,
    notify: bool,
) -> str:
    if tx_id in ledger["processed"]:
        return "skipped"

    user = find_user_by_email(supa_url, service_key, email)
    if not user:
        pending_entry = ledger["pending_user"].get(tx_id, {})
        already_notified = bool(pending_entry.get("notified"))
        ledger["pending_user"][tx_id] = {
            "email": email,
            "plan": plan,
            "days": duration_days,
            "notified": already_notified or (notify and not dry_run),
            "last_seen": _format_iso_utc(dt.datetime.now(dt.timezone.utc)),
        }
        if notify and not dry_run and not already_notified:
            send_telegram_message(
                f"⏳ PayPal Pro recibido ({plan}, TX {tx_id}), pero no existe usuario en Supabase para: {email}.\n"
                f"Reintentaré automáticamente cada 5 min hasta que se registre."
            )
        return "pending_user"

    existing_meta = user.get("app_metadata") or {}
    new_expiry = compute_new_expiry(existing_meta.get("plan_expires_at"), duration_days)
    if not dry_run:
        update_user_plan(supa_url, service_key, user, plan, new_expiry, tx_id=tx_id)
        ledger["processed"][tx_id] = {
            "email": email,
            "plan": plan,
            "expires_at": new_expiry,
            "activated_at": _format_iso_utc(dt.datetime.now(dt.timezone.utc)),
        }
        ledger["pending_user"].pop(tx_id, None)
        if notify:
            send_telegram_message(
                f"✅ Plan Pro activado automáticamente\n"
                f"• Usuario: {email}\n"
                f"• Plan: {plan}\n"
                f"• Válido hasta: {new_expiry}\n"
                f"• PayPal TX: {tx_id}"
            )
    return "activated"


def sync_paypal_transactions(
    ledger_path: str,
    lookback_hours: int = 48,
    dry_run: bool = False,
    notify: bool = True,
) -> int:
    client_id = os.environ.get("PAYPAL_CLIENT_ID", "").strip()
    client_secret = os.environ.get("PAYPAL_CLIENT_SECRET", "").strip()
    api_base = os.environ.get("PAYPAL_API_BASE", "https://api-m.paypal.com").strip().rstrip("/")
    if not client_id or not client_secret:
        print("⏭️ PayPal auto-sync en espera: faltan PAYPAL_CLIENT_ID / PAYPAL_CLIENT_SECRET en .env")
        return 0

    supa_url, service_key = _get_supabase_admin_env()
    ledger = load_ledger(ledger_path)

    now_utc = dt.datetime.now(dt.timezone.utc)
    start_utc = now_utc - dt.timedelta(hours=max(1, min(lookback_hours, 24 * 30)))
    query = urllib.parse.urlencode(
        {
            "start_date": _format_iso_utc(start_utc),
            "end_date": _format_iso_utc(now_utc),
            "transaction_status": "S",
            "fields": "transaction_info,payer_info,cart_info",
            "page_size": 100,
        }
    )

    token = _paypal_get_token(api_base, client_id, client_secret)
    req = urllib.request.Request(
        f"{api_base}/v1/reporting/transactions?{query}",
        headers={
            "Authorization": f"Bearer {token}",
            "Accept": "application/json",
            "User-Agent": USER_AGENT,
        },
        method="GET",
    )
    with urllib.request.urlopen(req, timeout=20.0) as resp:
        data = json.loads(resp.read().decode("utf-8"))

    tx_list = data.get("transaction_details") or []
    counts = {"activated": 0, "pending_user": 0, "skipped": 0, "ignored": 0}

    for detail in tx_list:
        tx_info = detail.get("transaction_info") or {}
        tx_id = str(tx_info.get("transaction_id") or "").strip()
        if not tx_id:
            continue
        amount_obj = tx_info.get("transaction_amount") or {}
        classified = classify_paypal_pro_payment(amount_obj.get("value"), str(amount_obj.get("currency_code") or ""))
        if not classified:
            counts["ignored"] += 1
            continue
        plan, days = classified
        email = _extract_email_from_tx(detail)
        if not email:
            counts["ignored"] += 1
            continue
        outcome = _process_pro_payment(
            ledger, tx_id, email, plan, days, supa_url, service_key, dry_run=dry_run, notify=notify
        )
        counts[outcome] += 1

    # Reintentar pendientes aunque hayan salido de la ventana de lookback
    for tx_id, entry in list(ledger["pending_user"].items()):
        if tx_id in ledger["processed"]:
            ledger["pending_user"].pop(tx_id, None)
            continue
        outcome = _process_pro_payment(
            ledger,
            tx_id,
            str(entry.get("email") or ""),
            str(entry.get("plan") or "pro_monthly"),
            int(entry.get("days") or 31),
            supa_url,
            service_key,
            dry_run=dry_run,
            notify=notify,
        )
        if outcome == "activated":
            counts["activated"] += 1

    if not dry_run:
        save_ledger(ledger_path, ledger)

    print(
        f"PayPal sync OK: activated={counts['activated']} "
        f"pending_user={counts['pending_user']} skipped={counts['skipped']} ignored={counts['ignored']}"
    )
    return 0


def run_self_test() -> int:
    # 1. Clasificación estricta de importes PayPal
    assert classify_paypal_pro_payment("4.99", "EUR") == ("pro_monthly", 31)
    assert classify_paypal_pro_payment(29.99, "EUR") == ("pro_annual", 366)
    assert classify_paypal_pro_payment("5.00", "EUR") is None, "Café 5 EUR NO debe activar Pro"
    assert classify_paypal_pro_payment("149.00", "EUR") is None, "Sentinel-IA 149 EUR NO debe activar Pro"
    assert classify_paypal_pro_payment("4.99", "USD") is None, "Divisa USD NO debe activar Pro"

    # 2. Extracción de email desde nota de PayPal
    assert extract_email_from_text("Mi correo es Viajero.Pro+1@gmail.com gracias!") == "viajero.pro+1@gmail.com"
    assert extract_email_from_text("Soporte: campersites-pro@nexusaiholding.com") is None
    assert extract_email_from_text("sin email") is None

    # 3. Acumulación de caducidad en renovaciones
    fixed_now = dt.datetime(2026, 12, 28, 12, 0, 0, tzinfo=dt.timezone.utc)
    assert compute_new_expiry(None, 31, fixed_now) == "2027-01-28T12:00:00Z"
    assert compute_new_expiry("2026-12-01T00:00:00Z", 31, fixed_now) == "2027-01-28T12:00:00Z"
    assert compute_new_expiry("2027-01-10T12:00:00Z", 31, fixed_now) == "2027-02-10T12:00:00Z"

    # 4. Estado activo
    assert is_active_pro_metadata({"plan": "pro_annual", "plan_expires_at": "2027-12-28T00:00:00Z"}, fixed_now) is True
    assert is_active_pro_metadata({"plan": "pro_monthly", "plan_expires_at": "2026-12-01T00:00:00Z"}, fixed_now) is False
    assert is_active_pro_metadata({"plan": "free"}, fixed_now) is False

    # 5. Persistencia atómica e idempotencia del ledger
    with tempfile.TemporaryDirectory() as tmpdir:
        path = os.path.join(tmpdir, "ledger.json")
        ledger = load_ledger(path)
        ledger["processed"]["TX123"] = {"email": "a@b.com", "plan": "pro_monthly"}
        save_ledger(path, ledger)
        reloaded = load_ledger(path)
        assert "TX123" in reloaded["processed"]
        # Verificar idempotencia sin red: TX123 ya procesada devuelve 'skipped'
        assert _process_pro_payment(reloaded, "TX123", "a@b.com", "pro_monthly", 31, "http://invalid", "k", False, False) == "skipped"

    print("SELF-TEST OK (paypal_pro_activator.py)")
    return 0


def main() -> int:
    parser = argparse.ArgumentParser(description="Activador automático Pro (PayPal -> Supabase Auth Admin)")
    group = parser.add_mutually_exclusive_group(required=True)
    group.add_argument("--self-test", action="store_true", help="Ejecutar pruebas unitarias locales")
    group.add_argument("--sync-paypal", action="store_true", help="Sincronizar transacciones PayPal y activar Pro")
    group.add_argument("--process-tx", action="store_true", help="Procesar una transacción PayPal de forma idempotente")
    group.add_argument("--retry-pending", action="store_true", help="Reintentar transacciones pendientes de registro")
    group.add_argument("--activate-email", help="Activar o renovar Pro para un email exacto")
    group.add_argument("--check-email", help="Consultar estado Pro de un email")
    group.add_argument("--revoke-email", help="Revocar acceso Pro y volver a plan free")
    group.add_argument("--list-pro", action="store_true", help="Listar usuarios con plan Pro activo")

    parser.add_argument("--plan", choices=("pro_monthly", "pro_annual", "lifetime"), default="pro_monthly")
    parser.add_argument("--tx-id", default="", help="ID de transacción PayPal opcional para trazabilidad")
    parser.add_argument("--email", default="", help="Email del comprador (para --process-tx)")
    parser.add_argument("--amount", default="", help="Importe de la transacción (para --process-tx)")
    parser.add_argument("--currency", default="EUR", help="Divisa de la transacción (por defecto EUR)")
    parser.add_argument("--ledger", default=DEFAULT_LEDGER_PATH)
    parser.add_argument("--lookback-hours", type=int, default=48)
    parser.add_argument("--dry-run", action="store_true")
    parser.add_argument("--no-notify", action="store_true")
    args = parser.parse_args()

    if args.self_test:
        return run_self_test()

    if args.sync_paypal:
        return sync_paypal_transactions(
            ledger_path=args.ledger,
            lookback_hours=args.lookback_hours,
            dry_run=args.dry_run,
            notify=not args.no_notify,
        )

    supa_url, service_key = _get_supabase_admin_env()

    if args.process_tx:
        tx_id = args.tx_id.strip()
        if not tx_id or not args.email.strip() or not str(args.amount).strip():
            print("ERROR: --process-tx requiere --tx-id, --email y --amount", file=sys.stderr)
            return 2
        classified = classify_paypal_pro_payment(args.amount, args.currency)
        if not classified:
            print(f"IGNORED: {tx_id} ({args.amount} {args.currency})")
            return 0
        email = extract_email_from_text(args.email)
        if not email:
            print(f"IGNORED_NO_EMAIL: {tx_id}")
            return 0
        plan, days = classified
        ledger = load_ledger(args.ledger)
        outcome = _process_pro_payment(
            ledger,
            tx_id,
            email,
            plan,
            days,
            supa_url,
            service_key,
            dry_run=args.dry_run,
            notify=not args.no_notify,
        )
        if not args.dry_run:
            save_ledger(args.ledger, ledger)
        print(f"TX {tx_id}: {outcome} ({email}, {plan})")
        return 0

    if args.retry_pending:
        ledger = load_ledger(args.ledger)
        activated = 0
        still_pending = 0
        for tx_id, entry in list(ledger["pending_user"].items()):
            if tx_id in ledger["processed"]:
                ledger["pending_user"].pop(tx_id, None)
                continue
            outcome = _process_pro_payment(
                ledger,
                tx_id,
                str(entry.get("email") or ""),
                str(entry.get("plan") or "pro_monthly"),
                int(entry.get("days") or 31),
                supa_url,
                service_key,
                dry_run=args.dry_run,
                notify=not args.no_notify,
            )
            if outcome == "activated":
                activated += 1
            elif outcome == "pending_user":
                still_pending += 1
        if not args.dry_run:
            save_ledger(args.ledger, ledger)
        print(f"Retry pending OK: activated={activated} still_pending={still_pending}")
        return 0

    if args.list_pro:
        pros = list_pro_users(supa_url, service_key)
        print(f"Usuarios Pro activos: {len(pros)}")
        for u in pros:
            meta = u.get("app_metadata") or {}
            print(f"- {u.get('email')} | plan={meta.get('plan')} | expires={meta.get('plan_expires_at', 'lifetime')}")
        return 0

    if args.check_email:
        user = find_user_by_email(supa_url, service_key, args.check_email)
        if not user:
            print(f"NO ENCONTRADO: {args.check_email}")
            return 1
        meta = user.get("app_metadata") or {}
        active = is_active_pro_metadata(meta)
        print(
            f"email={user.get('email')} | active_pro={active} | "
            f"plan={meta.get('plan', 'free')} | expires={meta.get('plan_expires_at', '-')}"
        )
        return 0

    if args.activate_email:
        user = find_user_by_email(supa_url, service_key, args.activate_email)
        if not user:
            print(f"NO ENCONTRADO: {args.activate_email} (el usuario debe registrarse primero en la app)")
            return 1
        existing_meta = user.get("app_metadata") or {}
        expires_at: Optional[str] = None
        if args.plan == "pro_monthly":
            expires_at = compute_new_expiry(existing_meta.get("plan_expires_at"), 31)
        elif args.plan == "pro_annual":
            expires_at = compute_new_expiry(existing_meta.get("plan_expires_at"), 366)
        if not args.dry_run:
            update_user_plan(supa_url, service_key, user, args.plan, expires_at, tx_id=args.tx_id or None)
            if not args.no_notify:
                send_telegram_message(
                    f"✅ Plan Pro activado ({args.plan})\n• Usuario: {user.get('email')}\n• Válido hasta: {expires_at or 'vitalicio'}"
                )
        print(f"ACTIVADO: {user.get('email')} | plan={args.plan} | expires={expires_at or 'lifetime'}")
        return 0

    if args.revoke_email:
        user = find_user_by_email(supa_url, service_key, args.revoke_email)
        if not user:
            print(f"NO ENCONTRADO: {args.revoke_email}")
            return 1
        if not args.dry_run:
            revoke_user_plan(supa_url, service_key, user)
            if not args.no_notify:
                send_telegram_message(f"ℹ️ Plan Pro revocado: {user.get('email')} (ahora en plan free)")
        print(f"REVOCADO: {user.get('email')} | plan=free")
        return 0

    return 0


if __name__ == "__main__":
    sys.exit(main())
