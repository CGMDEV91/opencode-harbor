"""Phone notifications: Web Push (RFC 8030, encrypted as RFC 8291, signed with VAPID as RFC 8292), written with `cryptography`
so no library is added. This computer sends each notice straight to the push service of the phone's browser (Apple, Google or
Mozilla); the website of OpenCode Harbor is not involved and keeps nothing.

Stored in app_settings under "push": the VAPID private key and each device's subscription are encrypted with the master key
(an endpoint plus its keys is all that is needed to send to a device), the choice of what to notify about is plain."""
import base64
import hashlib
import json
import logging
import os
import struct
import threading
import time
from urllib.parse import urlsplit

import httpx
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import decode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF
from sqlalchemy.orm import Session

from app.database import session_scope
from app.logging_setup import log
from app.models.settings import AppSetting
from app.security.crypto import CredentialCipher, CryptoError

logger = logging.getLogger("och.push")
KEY = "push"
SUBJECT = "https://opencodeharbor.dev"   # VAPID asks for a contact: the project's site, never the person's address
MAX_DEVICES = 10
MAX_PAYLOAD = 3000                         # a push message holds 4096 bytes once encrypted
TTL_S = 3600                               # a notice is worthless after an hour: the push service drops it
# What the person can choose to be told about, and what is on from the start.
CATEGORIES = {
    "chat": ("A chat asks you something", "A chat asks for a permission or asks you a question."),
    "autoswitch": ("Autoswitch changes account", "A free account ran out and Autoswitch moved to another."),
    "limits": ("A limit is reached", "An account hits its daily, monthly or per-minute limit."),
    "problems": ("An account has a problem", "A key is rejected or a provider fails."),
}
DEFAULT_ON = {"chat": True, "autoswitch": True, "limits": False, "problems": False}
KIND_CATEGORY = {"autoswitch_switched": "autoswitch", "quota_exhausted": "limits", "rate_limited": "limits",
                 "auth_failed": "problems", "provider_error": "problems"}


def b64e(raw: bytes) -> str:
    return base64.urlsafe_b64encode(raw).rstrip(b"=").decode()


def b64d(text: str) -> bytes:
    return base64.urlsafe_b64decode(text + "=" * (-len(text) % 4))


# --------------------------------------------------------------------------- encryption and VAPID
def encrypt(payload: bytes, p256dh: str, auth: str, *, salt: bytes | None = None, eph: ec.EllipticCurvePrivateKey | None = None) -> bytes:
    """The body of a push request: the payload encrypted for one device (aes128gcm content coding, one record)."""
    ua_public = b64d(p256dh)
    eph = eph or ec.generate_private_key(ec.SECP256R1())
    as_public = eph.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    shared = eph.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), ua_public))
    prk = HKDF(hashes.SHA256(), 32, b64d(auth), b"WebPush: info\0" + ua_public + as_public).derive(shared)
    salt = salt or os.urandom(16)
    cek = HKDF(hashes.SHA256(), 16, salt, b"Content-Encoding: aes128gcm\0").derive(prk)
    nonce = HKDF(hashes.SHA256(), 12, salt, b"Content-Encoding: nonce\0").derive(prk)
    sealed = AESGCM(cek).encrypt(nonce, payload + b"\x02", None)   # \x02: the last (here only) record
    return salt + struct.pack(">IB", 4096, len(as_public)) + as_public + sealed


def public_key_of(private: ec.EllipticCurvePrivateKey) -> str:
    return b64e(private.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint))


def vapid_header(private: ec.EllipticCurvePrivateKey, endpoint: str, now: float | None = None) -> str:
    """`Authorization` for a push service: a short-lived ES256 token naming the service's origin."""
    url = urlsplit(endpoint)
    claims = {"aud": f"{url.scheme}://{url.netloc}", "exp": int((now or time.time()) + 12 * 3600), "sub": SUBJECT}
    head = b64e(json.dumps({"typ": "JWT", "alg": "ES256"}, separators=(",", ":")).encode())
    body = b64e(json.dumps(claims, separators=(",", ":")).encode())
    r, s = decode_dss_signature(private.sign(f"{head}.{body}".encode(), ec.ECDSA(hashes.SHA256())))
    return f"vapid t={head}.{body}.{b64e(r.to_bytes(32, 'big') + s.to_bytes(32, 'big'))}, k={public_key_of(private)}"


def valid_endpoint(endpoint: str) -> bool:
    """Only https push services: a subscription cannot make this computer call an address of its own network."""
    try:
        url = urlsplit(endpoint)
    except ValueError:
        return False
    host = (url.hostname or "").lower()
    return url.scheme == "https" and bool(host) and "." in host and not host.replace(".", "").isdigit() \
        and not host.endswith((".local", ".internal", ".localhost")) and len(endpoint) <= 700


# --------------------------------------------------------------------------- stored state
def _row(db: Session) -> dict:
    row = db.get(AppSetting, KEY)
    return dict(row.value) if row is not None and isinstance(row.value, dict) else {}


def _save(db: Session, value: dict) -> None:
    row = db.get(AppSetting, KEY)
    if row is None:
        db.add(AppSetting(key=KEY, value=value))
    else:
        row.value = value
    db.commit()


def vapid_key(db: Session, cipher: CredentialCipher) -> ec.EllipticCurvePrivateKey:
    """The keys of this installation, made the first time they are needed."""
    value = _row(db)
    try:
        if value.get("vapid"):
            return serialization.load_pem_private_key(cipher.decrypt(value["vapid"]).encode(), None)   # type: ignore[return-value]
    except (CryptoError, ValueError):
        pass   # unreadable (the master key changed): new keys, and the old devices must subscribe again
    key = ec.generate_private_key(ec.SECP256R1())
    pem = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8, serialization.NoEncryption()).decode()
    _save(db, {"vapid": cipher.encrypt(pem), "devices": [], "categories": value.get("categories", {})})
    return key


def categories(db: Session) -> dict[str, bool]:
    stored = _row(db).get("categories") or {}
    return {k: bool(stored.get(k, DEFAULT_ON[k])) for k in CATEGORIES}


def set_categories(db: Session, chosen: dict) -> dict[str, bool]:
    value = _row(db)
    value["categories"] = {k: bool(chosen[k]) for k in CATEGORIES if k in chosen}
    _save(db, value)
    return categories(db)


def device_id(endpoint: str) -> str:
    return hashlib.sha256(endpoint.encode()).hexdigest()[:12]


def devices(db: Session) -> list[dict]:
    return [{"id": d["id"], "label": d.get("label", "Device"), "added": d.get("added")} for d in _row(db).get("devices", [])]


def subscribe(db: Session, cipher: CredentialCipher, sub: dict, label: str) -> str:
    """Remembers one browser's subscription (the object `pushManager.subscribe()` gives). Returns its id."""
    keys = sub.get("keys") if isinstance(sub.get("keys"), dict) else {}
    endpoint, p256dh, auth = sub.get("endpoint"), keys.get("p256dh"), keys.get("auth")
    if not all(isinstance(x, str) and x for x in (endpoint, p256dh, auth)) or not valid_endpoint(endpoint):
        raise ValueError("That is not a valid push subscription.")
    try:
        if len(b64d(p256dh)) != 65 or len(b64d(auth)) != 16:
            raise ValueError
    except Exception:
        raise ValueError("That is not a valid push subscription.") from None
    vapid_key(db, cipher)
    value = _row(db)
    did = device_id(endpoint)
    rest = [d for d in value.get("devices", []) if d["id"] != did]
    if len(rest) >= MAX_DEVICES:
        raise ValueError(f"At most {MAX_DEVICES} devices can get notifications. Remove one first.")
    blob = cipher.encrypt(json.dumps({"endpoint": endpoint, "p256dh": p256dh, "auth": auth}))
    rest.append({"id": did, "label": (label or "Device")[:60], "added": int(time.time()), "blob": blob})
    value["devices"] = rest
    _save(db, value)
    return did


def unsubscribe(db: Session, did: str) -> bool:
    value = _row(db)
    rest = [d for d in value.get("devices", []) if d["id"] != did]
    if len(rest) == len(value.get("devices", [])):
        return False
    value["devices"] = rest
    _save(db, value)
    return True


# --------------------------------------------------------------------------- sending
def send(db: Session, cipher: CredentialCipher, payload: dict, *, client: httpx.Client | None = None) -> dict:
    """Sends `payload` ({title, body, url, tag}) to every device. A device the push service no longer knows is forgotten."""
    value = _row(db)
    if not value.get("devices"):
        return {"sent": 0, "dropped": 0, "failed": 0, "problems": []}
    key = vapid_key(db, cipher)
    value = _row(db)
    body = json.dumps(payload, ensure_ascii=False).encode()[:MAX_PAYLOAD]
    done: dict = {"sent": 0, "dropped": 0, "failed": 0, "problems": []}
    gone: list[str] = []
    own = client is None
    client = client or httpx.Client(timeout=10.0)
    try:
        for d in value["devices"]:
            try:
                s = json.loads(cipher.decrypt(d["blob"]))
                res = client.post(s["endpoint"], content=encrypt(body, s["p256dh"], s["auth"]), headers={
                    "content-encoding": "aes128gcm", "content-type": "application/octet-stream", "ttl": str(TTL_S),
                    "urgency": "high", "authorization": vapid_header(key, s["endpoint"])})
            except (CryptoError, ValueError, KeyError, httpx.HTTPError) as exc:
                log(logger, logging.WARNING, "push_failed", device=d.get("id"), error=type(exc).__name__)
                done["failed"] += 1
                continue
            if not 200 <= res.status_code < 300:   # what the push service said, for the person to read (never the keys)
                host = urlsplit(s["endpoint"]).hostname
                done["problems"].append(f"{d.get('label', 'Device')}: {host} answered {res.status_code} {res.text[:120].strip()}".strip())
                log(logger, logging.WARNING, "push_refused", device=d.get("id"), status=res.status_code, host=host, detail=res.text[:200])
            if res.status_code in (404, 410):
                gone.append(d["id"])
            elif 200 <= res.status_code < 300:
                done["sent"] += 1
            else:
                done["failed"] += 1
    finally:
        if own:
            client.close()
    for did in gone:
        unsubscribe(db, did)
    done["dropped"] = len(gone)
    return done


class PushNotifier:
    """Notification service plug-in and sender for the rest of the app: turns what happened into a notice on the phones,
    if the person turned that category on. Sends in a thread, so nothing waits for a push service."""

    def __init__(self, cipher: CredentialCipher):
        self.cipher = cipher

    def notify(self, category: str, title: str, body: str, url: str = "./", tag: str | None = None) -> None:
        def run():
            try:
                with session_scope() as db:
                    if category not in CATEGORIES or not categories(db)[category] or not _row(db).get("devices"):
                        return
                    send(db, self.cipher, {"title": title[:120], "body": body[:300], "url": url, "tag": tag or category})
            except Exception as exc:   # a notice that fails must never break what caused it
                log(logger, logging.WARNING, "push_error", error=type(exc).__name__)
        threading.Thread(target=run, daemon=True).start()

    def send(self, payload: dict) -> None:   # the notification service's Notifier protocol
        category = KIND_CATEGORY.get(str(payload.get("kind")))
        if category:
            self.notify(category, str(payload.get("title") or "OpenCode Harbor"), str(payload.get("message") or ""),
                        "./#notifications", tag=f"{payload.get('kind')}:{payload.get('account_id')}")

    def chat_event(self, runner_label: str, directory: str, event: dict) -> None:
        """A chat event from a runner: a permission request, or Claude Code asking a question, needs the person."""
        if event.get("type") != "permission.asked":
            return
        props = event.get("properties") if isinstance(event.get("properties"), dict) else {}
        tool = str(props.get("permission") or "")
        folder = os.path.basename(directory.rstrip("/\\")) if directory else ""
        where = f" in {folder}" if folder else ""
        if tool == "AskUserQuestion":
            self.notify("chat", "A chat asks you a question", f"Claude Code{where} is waiting for your answer.", "./#agents", tag="chat-ask")
        else:
            self.notify("chat", "A chat needs your permission", f"{tool or 'An action'}{where} is waiting for you to allow it.", "./#agents", tag="chat-ask")
