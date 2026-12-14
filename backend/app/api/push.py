"""Phone notifications: this device's subscription, what to be told about, and a test. Works from the phone through Remote."""
from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field
from sqlalchemy.orm import Session

from app.api.deps import get_cipher
from app.database import get_db
from app.security.auth import require_admin
from app.security.crypto import CredentialCipher
from app.services import webpush

router = APIRouter(prefix="/api/push", tags=["push"], dependencies=[Depends(require_admin)])


class Subscribe(BaseModel):
    subscription: dict
    label: str = Field("", max_length=60)


class Unsubscribe(BaseModel):
    endpoint: str = Field(max_length=700)


class Categories(BaseModel):
    categories: dict[str, bool]


def _view(db: Session, cipher: CredentialCipher) -> dict:
    key = webpush.vapid_key(db, cipher)
    return {"public_key": webpush.public_key_of(key), "categories": webpush.categories(db), "devices": webpush.devices(db),
            "catalog": [{"key": k, "title": t, "hint": h} for k, (t, h) in webpush.CATEGORIES.items()]}


@router.get("")
def get_push(db: Session = Depends(get_db), cipher: CredentialCipher = Depends(get_cipher)):
    return _view(db, cipher)


@router.put("/categories")
def put_categories(body: Categories, db: Session = Depends(get_db), cipher: CredentialCipher = Depends(get_cipher)):
    webpush.set_categories(db, body.categories)
    return _view(db, cipher)


@router.post("/subscribe")
def subscribe(body: Subscribe, db: Session = Depends(get_db), cipher: CredentialCipher = Depends(get_cipher)):
    try:
        did = webpush.subscribe(db, cipher, body.subscription, body.label)
    except ValueError as exc:
        raise HTTPException(422, str(exc)) from None
    return {**_view(db, cipher), "id": did}


@router.post("/unsubscribe")
def unsubscribe(body: Unsubscribe, db: Session = Depends(get_db), cipher: CredentialCipher = Depends(get_cipher)):
    """The device that holds this subscription turns notifications off (it knows its endpoint, not our id for it)."""
    webpush.unsubscribe(db, webpush.device_id(body.endpoint))
    return _view(db, cipher)


@router.delete("/devices/{device_id}")
def remove(device_id: str, db: Session = Depends(get_db), cipher: CredentialCipher = Depends(get_cipher)):
    if not webpush.unsubscribe(db, device_id):
        raise HTTPException(404, "That device is not subscribed.")
    return _view(db, cipher)


@router.post("/test")
def test(db: Session = Depends(get_db), cipher: CredentialCipher = Depends(get_cipher)):
    """Sends a notice to every device now, whatever is turned on, and says how many got it."""
    if not webpush.devices(db):
        raise HTTPException(409, "No device has turned notifications on yet.")
    return webpush.send(db, cipher, {"title": "OpenCode Harbor", "body": "Notifications work on this device.", "url": "./#settings/notifications", "tag": "test"})
