"""Client for the studio's marketing API. Needs Python 3.9 or newer and nothing else.

Use it on a server only: whoever has the key can use your workspace.
"""

from __future__ import annotations

import hashlib
import hmac
import json
import time
import urllib.error
import urllib.parse
import urllib.request
from typing import Any, Iterator, Optional

__all__ = ["Marketing", "MarketingError", "verify_webhook"]


class MarketingError(Exception):
    """What the API answered when it said no. ``details`` lists the fields that were not right."""

    def __init__(self, status: int, body: Any):
        body = body if isinstance(body, dict) else {}
        super().__init__(body.get("error") or f"The API answered {status}")
        self.status = status
        self.details = body.get("details") or []


class _NoRedirects(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, *args, **kwargs):  # the key must never travel to another address
        return None


class Marketing:
    def __init__(self, url: str, key: str, *, retries: int = 2, timeout: float = 30.0):
        if not url.startswith(("https://", "http://")) or not key:
            raise ValueError("Marketing needs the address of your site and an API key.")
        self._base = url.rstrip("/") + "/api/v1/"
        self._key = key
        self._retries = retries
        self._timeout = timeout
        self._open = urllib.request.build_opener(_NoRedirects).open

    def __repr__(self) -> str:
        return f"Marketing({self._base!r})"

    # Account and reports
    def me(self) -> dict:
        return self.request("GET", "me")

    def overview(self, **query: Any) -> dict:
        """Totals and a line per day. Choose the period with ``from_`` and ``to``."""
        if "from_" in query:
            query["from"] = query.pop("from_")
        return self.request("GET", "reports/overview", query=query)

    # Contacts
    def contacts(self, **query: Any) -> dict:
        return self.request("GET", "contacts", query=query)

    def all_contacts(self, **query: Any) -> Iterator[dict]:
        """Every contact, fetched page by page."""
        page = 1
        while True:
            answer = self.contacts(**{"limit": 100, **query, "page": page})
            yield from answer["data"]
            if not answer.get("has_more"):
                return
            page += 1

    def contact(self, contact_id: str) -> dict:
        return self.request("GET", f"contacts/{_part(contact_id)}")

    def save_contact(self, **contact: Any) -> dict:
        """Adds or updates a contact. Pass ``consent=True`` only when the person agreed to get marketing."""
        return self.request("POST", "contacts", body=contact)

    def update_contact(self, contact_id: str, **changes: Any) -> dict:
        return self.request("PATCH", f"contacts/{_part(contact_id)}", body=changes)

    def erase_contact(self, contact_id: str) -> dict:
        return self.request("DELETE", f"contacts/{_part(contact_id)}")

    def lists(self, **query: Any) -> dict:
        return self.request("GET", "lists", query=query)

    def segments(self, **query: Any) -> dict:
        return self.request("GET", "segments", query=query)

    # Campaigns and single emails
    def campaigns(self, **query: Any) -> dict:
        return self.request("GET", "campaigns", query=query)

    def campaign(self, campaign_id: str) -> dict:
        return self.request("GET", f"campaigns/{_part(campaign_id)}")

    def create_campaign(self, **campaign: Any) -> dict:
        return self.request("POST", "campaigns", body=campaign)

    def send_campaign(self, campaign_id: str, schedule_at: Optional[str] = None) -> dict:
        return self.request("POST", f"campaigns/{_part(campaign_id)}/send", body={"schedule_at": schedule_at} if schedule_at else {})

    def send_email(self, to: str, subject: str, html: str, **more: Any) -> dict:
        return self.request("POST", "emails", body={"to": to, "subject": subject, "html": html, **more})

    def email(self, email_id: str) -> dict:
        return self.request("GET", f"emails/{_part(email_id)}")

    # Shop and events
    def products(self, **query: Any) -> dict:
        return self.request("GET", "products", query=query)

    def save_products(self, products: Any) -> dict:
        return self.request("POST", "products", body=products)

    def orders(self, **query: Any) -> dict:
        return self.request("GET", "orders", query=query)

    def save_order(self, **order: Any) -> dict:
        return self.request("POST", "orders", body=order)

    def save_cart(self, **cart: Any) -> dict:
        return self.request("POST", "carts", body=cart)

    def record_event(self, email: str, name: str, data: Optional[dict] = None) -> dict:
        return self.request("POST", "events", body={"email": email, "name": name, "data": data or {}})

    def request(self, method: str, path: str, *, query: Optional[dict] = None, body: Any = None) -> Any:
        url = self._base + path
        wanted = {name: value for name, value in (query or {}).items() if value is not None}
        if wanted:
            url += "?" + urllib.parse.urlencode(wanted)
        headers = {"Authorization": f"Bearer {self._key}", "Accept": "application/json"}
        data = None
        if body is not None:
            data = json.dumps(body).encode()
            headers["Content-Type"] = "application/json"
        attempt = 0
        while True:
            try:
                with self._open(urllib.request.Request(url, data=data, headers=headers, method=method), timeout=self._timeout) as response:
                    text = response.read()
                    return json.loads(text) if text else None
            except urllib.error.HTTPError as error:
                try:
                    answer = json.loads(error.read() or b"{}")
                except ValueError:
                    answer = {}
                # Asked to slow down: nothing was done, so any call can be repeated.
                # After a server error only reading is safe to repeat.
                again = error.code == 429 or (error.code >= 502 and method == "GET")
                if not again or attempt >= self._retries:
                    raise MarketingError(error.code, answer) from None
                try:
                    pause = float(error.headers.get("Retry-After") or 2**attempt)
                except ValueError:
                    pause = 2**attempt
                time.sleep(min(pause, 60))
                attempt += 1


def _part(value: str) -> str:
    return urllib.parse.quote(str(value), safe="")


def verify_webhook(raw_body: bytes, header: Optional[str], secret: str, *, tolerance: int = 300, now: Optional[float] = None) -> bool:
    """Checks that a webhook really came from your workspace. Pass the body exactly as it arrived."""
    parts = dict(part.split("=", 1) for part in (header or "").split(",") if "=" in part)
    stamp, signature = parts.get("t", ""), parts.get("v1", "")
    if not (stamp.isascii() and stamp.isdigit()) or not signature.isascii():
        return False
    if abs((time.time() if now is None else now) - int(stamp)) > tolerance:
        return False
    expected = hmac.new(secret.encode(), stamp.encode() + b"." + raw_body, hashlib.sha256).hexdigest()
    return hmac.compare_digest(expected, signature)
