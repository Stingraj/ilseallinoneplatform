"""MARKETING_URL=https://your-site.example MARKETING_KEY=... python example.py"""

import os
import sys

from marketing import Marketing, MarketingError

client = Marketing(os.environ["MARKETING_URL"], os.environ["MARKETING_KEY"])

try:
    print("Connected to", client.me()["workspace"]["name"])
    contact = client.save_contact(email="anna@example.com", first_name="Anna", tags=["open studio"])
    client.record_event("anna@example.com", "visited_studio", {"room": "2"})
    print("Saved", contact["email"])
    print(sum(1 for _ in client.all_contacts(tag="open studio")), "people came to the open studio")
except MarketingError as error:
    print(error.status, error, error.details, file=sys.stderr)
    sys.exit(1)
