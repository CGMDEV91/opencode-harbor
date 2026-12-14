"""Phone notifications: the push message is encrypted for the device and signed, subscriptions are kept encrypted, a device
the push service forgot is dropped, and the chat and Autoswitch events turn into notices."""
import base64
import json
import struct

import httpx
import pytest
from cryptography.hazmat.primitives import hashes, serialization
from cryptography.hazmat.primitives.asymmetric import ec
from cryptography.hazmat.primitives.asymmetric.utils import encode_dss_signature
from cryptography.hazmat.primitives.ciphers.aead import AESGCM
from cryptography.hazmat.primitives.kdf.hkdf import HKDF

from app.database import session_scope
from app.models.settings import AppSetting
from app.security.crypto import CredentialCipher
from app.services import webpush
from app.tests.conftest import ADMIN, MASTER_KEY


def device():
    """A browser's side: its key pair, its auth secret and the subscription it would send."""
    priv = ec.generate_private_key(ec.SECP256R1())
    pub = priv.public_key().public_bytes(serialization.Encoding.X962, serialization.PublicFormat.UncompressedPoint)
    auth = b"0123456789abcdef"
    sub = {"endpoint": "https://push.example.com/send/abc", "keys": {"p256dh": webpush.b64e(pub), "auth": webpush.b64e(auth)}}
    return priv, pub, auth, sub


def decrypt(body: bytes, priv, pub: bytes, auth: bytes) -> bytes:
    """What a browser does with a push body (RFC 8291)."""
    salt, rs, idlen = body[:16], struct.unpack(">I", body[16:20])[0], body[20]
    as_pub, sealed = body[21:21 + idlen], body[21 + idlen:]
    assert rs == 4096 and idlen == 65
    shared = priv.exchange(ec.ECDH(), ec.EllipticCurvePublicKey.from_encoded_point(ec.SECP256R1(), as_pub))
    prk = HKDF(hashes.SHA256(), 32, auth, b"WebPush: info\0" + pub + as_pub).derive(shared)
    cek = HKDF(hashes.SHA256(), 16, salt, b"Content-Encoding: aes128gcm\0").derive(prk)
    nonce = HKDF(hashes.SHA256(), 12, salt, b"Content-Encoding: nonce\0").derive(prk)
    plain = AESGCM(cek).decrypt(nonce, sealed, None)
    assert plain.endswith(b"\x02")
    return plain[:-1]


def test_a_message_is_readable_only_by_its_device():
    priv, pub, auth, sub = device()
    body = webpush.encrypt(b'{"title":"Hi"}', sub["keys"]["p256dh"], sub["keys"]["auth"])
    assert decrypt(body, priv, pub, auth) == b'{"title":"Hi"}'
    other, other_pub, _, _ = device()
    with pytest.raises(Exception):
        decrypt(body, other, other_pub, auth)


def test_vapid_token_names_the_push_service_and_verifies():
    key = ec.generate_private_key(ec.SECP256R1())
    header = webpush.vapid_header(key, "https://web.push.apple.com/abc/def", now=1_000)
    token, k = header.removeprefix("vapid t=").split(", k=")
    head, claims, sig = token.split(".")
    assert json.loads(webpush.b64d(claims)) == {"aud": "https://web.push.apple.com", "exp": 1_000 + 12 * 3600, "sub": webpush.SUBJECT}
    assert k == webpush.public_key_of(key)
    raw = webpush.b64d(sig)
    key.public_key().verify(encode_dss_signature(int.from_bytes(raw[:32], "big"), int.from_bytes(raw[32:], "big")),
                            f"{head}.{claims}".encode(), ec.ECDSA(hashes.SHA256()))


@pytest.mark.parametrize("endpoint,ok", [
    ("https://web.push.apple.com/x", True), ("https://fcm.googleapis.com/fcm/send/x", True),
    ("http://push.example.com/x", False), ("https://127.0.0.1/x", False), ("https://localhost/x", False),
    ("https://intranet/x", False), ("https://nas.local/x", False), ("file:///etc/passwd", False),
])
def test_only_public_https_push_services_are_accepted(endpoint, ok):
    assert webpush.valid_endpoint(endpoint) is ok


def test_subscriptions_are_stored_encrypted_and_checked(client):
    cipher = CredentialCipher(MASTER_KEY)
    _, _, _, sub = device()
    with session_scope() as db:
        did = webpush.subscribe(db, cipher, sub, "iPhone")
        assert webpush.devices(db)[0]["id"] == did
        raw = json.dumps(db.get(AppSetting, webpush.KEY).value)
        assert sub["endpoint"] not in raw and "BEGIN" not in raw   # neither the endpoint nor the private key in the clear
        with pytest.raises(ValueError):
            webpush.subscribe(db, cipher, {"endpoint": "http://x.example/y", "keys": sub["keys"]}, "bad")
        with pytest.raises(ValueError):
            webpush.subscribe(db, cipher, {"endpoint": sub["endpoint"], "keys": {"p256dh": "AAAA", "auth": "AAAA"}}, "bad")
        assert webpush.subscribe(db, cipher, sub, "iPhone again") == did and len(webpush.devices(db)) == 1   # the same device once


def test_send_reaches_the_device_and_forgets_one_that_is_gone(client):
    cipher = CredentialCipher(MASTER_KEY)
    priv, pub, auth, sub = device()
    gone = {"endpoint": "https://push.example.com/send/gone", "keys": sub["keys"]}
    seen = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(410 if request.url.path.endswith("gone") else 201)
    with session_scope() as db:
        webpush.subscribe(db, cipher, sub, "iPhone")
        webpush.subscribe(db, cipher, gone, "old")
        done = webpush.send(db, cipher, {"title": "T", "body": "B"}, client=httpx.Client(transport=httpx.MockTransport(handler)))
        assert done["sent"] == 1 and done["dropped"] == 1 and done["failed"] == 0
        assert done["problems"] == ["old: push.example.com answered 410"]   # the person is told what the service said
        assert [d["label"] for d in webpush.devices(db)] == ["iPhone"]
    ok = next(r for r in seen if r.url.path.endswith("abc"))
    assert ok.headers["content-encoding"] == "aes128gcm" and ok.headers["authorization"].startswith("vapid t=")
    assert json.loads(decrypt(ok.content, priv, pub, auth)) == {"title": "T", "body": "B"}


def test_the_api_subscribes_chooses_what_to_notify_and_tests(client, monkeypatch):
    assert client.get("/api/push").status_code == 401
    first = client.get("/api/push", headers=ADMIN).json()
    assert len(webpush.b64d(first["public_key"])) == 65 and first["devices"] == []
    assert first["categories"] == {"chat": True, "autoswitch": True, "limits": False, "problems": False}
    assert client.post("/api/push/test", headers=ADMIN).status_code == 409   # nobody subscribed
    _, _, _, sub = device()
    r = client.post("/api/push/subscribe", headers=ADMIN, json={"subscription": sub, "label": "iPhone"})
    assert r.status_code == 200 and r.json()["devices"][0]["label"] == "iPhone"
    assert client.get("/api/push", headers=ADMIN).json()["public_key"] == first["public_key"]   # the keys are kept
    assert client.post("/api/push/subscribe", headers=ADMIN, json={"subscription": {"endpoint": "http://x"}}).status_code == 422
    assert client.put("/api/push/categories", headers=ADMIN, json={"categories": {"limits": True, "nope": True}}).json()["categories"]["limits"] is True
    sent = []
    monkeypatch.setattr(webpush, "send", lambda db, cipher, payload, **kw: sent.append(payload) or {"sent": 1, "dropped": 0, "failed": 0})
    assert client.post("/api/push/test", headers=ADMIN).json()["sent"] == 1 and sent[0]["tag"] == "test"
    did = r.json()["id"]
    assert client.post("/api/push/unsubscribe", headers=ADMIN, json={"endpoint": sub["endpoint"]}).json()["devices"] == []
    client.post("/api/push/subscribe", headers=ADMIN, json={"subscription": sub, "label": "iPhone"})
    assert client.delete(f"/api/push/devices/{did}", headers=ADMIN).json()["devices"] == []
    assert client.delete(f"/api/push/devices/{did}", headers=ADMIN).status_code == 404


class Spy(webpush.PushNotifier):
    def __init__(self):
        self.told = []

    def notify(self, category, title, body, url="./", tag=None):
        self.told.append((category, title, body, url))


def test_a_chat_that_asks_and_a_limit_become_notices():
    spy = Spy()
    spy.chat_event("r1", "/home/me/shop", {"type": "message.updated"})
    assert spy.told == []
    spy.chat_event("r1", "/home/me/shop", {"type": "permission.asked", "properties": {"permission": "bash"}})
    spy.chat_event("r1", "/home/me/shop", {"type": "permission.asked", "properties": {"permission": "AskUserQuestion"}})
    assert spy.told[0][:3] == ("chat", "A chat needs your permission", "bash in shop is waiting for you to allow it.")
    assert spy.told[1][1] == "A chat asks you a question" and spy.told[1][3] == "./#agents"
    spy.send({"kind": "quota_exhausted", "title": "Daily limit", "message": "Work reached it", "account_id": 3})
    spy.send({"kind": "account_created", "title": "x", "message": "y"})
    assert spy.told[2][0] == "limits" and len(spy.told) == 3
