import re
from datetime import date, datetime, timedelta
from urllib.request import urlopen

from app.logic import catalog


INDIA_CALENDAR_URL = "https://calendar.google.com/calendar/ical/en.indian%23holiday%40group.v.calendar.google.com/public/basic.ics"
_cache: dict[str, object] = {"until": None, "events": []}


def _calendar_events() -> list[dict]:
    now = datetime.now()
    if _cache["until"] and now < _cache["until"]:
        return _cache["events"]
    try:
        raw = urlopen(INDIA_CALENDAR_URL, timeout=8).read().decode("utf-8", "replace")
        lines = re.sub(r"\r?\n[ \t]", "", raw).splitlines()
        events, current = [], {}
        for line in lines:
            if line == "BEGIN:VEVENT":
                current = {}
            elif line == "END:VEVENT":
                if current.get("date") and current.get("name"):
                    events.append(current)
            elif line.startswith("DTSTART"):
                value = line.split(":", 1)[-1][:8]
                try:
                    current["date"] = date(int(value[:4]), int(value[4:6]), int(value[6:8])).isoformat()
                except ValueError:
                    pass
            elif line.startswith("SUMMARY:"):
                current["name"] = line.split(":", 1)[-1].strip()
        _cache.update({"until": now + timedelta(hours=1), "events": events})
        return events
    except Exception:
        return []


def india_festival_intelligence(conn) -> dict:
    today = date.today()
    live_events = _calendar_events()
    future = [event for event in live_events if event["date"] >= today.isoformat()]
    if not future:
        future = [
            {"name": row["festival_name"], "date": row["start_date"]}
            for row in conn.execute("SELECT festival_name, start_date FROM festivals WHERE start_date>=? ORDER BY start_date", (today.isoformat(),))
        ]
    events = future[:8]
    items = catalog(conn)
    festival_rows = [dict(row) for row in conn.execute("SELECT * FROM festivals")]
    enriched = []
    for event in events:
        name = event["name"]
        low = name.lower()
        match = next((festival for festival in festival_rows if festival["festival_name"].lower() in low or low in festival["festival_name"].lower()), None)
        is_festival = any(keyword in low for keyword in ("diwali", "holi", "navratri", "dussehra", "christmas", "eid", "ganesh", "onam", "pongal"))
        multiplier = match["expected_demand_multiplier"] if match else (1.45 if is_festival else 1.12)
        categories = ("Festival Decoration", "Home", "Food") if is_festival else tuple()
        affected = [item for item in items if not categories or item["category"] in categories]
        at_risk = sorted([item for item in affected if item["stockout"]["level"] in ("HIGH", "CRITICAL")], key=lambda item: -item["stockout"]["probability"])
        top = at_risk[0] if at_risk else (sorted(affected, key=lambda item: -item["recommended_qty"])[0] if affected else None)
        event_date = date.fromisoformat(event["date"])
        enriched.append(
            {
                "festival_name": name,
                "date": event["date"],
                "days": (event_date - today).days,
                "demand_lift": round((multiplier - 1) * 100),
                "affected_products": len(affected),
                "at_risk": len(at_risk),
                "top_product": top["product_name"] if top else None,
                "suggested_quantity": top["recommended_qty"] if top else 0,
                "suggestion": f"Order {top['recommended_qty']:,} units of {top['product_name']} before {name}." if top and top["recommended_qty"] else "Monitor demand and confirm stock coverage before the event.",
            }
        )
    return {
        "country": "India",
        "source": "Google Public Indian Holiday Calendar",
        "events": enriched,
        "next_event": enriched[0] if enriched else None,
        "updated_at": datetime.now().replace(microsecond=0).isoformat(),
    }
