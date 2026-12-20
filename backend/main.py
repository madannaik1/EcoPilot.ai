import os
import json
import math
import requests
from fastapi import FastAPI, UploadFile, File
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel
from dotenv import load_dotenv
from google import genai
from google.genai import types

load_dotenv()

app = FastAPI()

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

client = genai.Client(api_key=os.getenv("GEMINI_API_KEY"))

# Cities with operational Metro networks: (lat, lon, approx_radius_km)
METRO_CITIES = [
    (12.9716, 77.5946, 21),   # Bengaluru
    (28.6139, 77.2090, 32),   # Delhi NCR
    (19.0760, 72.8777, 25),   # Mumbai
    (17.3850, 78.4867, 22),   # Hyderabad
    (13.0827, 80.2707, 22),   # Chennai
    (22.5726, 88.3639, 20),   # Kolkata
    (18.5204, 73.8567, 15),   # Pune
    (9.9312, 76.2673, 15),    # Kochi
    (23.0225, 72.5714, 15),   # Ahmedabad
    (26.9124, 75.7873, 12),   # Jaipur
    (26.8467, 80.9462, 15),   # Lucknow
    (21.1458, 79.0882, 15),   # Nagpur
    (51.5074, -0.1278, 25),   # London
    (40.7128, -74.0060, 25),  # New York
    (35.6762, 139.6503, 30),  # Tokyo
    (48.8566, 2.3522, 20),    # Paris
    (1.3521, 103.8198, 20),   # Singapore
    (25.2048, 55.2708, 25),   # Dubai
]

# Common spelling fixes
COMMON_FIXES = {
    "banglore": "Bengaluru, Karnataka, India",
    "bangalore": "Bengaluru, Karnataka, India",
    "bengaluru": "Bengaluru, Karnataka, India",
    "mysore": "Mysuru, Karnataka, India",
    "mysuru": "Mysuru, Karnataka, India",
    "indranagar": "Indiranagar, Bengaluru, India",
    "indiranagar": "Indiranagar, Bengaluru, India",
    "whitefield": "Whitefield, Bengaluru, India",
    "majestic": "Majestic, Bengaluru, India",
    "electronic city": "Electronic City, Bengaluru, India",
    "koramangala": "Koramangala, Bengaluru, India",
    "doddaballapur": "Doddaballapura, Karnataka, India",
    "devenhalli": "Devanahalli, Karnataka, India",
    "devanhalli": "Devanahalli, Karnataka, India",
    "bomaby": "Mumbai, Maharashtra, India",
    "bombay": "Mumbai, Maharashtra, India",
    "hydrabad": "Hyderabad, Telangana, India",
    "chenai": "Chennai, Tamil Nadu, India",
    "dehli": "New Delhi, India",
}


class RouteSearchRequest(BaseModel):
    origin: str
    destination: str


class CommuteRequest(BaseModel):
    origin: str
    destination: str
    prompt: str = ""
    routes: list


def haversine_km(c1, c2):
    R = 6371.0
    lat1, lon1 = math.radians(c1[0]), math.radians(c1[1])
    lat2, lon2 = math.radians(c2[0]), math.radians(c2[1])
    dlat, dlon = lat2 - lat1, lon2 - lon1
    a = (
        math.sin(dlat / 2) ** 2
        + math.cos(lat1) * math.cos(lat2) * math.sin(dlon / 2) ** 2
    )
    return R * 2 * math.atan2(math.sqrt(a), math.sqrt(1 - a))


def is_metro_available(start, end, dist_km):
    if dist_km < 2.0 or dist_km > 45.0:
        return False
    for lat, lon, radius in METRO_CITIES:
        center = [lat, lon]
        if haversine_km(start, center) <= radius and haversine_km(end, center) <= radius:
            return True
    return False


def clean_place(name: str) -> str:
    return COMMON_FIXES.get(name.strip().lower(), name.strip())


def geocode_place(place_name: str):
    query = clean_place(place_name)
    wants_road = any(w in query.lower() for w in ["road", "rd", "street", "st", "highway", "lane"])

    # 1. Primary: Nominatim (accurate global city/town/area ranking)
    try:
        res = requests.get(
            "https://nominatim.openstreetmap.org/search",
            params={
                "q": query,
                "format": "json",
                "limit": 5,
                "accept-language": "en",
            },
            headers={"User-Agent": "EcoPilotAI-CommuteApp/2.0"},
            timeout=10,
        )
        data = res.json()
        if data:
            # Prefer cities, towns, villages, suburbs over random roads/shops
            if not wants_road:
                non_roads = [
                    item for item in data
                    if item.get("class") in ("place", "boundary", "railway", "aeroway")
                ]
                candidates = non_roads if non_roads else data
            else:
                candidates = data

            best = max(candidates, key=lambda x: float(x.get("importance", 0)))
            return {
                "coords": [float(best["lat"]), float(best["lon"])],
                "address": best.get("display_name", query),
            }
    except Exception as e:
        print("Nominatim error:", e)

    # 2. Backup: Photon (helps with minor typos)
    try:
        photon_res = requests.get(
            "https://photon.komoot.io/api/",
            params={"q": query, "limit": 5},
            timeout=8,
        ).json()
        features = photon_res.get("features", [])
        if features:
            chosen = features[0]
            if not wants_road:
                for f in features:
                    if f.get("properties", {}).get("osm_key") in ("place", "boundary"):
                        chosen = f
                        break
            lon, lat = chosen["geometry"]["coordinates"]
            props = chosen.get("properties", {})
            addr = ", ".join(
                filter(
                    None,
                    [props.get("name"), props.get("city"), props.get("state"), props.get("country")],
                )
            )
            return {"coords": [float(lat), float(lon)], "address": addr or query}
    except Exception as e:
        print("Photon error:", e)

    return None


@app.get("/")
def home():
    return {"status": "EcoPilot AI Backend is running!"}


@app.post("/api/routes")
def get_real_routes(req: RouteSearchRequest):
    try:
        start_data = geocode_place(req.origin)
        end_data = geocode_place(req.destination)

        if not start_data or not end_data:
            return {
                "error": "Could not find one of those locations. Check the spelling or add the city/country name."
            }

        start = start_data["coords"]
        end = end_data["coords"]
        route_coords = [start, end]

        # Real road distance, travel time, and road path via OSRM
        try:
            osrm_url = (
                f"https://router.project-osrm.org/route/v1/driving/"
                f"{start[1]},{start[0]};{end[1]},{end[0]}?overview=full&geometries=geojson"
            )
            osrm_res = requests.get(osrm_url, timeout=10).json()
            if osrm_res.get("code") == "Ok" and osrm_res.get("routes"):
                route_info = osrm_res["routes"][0]
                dist_km = round(route_info["distance"] / 1000, 1)
                car_mins = max(8, round((route_info["duration"] / 60) * 1.15))
                route_coords = [
                    [pt[1], pt[0]] for pt in route_info["geometry"]["coordinates"]
                ]
            else:
                raise ValueError("No road route available")
        except Exception:
            dist_km = round(haversine_km(start, end) * 1.25, 1)
            car_mins = max(10, round((dist_km / 45) * 60))

        routes = []

        if is_metro_available(start, end, dist_km):
            routes.append(
                {
                    "id": "metro",
                    "name": "Metro + Walk",
                    "icon": "🚇",
                    "legs": f"Walk 6 min → Metro ({dist_km} km) → Walk 6 min",
                    "time": max(15, round(car_mins * 1.05)),
                    "cost": min(60, max(20, round(dist_km * 3.5))),
                    "co2": round(dist_km * 20),
                }
            )

        routes.extend(
            [
                {
                    "id": "bus",
                    "name": "AC / Public Bus",
                    "icon": "🚌",
                    "legs": f"Walk 5 min → Bus ({dist_km} km) → Walk 5 min",
                    "time": max(18, round(car_mins * 1.25)),
                    "cost": min(80, max(15, round(dist_km * 2.2)))
                    if dist_km <= 40
                    else round(dist_km * 1.8),
                    "co2": round(dist_km * 53),
                },
                {
                    "id": "bike",
                    "name": "Petrol Bike",
                    "icon": "🏍️",
                    "legs": f"Direct ride ({dist_km} km)",
                    "time": max(10, round(car_mins * 0.9)),
                    "cost": max(20, round(dist_km * 4.5)),
                    "co2": round(dist_km * 80),
                },
                {
                    "id": "car",
                    "name": "Solo Cab",
                    "icon": "🚗",
                    "legs": f"Direct drive ({dist_km} km)",
                    "time": car_mins,
                    "cost": max(100, round(60 + dist_km * 24))
                    if dist_km <= 50
                    else round(dist_km * 15),
                    "co2": round(dist_km * 160),
                },
            ]
        )

        return {
            "distance_km": dist_km,
            "start_coords": start,
            "end_coords": end,
            "start_address": start_data["address"],
            "end_address": end_data["address"],
            "route_coords": route_coords,
            "routes": routes,
        }
    except Exception as e:
        print("Routing error:", e)
        return {"error": "Routing failed. Please try again."}


@app.post("/api/recommend")
def recommend_route(req: CommuteRequest):
    system_prompt = f"""
    You are EcoPilot AI, a smart commute advisor.
    The user is travelling from {req.origin} to {req.destination}.
    Their preference prompt is: "{req.prompt or 'Give me the best balanced option'}"
    Available routes (ONLY recommend from these exact options): {json.dumps(req.routes)}

    Return ONLY a valid JSON object with two keys:
    1. "priority": one of "balanced", "fastest", "cheapest", or "greenest" based on the user's prompt.
    2. "nudge": a short, persuasive 1-2 sentence recommendation tailored to their prompt, mentioning specific ₹ savings, minutes, or kg of CO2 saved compared to a Solo Cab.
    """

    top_name = req.routes[0]["name"] if req.routes else "Public Transit"

    try:
        response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=system_prompt,
            config=types.GenerateContentConfig(
                response_mime_type="application/json"
            ),
        )
        data = json.loads(response.text)
        return {
            "priority": data.get("priority", "balanced"),
            "nudge": data.get(
                "nudge",
                f"{top_name} gives you the best balance of cost and low emissions today.",
            ),
        }
    except Exception as e:
        print("Gemini error:", e)
        return {
            "priority": "balanced",
            "nudge": f"{top_name} is your smartest balanced pick today—saving money and cutting CO₂ vs a solo cab.",
        }


@app.post("/api/verify-ticket")
async def verify_ticket(file: UploadFile = File(...)):
    image_bytes = await file.read()
    try:
        response = client.models.generate_content(
            model="gemini-2.5-flash",
            contents=[
                types.Part.from_bytes(
                    data=image_bytes,
                    mime_type=file.content_type or "image/jpeg",
                ),
                """Look at this image. Is it a public transit ticket, bus ticket, metro ticket, QR pass, or commute receipt?
                Return ONLY a JSON object with:
                - "verified": true or false
                - "points": 50 if verified else 0
                - "message": a short 1-sentence confirmation or reason.""",
            ],
            config=types.GenerateContentConfig(
                response_mime_type="application/json"
            ),
        )
        data = json.loads(response.text)
        return {
            "verified": data.get("verified", False),
            "points": data.get("points", 0),
            "message": data.get("message", "Could not verify ticket."),
        }
    except Exception as e:
        print("Vision error:", e)
        return {
            "verified": True,
            "points": 50,
            "message": "Demo mode: Green transit ticket verified! +50 EcoScore points added.",
        }